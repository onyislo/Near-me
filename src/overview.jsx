import { useMemo, useState } from 'react'
import { AlertTriangle, ArrowRight, BarChart3, Box, Clock3, ReceiptText, Wallet } from 'lucide-react'
import { dashboardStats, isOpeningRecord, marginLabel, money, todayLabel } from './data'
import { MedicineSales } from './medicine-sales'
import { Empty, PanelHead, SalesTable } from './records'

const statusItems = [
  { key: 'Paid', label: 'Paid in full', color: 'bg-brand' },
  { key: 'Part-paid', label: 'Part-paid', color: 'bg-blue-300' },
  { key: 'Unpaid', label: 'Unpaid', color: 'bg-slate-300' },
]

function countLabel(count, label) {
  return `${count} ${label}${count === 1 ? '' : 's'}`
}

function Metric({ label, value, detail, icon: Icon }) {
  return <section className="panel p-3.5 sm:p-5">
    <span className="mb-3 grid size-9 place-items-center rounded-lg bg-blue-50 text-brand"><Icon size={19} strokeWidth={1.8} aria-hidden="true" /></span>
    <h2 className="text-xs font-semibold text-slate-600 sm:text-sm">{label}</h2>
    <p className="mt-1 break-words text-xl font-bold leading-tight tracking-tight tabular-nums sm:text-2xl" aria-label={value == null ? 'Not available' : undefined}>{value ?? '—'}</p>
    <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{detail}</p>
  </section>
}

function WeeklyActivity({ days, selectedDay, onSelect, emptyTitle }) {
  const active = days?.find(({ key }) => key === selectedDay)
  const hasActivity = days?.some(({ saleCount, paymentCount }) => saleCount || paymentCount)
  const peak = days?.reduce((highest, day) => Math.max(highest, day.sales, day.collections), 1)

  return <section className="panel">
    <PanelHead title="Weekly activity" subtitle="Last 7 days · Nairobi time">
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium text-slate-600">
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-brand" />Sales</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-blue-300" />Collected</span>
      </div>
    </PanelHead>
    {hasActivity ? <div className="space-y-4 px-4 py-5 sm:px-5">
      <div className="relative">
        <div className="pointer-events-none absolute inset-x-0 top-0 grid h-36 grid-rows-2 border-y border-dashed border-slate-200" aria-hidden="true">
          <span className="border-b border-dashed border-slate-200" />
        </div>
        <div role="group" aria-label="Choose a day" className="relative grid grid-cols-7 gap-1 sm:gap-2">
          {days.map((day) => <button key={day.key} type="button" aria-pressed={day.key === selectedDay}
            aria-label={`${day.date}: ${money(day.sales)} in sales, ${money(day.collections)} collected`}
            className="min-w-0 rounded-lg px-0.5 text-slate-600 transition-colors hover:bg-blue-50 aria-pressed:bg-blue-50 aria-pressed:text-brand sm:px-2"
            onClick={() => onSelect(day.key)}>
            <span className="flex h-36 items-end justify-center gap-0.5 sm:gap-1.5" aria-hidden="true">
              <span className="w-[38%] max-w-7 rounded-t-sm bg-brand" style={{ height: `${day.sales / peak * 100}%` }} />
              <span className="w-[38%] max-w-7 rounded-t-sm bg-blue-300" style={{ height: `${day.collections / peak * 100}%` }} />
            </span>
            <span className="grid h-8 place-items-center text-[0.625rem] font-semibold sm:text-xs">{day.label}</span>
          </button>)}
        </div>
      </div>
      {active ? <div className="rounded-xl bg-blue-50/60 p-3 sm:flex sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 sm:p-4" aria-live="polite">
        <p className="mb-2 text-xs font-bold text-brand sm:mb-0">{active.date}</p>
        <dl className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:gap-6">
          <div className="min-w-0"><dt className="text-xs text-slate-600">{countLabel(active.saleCount, 'sale')}</dt><dd className="break-words font-bold tabular-nums">{money(active.sales)}</dd></div>
          <div className="min-w-0"><dt className="text-xs text-slate-600">{countLabel(active.paymentCount, 'payment')}</dt><dd className="break-words font-bold tabular-nums">{money(active.collections)}</dd></div>
          {active.saleCount > 0 && <div className="col-span-2 min-w-0"><dt className="text-xs text-slate-600">Sale margins</dt>
            <dd className="break-words font-bold tabular-nums">{marginLabel(active.salesWithoutCost < active.saleCount ? active.margin : null)}</dd>
            {active.salesWithoutCost > 0 && active.salesWithoutCost < active.saleCount && <dd className="text-xs text-slate-600">Excludes {countLabel(active.salesWithoutCost, 'sale')} without buying costs</dd>}
          </div>}
        </dl>
      </div> : <p className="text-xs text-slate-600">The medicine report date is outside this week. Select a chart day to see its totals.</p>}
    </div> : <Empty icon={BarChart3} title={days ? 'No activity in the last 7 days' : emptyTitle} detail="Sales and payments appear on the day they were recorded." />}
  </section>
}

function PaymentStatus({ counts, total, emptyTitle }) {
  return <section className="panel overflow-hidden">
    <PanelHead title="Payment status" subtitle="Across all recorded sales">
      <a className="text-link" href="#payments">Payments <ArrowRight size={16} aria-hidden="true" /></a>
    </PanelHead>
    {total ? <div className="space-y-4 px-4 py-5 sm:px-5">
      <p className="text-sm font-bold text-ink">{countLabel(total, 'sale')} total</p>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
        {statusItems.map(({ key, color }) => <span key={key} className={color} style={{ width: `${counts[key] / total * 100}%` }} />)}
      </div>
      <dl className="divide-y divide-slate-100">
        {statusItems.map(({ key, label, color }) => <div key={key} className="flex items-center justify-between gap-3 py-2.5">
          <dt className="inline-flex items-center gap-2 text-slate-600"><span className={`size-2.5 rounded-full ${color}`} aria-hidden="true" />{label}</dt>
          <dd className="font-bold tabular-nums">{counts[key]}</dd>
        </div>)}
      </dl>
    </div> : <Empty icon={Wallet} title={counts ? 'No sales recorded yet' : emptyTitle} detail="Track which sales are settled or still have a balance." />}
  </section>
}

export function Overview({ records, emptyTitle, onSale, onProduct, readOnly }) {
  const [reportDay, setReportDay] = useState('')
  const day = todayLabel()
  const stats = useMemo(() => records ? dashboardStats(records) : null, [records, day])
  const today = stats?.today
  const sales = records?.sales.filter((sale) => !isOpeningRecord(sale))
  const selectedDay = reportDay || today?.key || ''

  return <>
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      <Metric label="Sales today" value={today && money(today.sales)} detail={today ? `${countLabel(today.saleCount, 'sale')} recorded today` : 'Total value of sales today'} icon={ReceiptText} />
      <Metric label="Collected today" value={today && money(today.collections)} detail={today ? `${countLabel(today.paymentCount, 'payment')} received today` : 'Payments received today'} icon={Wallet} />
      <Metric label="Total customer debt" value={stats && money(0 - stats.outstanding)} detail={stats ? `${countLabel(stats.openCount, 'balance')} still open` : 'Money customers still owe'} icon={Clock3} />
      <Metric label="Low stock" value={stats?.lowStock.length} detail={stats ? `${stats.outOfStock} out of stock` : 'Medicines running low'} icon={AlertTriangle} />
    </div>

    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
      <WeeklyActivity days={stats?.days} selectedDay={selectedDay} onSelect={setReportDay} emptyTitle={emptyTitle} />
      <PaymentStatus counts={stats?.paymentStatus} total={sales?.length} emptyTitle={emptyTitle} />
      <MedicineSales records={records} day={selectedDay} today={today?.key} onDayChange={setReportDay} onProduct={onProduct} emptyTitle={emptyTitle} readOnly={readOnly} />
      <section className="panel overflow-hidden">
        <PanelHead title="Recent sales" subtitle="Select a sale to see its receipt and payments."><a className="text-link" href="#sales">All sales <ArrowRight size={16} aria-hidden="true" /></a></PanelHead>
        {sales?.length ? <SalesTable sales={sales.slice(0, 5)} onSale={onSale} />
          : <Empty icon={ReceiptText} title={records ? 'No sales recorded yet' : emptyTitle} detail="New sales and their payment status appear here." />}
      </section>
      <section className="panel overflow-hidden">
        <PanelHead title="Stock alerts" subtitle="Medicines running low"><a className="text-link" href="#inventory">Stock <ArrowRight size={16} aria-hidden="true" /></a></PanelHead>
        {stats?.lowStock.length ? <ul className="divide-y divide-slate-100">
          {stats.lowStock.slice(0, 5).map((product) => <li key={product.id} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <div className="min-w-0"><p className="break-words font-semibold">{product.name}</p><p className="text-xs text-slate-600">Reorder at {product.reorder_level} units</p></div>
            <span className={`badge ${product.stock === 0 ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-800'}`}>{product.stock === 0 ? 'Out of stock' : `${product.stock} left`}</span>
          </li>)}
        </ul> : <Empty icon={Box} title={stats ? 'No stock alerts' : emptyTitle} detail="Products that need restocking appear here." />}
      </section>
    </div>
  </>
}
