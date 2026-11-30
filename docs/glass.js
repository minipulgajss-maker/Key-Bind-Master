const SVG_NS = 'http://www.w3.org/2000/svg';
const TARGETS = '.top, .get, .tile, .plan, .facts p, .how-steps li, .band-card, .fb-form, .thanks-card, .login-card, .lang-list, .auth-menu, .lg-auto';
const LIGHT = [-0.62, -0.78];
const SAMPLES = 128;
const IOR = 1.5;
const GLASS_BASE = 0.35;
const MAX_MAP_PIXELS = 360000;
const ABERRATION = [1, 0.955, 0.91];
const CHANNEL_MATRIX = [
  '1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0',
  '0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0',
  '0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0'
];

const squircle = (x) => Math.pow(1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 4), 0.25);

const PROFILE = (() => {
  const step = 0.001;
  const raw = Array.from({ length: SAMPLES }, (_, index) => {
    const x = (index + 0.5) / SAMPLES;
    const slope = (squircle(x + step) - squircle(x - step)) / (2 * step);
    const incidence = Math.atan(slope);
    const refracted = Math.asin(Math.sin(incidence) / IOR);
    return Math.tan(incidence - refracted) * (squircle(x) + GLASS_BASE);
  });
  const peak = Math.max(...raw);
  return { values: raw.map((value) => value / peak), peak };
})();

let defs = null;
let serial = 0;
const glasses = new WeakMap();
const live = new Set();

function sweep() {
  live.forEach((element) => {
    if (element.isConnected) return;
    const glass = glasses.get(element);
    glass?.observer.disconnect();
    glass?.filter?.remove();
    clearTimeout(glass?.frame);
    glasses.delete(element);
    live.delete(element);
  });
}

function ensureDefs() {
  if (defs) return defs;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  defs = document.createElementNS(SVG_NS, 'defs');
  svg.append(defs);
  document.body.append(svg);
  return defs;
}

function glassMaps(width, height, radius, bezel, shine) {
  const ratio = Math.min(1, Math.sqrt(MAX_MAP_PIXELS / (width * height)));
  const w = Math.max(1, Math.round(width * ratio));
  const h = Math.max(1, Math.round(height * ratio));
  const r = radius * ratio;
  const b = Math.max(1, bezel * ratio);
  const rim = Math.max(1, 1.4 * ratio);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext('2d');
  const image = context.createImageData(w, h);
  const light = context.createImageData(w, h);
  const data = image.data;
  const glow = light.data;
  const hw = w / 2;
  const hh = h / 2;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      data[i] = 128;
      data[i + 1] = 128;
      data[i + 2] = 128;
      data[i + 3] = 255;
      glow[i] = glow[i + 1] = glow[i + 2] = 255;
      glow[i + 3] = 0;
      const dx = x + 0.5 - hw;
      const dy = y + 0.5 - hh;
      const qx = Math.abs(dx) - (hw - r);
      const qy = Math.abs(dy) - (hh - r);
      const ox = Math.max(qx, 0);
      const oy = Math.max(qy, 0);
      const out = Math.hypot(ox, oy);
      const depth = r - out - Math.min(Math.max(qx, qy), 0);
      if (depth <= 0 || depth >= b) continue;
      const t = depth / b;
      const strength = PROFILE.values[Math.min(SAMPLES - 1, Math.floor(t * SAMPLES))];
      let nx = 0;
      let ny = 0;
      if (qx > 0 && qy > 0 && out > 0) {
        nx = (ox / out) * Math.sign(dx);
        ny = (oy / out) * Math.sign(dy);
      } else if (qx > qy) nx = Math.sign(dx);
      else ny = Math.sign(dy);
      data[i] = Math.round(128 - nx * strength * 127);
      data[i + 1] = Math.round(128 - ny * strength * 127);
      const facing = nx * LIGHT[0] + ny * LIGHT[1];
      const edge = Math.pow(1 - t, 2.4);
      const key = Math.pow(Math.max(0, facing), 3) * edge * 0.5;
      const back = Math.pow(Math.max(0, -facing), 4) * edge * 0.16;
      const line = depth < rim ? 0.12 + Math.max(0, facing) * 0.3 : 0;
      glow[i + 3] = Math.round(Math.min(1, (key + back + line) * shine) * 255);
    }
  }
  context.putImageData(image, 0, 0);
  const map = canvas.toDataURL('image/png');
  context.putImageData(light, 0, 0);
  return { map, spec: canvas.toDataURL('image/png') };
}

function readSettings(element) {
  const style = getComputedStyle(element);
  const number = (name, fallback) => {
    const value = parseFloat(style.getPropertyValue(name));
    return Number.isFinite(value) ? value : fallback;
  };
  return {
    bezel: number('--glass-bezel', 18),
    depth: number('--glass-depth', 1),
    split: number('--glass-split', 1) > 0,
    shine: number('--glass-shine', 1),
    radius: parseFloat(style.borderTopLeftRadius) || 0
  };
}

function paint(element, glass) {
  const { width, height } = element.getBoundingClientRect();
  if (width < 4 || height < 4) return;
  const settings = readSettings(element);
  const radius = Math.min(settings.radius, width / 2, height / 2);
  const bezel = Math.min(settings.bezel, width / 2, height / 2);
  const key = [Math.round(radius), Math.round(bezel), settings.depth, settings.split, settings.shine].join('|');
  if (key === glass.key && Math.abs(width - glass.size[0]) < 6 && Math.abs(height - glass.size[1]) < 6) return;
  glass.size = [width, height];
  glass.key = key;
  const scale = 2 * PROFILE.peak * bezel * settings.depth;
  const { map, spec } = glassMaps(width, height, radius, bezel, settings.shine);
  const passes = settings.split
    ? ABERRATION.map(
        (factor, index) =>
          `<feDisplacementMap in="SourceGraphic" in2="map" scale="${(scale * factor).toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="d${index}"/><feColorMatrix in="d${index}" type="matrix" values="${CHANNEL_MATRIX[index]}" result="c${index}"/>`
      ).join('') + '<feBlend in="c0" in2="c1" mode="screen" result="c01"/><feBlend in="c01" in2="c2" mode="screen" result="bent"/>'
    : `<feDisplacementMap in="SourceGraphic" in2="map" scale="${scale.toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="bent"/>`;
  serial += 1;
  const next = document.createElementNS(SVG_NS, 'filter');
  next.id = `lg-${serial}`;
  for (const [name, value] of [['x', '0'], ['y', '0'], ['width', '100%'], ['height', '100%'], ['color-interpolation-filters', 'sRGB'], ['primitiveUnits', 'userSpaceOnUse']]) next.setAttribute(name, value);
  next.innerHTML = `<feImage href="${map}" preserveAspectRatio="none" result="map"/>${passes}<feImage href="${spec}" preserveAspectRatio="none" result="shine"/><feComposite in="shine" in2="bent" operator="over"/>`;
  ensureDefs().append(next);
  const previous = glass.filter;
  glass.filter = next;
  const swap = new Image();
  swap.onload = swap.onerror = () =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (glass.filter !== next) return next.remove();
        element.style.setProperty('--lg-filter', `url(#${next.id})`);
        setTimeout(() => previous?.remove(), 120);
      })
    );
  swap.src = map;
}

export function glassify(element) {
  if (glasses.has(element)) return glasses.get(element);
  const glass = { filter: null, key: '', frame: 0, size: [0, 0] };
  glasses.set(element, glass);
  element.classList.add('lg');
  const queue = () => {
    clearTimeout(glass.frame);
    glass.frame = setTimeout(() => paint(element, glass), 240);
  };
  glass.observer = new ResizeObserver(queue);
  glass.observer.observe(element);
  live.add(element);
  paint(element, glass);
  return glass;
}

function scan(root = document) {
  root.querySelectorAll?.(TARGETS).forEach(glassify);
}

function trackLight() {
  const root = document.documentElement;
  let frame = 0;
  const light = (x, y) => {
    const dx = (x - 0.5) * 2;
    const dy = (y - 0.5) * 2;
    const length = Math.max(1, Math.hypot(dx, dy));
    root.style.setProperty('--lgx', (dx / length).toFixed(3));
    root.style.setProperty('--lgy', (dy / length).toFixed(3));
    root.style.setProperty('--light-angle', `${Math.round(135 + dx * 35 + dy * 20)}deg`);
  };
  window.addEventListener(
    'pointermove',
    (event) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => light(event.clientX / innerWidth, event.clientY / innerHeight));
    },
    { passive: true }
  );
  light(0.2, 0.1);
}

function supportsRefraction() {
  return CSS.supports('backdrop-filter', 'url(#a)') || CSS.supports('-webkit-backdrop-filter', 'url(#a)');
}

export function startLiquidGlass() {
  const root = document.documentElement;
  root.classList.add('lens');
  root.classList.toggle('no-refraction', !supportsRefraction());
  trackLight();
  scan();
  let queued = false;
  new MutationObserver((records) => {
    if (queued || !records.some((record) => record.addedNodes.length || record.removedNodes.length)) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      sweep();
      scan();
    });
  }).observe(document.body, { childList: true, subtree: true });
}

export function shrinkOnScroll(scroller, target, { threshold = 140, delta = 6 } = {}) {
  let last = scroller.scrollTop;
  let frame = 0;
  scroller.addEventListener(
    'scroll',
    () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const now = scroller.scrollTop;
        if (Math.abs(now - last) < delta) return;
        target.classList.toggle('is-compact', now > last && now > threshold);
        document.documentElement.classList.toggle('is-scrolled', now > 8);
        last = now;
      });
    },
    { passive: true }
  );
}
