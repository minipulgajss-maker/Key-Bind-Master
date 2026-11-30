if (window.top !== window.self) { document.documentElement.style.display = "none"; try { window.top.location.replace(window.self.location.href); } catch {} }
if (location.protocol === 'http:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') location.replace(`https://key-bind-master.xyz${location.pathname}${location.search}${location.hash}`);
else if (location.hostname === 'www.key-bind-master.xyz') location.replace(`https://key-bind-master.xyz${location.pathname}${location.search}${location.hash}`);
document.documentElement.classList.add('js');
