/* 安静成长岛 · Service Worker
   目标：离线可用，但永远不要把用户"锁死"在旧版本上。

   策略（v2.3.1 起，v2.4.0 沿用）：
   · 所有同源请求（页面文档 + CSS/JS/图标/插画）→ 网络优先，失败才回退缓存。
     发布新版本后，用户下次联网打开就能立刻拿到新 HTML、新样式、新脚本，
     不会出现"新页面配旧样式"的混用。
   · 缓存只作为离线兜底：在线请求成功时顺手更新缓存。
   · 缓存版本随内容变化而递增；activate 时清掉旧版本缓存。
   · index.html 里的 css/js 引用带 ?v= 版本号，双重确保绕过 HTTP 缓存。
*/
var CACHE = 'qgi-v22';
var VER = '2.5.0';
var ASSETS = [
  './',
  './index.html',
  './css/styles.css?v=' + VER,
  './css/palette.css?v=' + VER,
  './css/fx.css?v=' + VER,
  './css/experience.css?v=' + VER,
  './js/app.js?v=' + VER,
  './assets/home-island-path.webp',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

/* 需要优先取网络的同源资源 */
function sameOrigin(req) {
  try {
    return new URL(req.url).origin === location.origin;
  } catch (e) { return false; }
}

function fallback(req) {
  return caches.match(req).then(function (hit) {
    if (hit) return hit;
    /* 版本号查询串不同也能命中离线副本 */
    return caches.match(req, { ignoreSearch: true }).then(function (hit2) {
      if (hit2) return hit2;
      if (req.mode === 'navigate') return caches.match('./index.html');
      return null;
    });
  });
}

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) { return c.addAll(ASSETS); }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); })
      );
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET' || !sameOrigin(req)) return;

  e.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok && res.type === 'basic') {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return res;
    }).catch(function () {
      return fallback(req);
    })
  );
});
