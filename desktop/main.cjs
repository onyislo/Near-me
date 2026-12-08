const { app, BrowserWindow, dialog, net, protocol, session, shell } = require('electron')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')

const scheme = 'near-me'
const host = 'pharmacy'
const entry = `${scheme}://${host}/index.html`
const bundle = join(__dirname, '..', 'dist-native')
const assetPath = /^\/(?:index\.html|mark\.svg|app\.webmanifest|icons\/[a-z0-9-]+\.png|assets\/[\w.-]+\.(?:js|css))$/
const releasePage = /^https:\/\/github\.com\/[a-z\d-]+\/[a-z\d_.-]+\/releases\/tag\/v\d+\.\d+\.\d+$/i

protocol.registerSchemesAsPrivileged([
  { scheme, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
])

app.whenReady().then(async () => {
  app.setAppUserModelId('ke.co.nearme.pharmacy')
  session.defaultSession.setPermissionCheckHandler(() => false)
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, respond) => respond(false))

  protocol.handle(scheme, async ({ url, method }) => {
    const location = new URL(url)
    if (method !== 'GET' || location.host !== host || !assetPath.test(location.pathname)) {
      return new Response(null, { status: 404 })
    }

    const asset = await net.fetch(pathToFileURL(join(bundle, location.pathname.slice(1))).href)
    if (location.pathname !== '/index.html') return asset

    const headers = new Headers(asset.headers)
    headers.set('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src https: wss:; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'")
    return new Response(asset.body, { headers, status: asset.status })
  })

  const window = new BrowserWindow({
    title: 'Near Me Pharmacy',
    width: 1200,
    height: 800,
    minWidth: 400,
    minHeight: 500,
    webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true },
  })
  window.removeMenu()
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => {
    const { url } = event
    if (url.split('#')[0] === entry) return
    event.preventDefault()
    if (releasePage.test(url)) shell.openExternal(url).catch((error) => console.warn('Unable to open the update page.', error))
  })
  window.webContents.on('will-redirect', (event) => event.preventDefault())
  await window.loadURL(entry)
}).catch((error) => {
  dialog.showErrorBox('Could not open Near Me Pharmacy', error.message)
  app.quit()
})

app.on('window-all-closed', () => app.quit())
