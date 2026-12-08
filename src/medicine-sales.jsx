import { useEffect, useMemo, useState } from 'react'
import { Box } from 'lucide-react'
import { cents, loadMedicineSales, money, offlineMedicineSales } from './data'
import { Empty, PanelHead } from './records'

const units = new Intl.NumberFormat('en-KE')

export function MedicineSales({ records, day, today, onDayChange, onProduct, emptyTitle, readOnly }) {
  const [report, setReport] = useState(null)
  const [search, setSearch] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!records || !day || readOnly) return
    let active = true
    loadMedicineSales(day).then((rows) => {
      if (active) setReport({ day, records, attempt, rows })
    }).catch((error) => {
      if (active) setReport({ day, records, attempt, error: error.message })
    })
    return () => { active = false }
  }, [day, records, attempt, readOnly])

  const savedRows = useMemo(() => readOnly && records && day ? offlineMedicineSales(records, day) : null, [readOnly, records, day])
  const current = savedRows ? { rows: savedRows } : records && report?.records === records && report.day === day && report.attempt === attempt ? report : null
  const rows = current?.rows ?? []
  const query = search.trim().toLowerCase()
  const visible = rows.filter((row) => query ? row.product_name.toLowerCase().includes(query) || row.sku?.toLowerCase().includes(query) : row.units_sold > 0)
    .sort((left, right) => right.units_sold - left.units_sold || left.product_name.localeCompare(right.product_name))
  const products = new Map(records?.products.map((product) => [product.id, product]))

  return <section className="panel overflow-hidden lg:col-span-2">
    <PanelHead title="Medicine sales by day" subtitle="Units sold on the selected date and stock remaining now.">
      <label className="inline-flex items-center gap-2 font-medium text-slate-600">
        Date <input aria-label="Medicine sales date" className="field w-auto" type="date" value={day} max={today} disabled={!records} onChange={(event) => onDayChange(event.target.value)} />
      </label>
    </PanelHead>
    {current?.error ? <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5" role="alert">
      <p>Could not load medicine sales: {current.error}</p>
      <button type="button" className="text-link" onClick={() => setAttempt((previous) => previous + 1)}>Retry</button>
    </div> : current ? <>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <p className="text-slate-600"><strong className="text-lg text-ink">{units.format(rows.reduce((total, row) => total + Number(row.units_sold), 0))}</strong> units sold</p>
        <input type="search" aria-label="Find a medicine by name or item code" placeholder="Search name or item code" value={search}
          className="field sm:max-w-64" onChange={(event) => setSearch(event.target.value)} />
      </div>
      {visible.length ? <div className="overflow-x-auto"><table className="records" aria-label="Daily medicine sales and remaining stock"><thead><tr>
        <th scope="col">Medicine</th><th scope="col">Units sold</th><th scope="col" className="hidden sm:table-cell">Sales value</th><th scope="col">Stock left</th>
      </tr></thead><tbody>
        {visible.map((row) => {
          const product = products.get(row.product_id)
          const low = row.stock_remaining <= row.reorder_level
          return <tr key={row.product_id}>
            <td className="break-words">{product && onProduct ? <button type="button" className="text-link text-left" onClick={() => onProduct({ ...product, stock: row.stock_remaining })}>{row.product_name}</button> : <strong>{row.product_name}</strong>}
              {row.sku && <p className="break-all text-xs text-slate-600">{row.sku}</p>}
            </td>
            <td className="tabular-nums">{units.format(row.units_sold)}</td>
            <td className="hidden whitespace-nowrap tabular-nums sm:table-cell">{money(cents(row.sales_amount))}</td>
            <td><span className={`badge ${low ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-700'}`}>{units.format(row.stock_remaining)}{low ? ' · Low' : ''}</span></td>
          </tr>
        })}
      </tbody></table></div> : <Empty icon={Box} title={query ? 'No matching medicines' : 'No medicines sold on this date'} detail={!query && rows.length ? 'Search for a medicine to see its current stock even if it did not sell.' : undefined} />}
    </> : <Empty icon={Box} title={records ? 'Loading medicine sales…' : emptyTitle} />}
  </section>
}
