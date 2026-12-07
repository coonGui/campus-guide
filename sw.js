/* 오늘, 어디로 갈까? — 서비스 워커(앱 파일을 휴대폰에 담아 두는 일꾼)
 * 만든 곳: tools/patch_stage11_pwa.py (이 파일을 고치지 말고 템플릿 tools/pwa/sw.template.js를 고친 뒤 다시 만든다)
 * 버전: a8f9b2df2fb41b99  (index.html sha256 앞 16자리 a8f9b2df2fb41b99)
 *
 * 하는 일
 * 1) 처음 설치할 때 index.html·manifest·아이콘을 'oneul-app-<버전>' 저장소에 담는다.
 * 2) 앱을 열 때는 담아 둔 index.html을 바로 보여 준다(와이파이가 나빠도, 꺼져 있어도 뜸).
 *    동시에 뒤에서 서버의 index.html이 바뀌었는지 물어보고, 바뀌었으면 새로 담고 화면에 '새 판' 안내를 띄운다.
 * 3) 이 파일의 버전이 바뀌면(새 판을 올리면 만들기 도구가 자동으로 바꿈) 브라우저가 새 일꾼을 설치하고
 *    옛 저장소를 지운 뒤 '새 판' 안내를 띄운다.
 * 4) 다른 주소(VWorld 지도 배경 등)는 건드리지 않는다 → 그 요청은 평소처럼 인터넷으로 간다(오프라인이면 안 뜸).
 */
'use strict';
const VERSION = 'a8f9b2df2fb41b99';
const PREFIX = 'oneul-app-';
const CACHE = PREFIX + VERSION;
const SCOPE = self.registration.scope;               // 예: https://coongui.github.io/campus-guide/
const INDEX = new URL('index.html', SCOPE).href;
const PRECACHE = [INDEX].concat(["manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon-180.png"].map(p => new URL(p, SCOPE).href));
const VALIDATORS = ['etag', 'last-modified', 'content-length'];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // cache:'reload' = 브라우저 HTTP 캐시의 옛 판을 쓰지 않고 서버에서 새로 받기
    await cache.addAll(PRECACHE.map(u => new Request(u, {cache: 'reload'})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    const old = names.filter(n => n.startsWith(PREFIX) && n !== CACHE);
    await Promise.all(old.map(n => caches.delete(n)));
    await self.clients.claim();
    if (old.length) await tell({type: 'oneul-update', reason: 'version', version: VERSION});
  })());
});

async function tell(msg) {
  const list = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
  list.forEach(c => c.postMessage(msg));
}

const same = (a, b) => VALIDATORS.some(h => a.headers.get(h)) &&
  VALIDATORS.every(h => (a.headers.get(h) || '') === (b.headers.get(h) || ''));

// 뒤에서 index.html 새로 확인: 바뀌었으면 담고 알림
async function refreshIndex() {
  try {
    const cache = await caches.open(CACHE);
    const old = await cache.match(INDEX);
    const res = await fetch(new Request(INDEX, {cache: 'no-cache'}));
    if (!res.ok || res.type !== 'basic') return;
    if (old && same(old, res)) return;                 // 그대로
    await cache.put(INDEX, res.clone());
    if (old) await tell({type: 'oneul-update', reason: 'index', version: VERSION});
  } catch (e) { /* 오프라인 등: 담아 둔 판 그대로 */ }
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(SCOPE)) return;   // VWorld 등 바깥 주소는 그대로 통과
  const isIndex = req.mode === 'navigate' || url.pathname === new URL(INDEX).pathname;
  if (isIndex) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(INDEX);
      if (hit) { event.waitUntil(refreshIndex()); return hit; }
      const res = await fetch(req);                    // 담긴 것이 없을 때만(설치 전) 인터넷
      if (res.ok && res.type === 'basic' && req.mode === 'navigate') event.waitUntil(cache.put(INDEX, res.clone()));
      return res;
    })());
    return;
  }
  event.respondWith((async () => {
    const hit = await caches.match(req, {ignoreSearch: true, cacheName: CACHE});
    return hit || fetch(req);
  })());
});
