import { ArrowLeft, FileText, Printer } from 'lucide-react'
import { cents, dateLabel, isOpeningRecord, money, saleNumber } from './data'
import { SearchList, StatusBadge } from './records'

const isPendingInvoice = (id) => String(id).startsWith('pending:')
const invoiceNumber = (id) => isPendingInvoice(id) ? `Pending invoice ${String(id).slice(8, 16)}` : `INV-${String(id).padStart(4, '0')}`

function InvoicePreview({ sale, onBack, onPayment }) {
  const pending = isPendingInvoice(sale.id)
  const pendingPayment = sale.entries.some(({ id }) => !/^\d+$/.test(String(id)))
  const methods = [...new Set(sale.entries.map(({ method }) => method))]
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <button type="button" className="text-link min-h-11" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" />All invoices</button>
      <div className="flex flex-wrap gap-2">
        {sale.balance > 0 && onPayment && <button type="button" className="secondary" onClick={() => onPayment(sale.id)}>Record payment</button>}
        <button type="button" className="primary" disabled={pending || pendingPayment} onClick={() => window.print()}>
          <Printer size={16} aria-hidden="true" />Print / Save PDF
        </button>
      </div>
    </div>
    {(pending || pendingPayment) && <p role="status" className="rounded-lg bg-blue-50 p-3 text-brand">Sync this invoice and its payments before printing.</p>}
    <article className="invoice-sheet panel space-y-5 p-4 sm:p-6" aria-labelledby="invoice-number">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
        <div><p className="section-label">Near Me Pharmacy</p><h2 id="invoice-number" className="mt-1 text-2xl font-bold">{invoiceNumber(sale.id)}</h2></div>
        <StatusBadge status={sale.status} />
      </header>
      <dl className="grid grid-cols-2 gap-4 text-slate-600">
        <div className="min-w-0"><dt className="font-semibold text-ink">Bill to</dt><dd className="break-words">{sale.customer?.name || (sale.balance > 0 ? 'Customer not recorded' : 'Walk-in customer')}</dd>
          {sale.customer?.phone && <dd className="break-words">{sale.customer.phone}</dd>}
        </div>
        <div className="min-w-0"><dt className="font-semibold text-ink">Invoice date</dt><dd>{dateLabel(sale.created_at)}</dd><dd>{saleNumber(sale.id)}</dd></div>
        {sale.reference && <div className="col-span-2 min-w-0"><dt className="font-semibold text-ink">Reference</dt><dd className="break-words">{sale.reference}</dd></div>}
      </dl>
      <div className="overflow-x-auto"><table className="records" aria-label="Invoice items"><thead><tr>
        <th scope="col">Item</th><th scope="col">Units</th><th scope="col" className="whitespace-nowrap">Unit price</th><th scope="col">Amount</th>
      </tr></thead><tbody>
        {sale.sale_items.map((item) => <tr key={item.id}>
          <td className="min-w-20 break-words">{item.product_name}</td><td className="tabular-nums">{item.quantity}</td>
          <td className="whitespace-nowrap tabular-nums">{money(cents(item.unit_price))}</td>
          <td className="whitespace-nowrap font-semibold tabular-nums">{money(cents(item.unit_price) * item.quantity)}</td>
        </tr>)}
      </tbody></table></div>
      <dl className="invoice-totals ml-auto max-w-sm space-y-2 border-t border-slate-200 pt-3 tabular-nums">
        <div className="flex justify-between gap-3"><dt>Invoice total</dt><dd className="font-semibold">{money(cents(sale.total))}</dd></div>
        <div className="flex justify-between gap-3"><dt>Amount paid</dt><dd className="font-semibold">{money(sale.paid)}</dd></div>
        <div className="flex justify-between gap-3 font-bold"><dt>Balance due</dt><dd>{money(sale.balance)}</dd></div>
        {methods.length > 0 && <div className="flex justify-between gap-3 text-sm text-slate-600"><dt>Payment methods</dt><dd className="text-right">{methods.join(', ')}</dd></div>}
      </dl>
    </article>
  </>
}

export function Invoices({ records, emptyTitle, selectedId, onSelect, onPayment }) {
  const invoices = records?.sales.filter((sale) => !isOpeningRecord(sale)) ?? []
  const selected = selectedId == null ? null : invoices.find((sale) => String(sale.id) === String(selectedId))
  if (selected) return <InvoicePreview sale={selected} onBack={() => onSelect(null)} onPayment={onPayment} />
  const match = (sale, query) => [invoiceNumber(sale.id), saleNumber(sale.id), sale.customer?.name, sale.customer?.phone, sale.reference, sale.status]
    .some((value) => value?.toLowerCase().includes(query))
  return <SearchList title="Customer invoices" placeholder="Search invoice or customer" rows={invoices} match={match}
    emptyTitle={records ? 'No invoices yet' : emptyTitle} emptyDetail={records && 'Recorded sales appear here as invoices.'} locked={!records} icon={FileText}>
    {(rows) => <div className="overflow-x-auto"><table className="records" aria-label="Customer invoices"><thead><tr>
      <th scope="col">Invoice</th><th scope="col" className="hidden sm:table-cell">Date</th><th scope="col">Total</th><th scope="col">Status</th>
    </tr></thead><tbody>
      {rows.map((sale) => <tr key={sale.id}>
        <td><button type="button" className="text-link text-left" onClick={() => onSelect(sale.id)}>{invoiceNumber(sale.id)}</button>
          <p className="break-words text-xs text-slate-600">{sale.customer?.name || (sale.balance > 0 ? 'Customer not recorded' : 'Walk-in customer')}</p>
          <p className="text-xs text-slate-600 sm:hidden">{dateLabel(sale.created_at)}</p>
        </td>
        <td className="hidden whitespace-nowrap text-slate-600 sm:table-cell">{dateLabel(sale.created_at)}</td>
        <td className="whitespace-nowrap font-semibold tabular-nums">{money(cents(sale.total))}</td>
        <td><StatusBadge status={sale.status} />{sale.balance > 0 && <p className="mt-0.5 whitespace-nowrap text-xs text-slate-600">{money(sale.balance)} due</p>}</td>
      </tr>)}
    </tbody></table></div>}
  </SearchList>
}
