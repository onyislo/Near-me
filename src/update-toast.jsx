import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { version } from '../package.json'
import { watchNativeUpdates, watchWebUpdates } from './app-updates'

const native = import.meta.env.MODE === 'native'

export function AppUpdateToast() {
  const [update, setUpdate] = useState(null)
  const [dismissed, setDismissed] = useState(null)

  useEffect(() => {
    if (native) return watchNativeUpdates(import.meta.env.VITE_APP_DOWNLOADS_URL, version, setUpdate)
    if (import.meta.env.PROD) return watchWebUpdates(`${import.meta.env.BASE_URL}sw.js`, setUpdate)
  }, [])

  const updateId = native ? update?.version : update
  const title = native ? `Update available: ${updateId}` : 'App update ready'
  const visible = update && updateId !== dismissed

  return <>
    <span className="sr-only" role="status">{visible ? title : ''}</span>
    {visible && <aside aria-label="App update" className="fixed inset-x-4 bottom-4 z-40 rounded-xl border border-blue-200 bg-white p-4 shadow-lg sm:left-auto sm:right-5 sm:w-96">
      <div className="flex items-start gap-3">
        <Download size={20} className="mt-0.5 shrink-0 text-brand" aria-hidden="true" />
        <div>
          <p className="font-bold">{title}</p>
          <p className="mt-1 text-slate-700">{native
            ? 'Sync any pending edits, then install the update over your current app.'
            : 'Save your work, then close all Near Me windows and tabs and reopen the app.'}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <button type="button" className="secondary" onClick={() => setDismissed(updateId)}>Later</button>
        {native && <a className="primary" href={update.url} rel="noreferrer">View update</a>}
      </div>
    </aside>}
  </>
}
