import { useEffect } from 'react'
import { CircleAlert, CircleCheck, X } from 'lucide-react'

export function RecordToast({ notice, setNotice }) {
  useEffect(() => {
    if (!notice || notice.error) return
    const timer = window.setTimeout(() => setNotice((current) => current === notice ? null : current), 20_000)
    return () => window.clearTimeout(timer)
  }, [notice, setNotice])

  const Icon = notice?.error ? CircleAlert : CircleCheck
  return <>
    <span className="sr-only" role="status">{notice?.error ? '' : notice?.text}</span>
    {notice && <aside aria-label="Workspace notification" className={`fixed inset-x-4 top-20 z-40 flex items-center gap-3 rounded-xl border px-4 py-2.5 shadow-lg sm:left-auto sm:right-5 sm:top-24 sm:w-96 ${notice.error ? 'border-red-200 bg-red-50 text-red-900' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>
      <Icon size={20} className="shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 break-words font-semibold" role={notice.error ? 'alert' : undefined}>{notice.text}</p>
      <button type="button" aria-label="Dismiss notification" className="grid size-9 shrink-0 place-items-center rounded-lg hover:bg-white/70" onClick={() => setNotice(null)}><X size={17} aria-hidden="true" /></button>
    </aside>}
  </>
}
