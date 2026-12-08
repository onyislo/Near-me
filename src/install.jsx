import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'

const canInstall = import.meta.env.MODE !== 'native' && window.isSecureContext
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true
const downloads = import.meta.env.VITE_APP_DOWNLOADS_URL?.trim()

export function InstallApp() {
  const [installPrompt, setInstallPrompt] = useState(null)
  const [installed, setInstalled] = useState(standalone)

  useEffect(() => {
    if (!canInstall) return

    const displayMode = window.matchMedia('(display-mode: standalone)')
    function rememberPrompt(event) {
      event.preventDefault()
      setInstallPrompt(event)
    }
    function appInstalled() {
      setInstallPrompt(null)
      setInstalled(true)
    }
    const updateDisplayMode = () => setInstalled(standalone())

    window.addEventListener('beforeinstallprompt', rememberPrompt)
    window.addEventListener('appinstalled', appInstalled)
    displayMode.addEventListener('change', updateDisplayMode)
    return () => {
      window.removeEventListener('beforeinstallprompt', rememberPrompt)
      window.removeEventListener('appinstalled', appInstalled)
      displayMode.removeEventListener('change', updateDisplayMode)
    }
  }, [])

  async function install() {
    setInstallPrompt(null)
    try {
      await installPrompt.prompt()
    } catch {
      setInstalled(standalone())
    }
  }

  if (!canInstall || installed) return null

  return <details className="basis-full text-sm text-slate-600">
    <summary className="text-link cursor-pointer list-none [&::-webkit-details-marker]:hidden"><Download size={17} aria-hidden="true" /> Get the app</summary>
    <div className="mt-3 space-y-3">
      {installPrompt && <button type="button" className="primary" onClick={install}>Install on this device</button>}
      {downloads?.startsWith('https://') && <p><a className="text-link" href={downloads} target="_blank" rel="noopener noreferrer">Download for Windows or Android</a></p>}
      <ul className="space-y-2">
        <li><strong>Android:</strong> In Chrome, open the menu and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
        <li><strong>iPhone or iPad:</strong> In Safari, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</li>
        <li><strong>Windows:</strong> In Edge, open <strong>… → Apps → Install this site as an app</strong>.</li>
      </ul>
      <p>Sign in online with your existing staff account. On a trusted device, enable <strong>Keep an offline copy</strong> in your account menu to edit offline and sync later.</p>
    </div>
  </details>
}
