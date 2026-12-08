const checkInterval = 60 * 60 * 1000
const stableVersion = /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/
const installerNames = ['Near-Me-Pharmacy-Windows-x64-Setup.exe', 'Near-Me-Pharmacy-Android.apk']

function releaseSource(downloadsUrl) {
  if (!downloadsUrl) return null
  let url
  try {
    url = new URL(downloadsUrl)
  } catch {
    return null
  }
  const path = /^\/([a-z\d-]+\/[a-z\d_.-]+)\/releases(?:\/latest)?\/?$/i.exec(url.pathname)
  if (!path || url.origin !== 'https://github.com' || url.username || url.password || url.search || url.hash) return null
  const repository = path[1]
  return {
    endpoint: `https://api.github.com/repos/${repository}/releases/latest`,
    page: `https://github.com/${repository}/releases`,
  }
}

function availableRelease(release, installedVersion, page) {
  const tag = release?.tag_name
  if (typeof tag !== 'string' || !tag.startsWith('v') || release.draft || release.prerelease) return null
  const version = tag.slice(1)
  if (!stableVersion.test(version) || !stableVersion.test(installedVersion)) return null
  const latest = version.split('.').map(Number)
  const installed = installedVersion.split('.').map(Number)
  const changedPart = latest.findIndex((part, index) => part !== installed[index])
  if (changedPart === -1 || latest[changedPart] < installed[changedPart]) return null
  if (!Array.isArray(release.assets) || !installerNames.every((name) => release.assets.some((asset) => asset?.name === name && asset.state === 'uploaded'))) return null
  return { version, url: `${page}/tag/${tag}` }
}

function checkWhileOnline(check) {
  const checkOnline = () => { if (navigator.onLine) check() }
  window.addEventListener('online', checkOnline)
  const timer = window.setInterval(checkOnline, checkInterval)
  checkOnline()
  return () => {
    window.removeEventListener('online', checkOnline)
    window.clearInterval(timer)
  }
}

export function watchNativeUpdates(downloadsUrl, installedVersion, report) {
  const source = releaseSource(downloadsUrl)
  if (!source) return

  let request
  const stopChecking = checkWhileOnline(async () => {
    if (request) return
    const controller = new AbortController()
    request = controller
    const timeout = window.setTimeout(() => controller.abort(), 10_000)
    try {
      const response = await fetch(source.endpoint, {
        cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: controller.signal,
      })
      if (!response.ok) return
      const release = await response.json()
      if (!controller.signal.aborted) report(availableRelease(release, installedVersion, source.page))
    } catch {
    } finally {
      window.clearTimeout(timeout)
      request = null
    }
  })

  return () => {
    stopChecking()
    request?.abort()
  }
}

export function watchWebUpdates(workerUrl, report) {
  if (!window.isSecureContext || !('serviceWorker' in navigator)) return

  const workers = navigator.serviceWorker
  let stopped = false
  let stopWatching
  workers.register(workerUrl, { updateViaCache: 'none' }).then((registration) => {
    if (stopped) return

    let installing
    const reportWaiting = () => report(workers.controller ? registration.waiting : null)
    function watchInstalling() {
      installing?.removeEventListener('statechange', reportWaiting)
      installing = registration.installing
      installing?.addEventListener('statechange', reportWaiting)
      reportWaiting()
    }

    registration.addEventListener('updatefound', watchInstalling)
    workers.addEventListener('controllerchange', reportWaiting)
    watchInstalling()
    const stopChecking = checkWhileOnline(() => registration.update().catch(() => {}))
    stopWatching = () => {
      stopChecking()
      installing?.removeEventListener('statechange', reportWaiting)
      registration.removeEventListener('updatefound', watchInstalling)
      workers.removeEventListener('controllerchange', reportWaiting)
    }
  }).catch((error) => {
    if (!stopped) console.warn('Unable to register the Near Me Pharmacy service worker.', error)
  })

  return () => {
    stopped = true
    stopWatching?.()
  }
}
