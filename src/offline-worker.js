const scope = new URL(self.registration.scope)
const index = new URL('index.html', scope)
const urls = new Set(shellFiles.map((path) => new URL(path, scope).href))
const cachePrefix = `near-me-shell:${scope.href}:`
const cacheName = cachePrefix + shellVersion

const offlinePage = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Near Me Pharmacy is offline</title>
<main style="max-width:32rem;margin:4rem auto;padding:0 1.25rem;font-family:system-ui,sans-serif">
  <h1>You're offline</h1>
  <p>Reconnect and open Near Me Pharmacy once to download the app for offline use.</p>
  <a href="./">Try again</a>
</main>
</html>`

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll([...urls].map((url) => new Request(url, { cache: 'reload' })))))
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names.filter((name) => name.startsWith(cachePrefix) && name !== cacheName).map((name) => caches.delete(name)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const address = new URL(request.url)
  const openApp = request.mode === 'navigate' && address.origin === scope.origin && [scope.pathname, index.pathname].includes(address.pathname)
  if (!openApp && !urls.has(address.href)) return

  event.respondWith((async () => {
    try {
      const cache = await caches.open(cacheName)
      const cached = await cache.match(openApp ? index.href : address.href)
      if (cached) return cached
    } catch {}

    try {
      return await fetch(request)
    } catch (error) {
      if (!openApp) throw error
      return new Response(offlinePage, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } })
    }
  })())
})
