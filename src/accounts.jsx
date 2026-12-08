import { useState } from 'react'
import { Truck, UsersRound } from 'lucide-react'
import { billNumber, cents, dateLabel, money, saleNumber, todayKey } from './data'
import { ContactFields, Field, Form, MethodField, useRecordWrite } from './forms'
import { SearchList, StatusBadge } from './records'

const matchContact = (contact, query) => [contact.name, contact.phone].some((value) => value?.toLowerCase().includes(query))

function AmountSummary({ amounts }) {
  return <dl className="space-y-2 rounded-lg bg-slate-50 p-3">
    {amounts.map(([label, amount]) => <div key={label} className="flex justify-between gap-3">
      <dt>{label}</dt><dd className="whitespace-nowrap font-semibold tabular-nums">{money(amount)}</dd>
    </div>)}
  </dl>
}

export function ContactForm({ kind, done }) {
  const write = useRecordWrite()
  const supplier = kind === 'supplier'
  return <Form label={`Add ${kind}`} done={done} save={(values) => {
    const name = values.get('name').trim()
    if (!name) throw new Error(`Enter the ${kind} name.`)
    return write(supplier ? 'add_supplier' : 'add_customer', { name, phone: values.get('phone').trim() || null })
  }}>
    <ContactFields kind={supplier ? 'Supplier' : 'Customer'} />
  </Form>
}

function DebtBadge({ balance }) {
  return <span className={`badge ${balance > 0 ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'}`}>{balance > 0 ? 'Owes money' : 'No debt'}</span>
}

export function Customers({ records, emptyTitle, onCustomer }) {
  const unlinked = records?.sales.some((sale) => !sale.customer_id && sale.balance > 0)
  return <>
    {unlinked && <p className="rounded-lg bg-blue-50 p-3 text-slate-700">Some older sales have an unpaid balance but no customer. Open those sales in <a className="text-link" href="#payments">Payments</a> and choose Link customer.</p>}
    <SearchList title="Customer list" placeholder="Search name or phone" rows={records?.customers ?? []} match={matchContact}
      locked={!records} emptyTitle={records ? 'No customers added yet' : emptyTitle} emptyDetail={records && 'Add a customer here or when you record a sale.'} icon={UsersRound}>
      {(customers) => <div className="overflow-x-auto"><table className="records" aria-label="Customer balances"><thead><tr>
        <th scope="col">Customer</th><th scope="col">Amount owed</th><th scope="col">Status</th>
      </tr></thead><tbody>
        {customers.map((customer) => <tr key={customer.id}>
          <td><button type="button" className="text-link break-words text-left" onClick={() => onCustomer(customer.id)}>{customer.name}</button>
            {customer.phone && <p className="break-words text-xs text-slate-600">{customer.phone}</p>}
          </td>
          <td className="whitespace-nowrap font-semibold tabular-nums">{money(customer.balance)}</td>
          <td><DebtBadge balance={customer.balance} /></td>
        </tr>)}
      </tbody></table></div>}
    </SearchList>
  </>
}

export function CustomerDetails({ customer, onSale }) {
  if (!customer) return <p>This customer is no longer available.</p>
  const sales = [...customer.transactions].sort((left, right) => Number(right.balance > 0) - Number(left.balance > 0))
  return <div className="space-y-4">
    {customer.phone && <p className="break-words text-slate-600">Phone: {customer.phone}</p>}
    <DebtBadge balance={customer.balance} />
    <AmountSummary amounts={[
      ['Amount paid', customer.paid], ['Still owes', customer.balance],
    ]} />
    <div>
      <h3 className="font-bold">Customer sales</h3>
      {sales.length ? <ul className="divide-y divide-slate-100">
        {sales.map((sale) => <li key={sale.id} className="flex justify-between gap-3 py-2.5">
          <div className="min-w-0">
            <button type="button" className="text-link" onClick={() => onSale(sale.id)}>{saleNumber(sale.id)}</button>
            <p className="text-xs text-slate-600">{dateLabel(sale.created_at)} · {money(cents(sale.total))}</p>
          </div>
          <div className="shrink-0 text-right"><StatusBadge status={sale.status} />
            {sale.balance > 0 && <p className="mt-0.5 text-xs text-slate-600">{money(sale.balance)} owed</p>}
          </div>
        </li>)}
      </ul> : <p className="mt-1 text-slate-600">No sales recorded for this customer yet.</p>}
    </div>
  </div>
}

export function Suppliers({ records, emptyTitle, onSupplier }) {
  return <SearchList title="Supplier list" placeholder="Search name or phone" rows={records?.suppliers ?? []} match={matchContact}
    locked={!records} emptyTitle={records ? 'No suppliers added yet' : emptyTitle} emptyDetail={records && 'Add a supplier first, then record their bill.'} icon={Truck}>
    {(suppliers) => <div className="overflow-x-auto"><table className="records" aria-label="Supplier balances"><thead><tr>
      <th scope="col">Supplier</th><th scope="col">Amount paid</th><th scope="col">Still to pay</th>
    </tr></thead><tbody>
      {suppliers.map((supplier) => <tr key={supplier.id}>
        <td><button type="button" className="text-link break-words text-left" onClick={() => onSupplier(supplier.id)}>{supplier.name}</button>
          {supplier.phone && <p className="break-words text-xs text-slate-600">{supplier.phone}</p>}
        </td>
        <td className="whitespace-nowrap tabular-nums">{money(supplier.paid)}</td>
        <td><strong className="block whitespace-nowrap tabular-nums">{money(supplier.balance)}</strong>
          {supplier.transactions.length ? <StatusBadge status={supplier.balance > 0 ? supplier.paid > 0 ? 'Part-paid' : 'Unpaid' : 'Paid'} />
            : <span className="text-xs text-slate-600">No bills yet</span>}
        </td>
      </tr>)}
    </tbody></table></div>}
  </SearchList>
}

function BillDueDate({ bill }) {
  if (!bill.due_on) return null
  const overdue = bill.balance > 0 && bill.due_on < todayKey()
  return <p className={`text-xs ${overdue ? 'font-semibold text-red-700' : 'text-slate-600'}`}>{overdue ? 'Overdue' : 'Due date'} · {dateLabel(bill.due_on)}</p>
}

export function SupplierDetails({ supplier, onAddBill, onBill }) {
  if (!supplier) return <p>This supplier is no longer available.</p>
  return <div className="space-y-4">
    {supplier.phone && <p className="break-words text-slate-600">Phone: {supplier.phone}</p>}
    <AmountSummary amounts={[
      ['Total paid', supplier.paid], ['Still to pay', supplier.balance],
    ]} />
    <div>
      <h3 className="font-bold">Supplier bills</h3>
      {supplier.transactions.length ? <ul className="divide-y divide-slate-100">
        {supplier.transactions.map((bill) => <li key={bill.id} className="flex justify-between gap-3 py-2.5">
          <div className="min-w-0">
            <button type="button" className="text-link break-words text-left" onClick={() => onBill(bill.id)}>{bill.reference || billNumber(bill.id)}</button>
            <p className="text-xs text-slate-600">Recorded {dateLabel(bill.created_at)} · {money(cents(bill.total))}</p>
            <BillDueDate bill={bill} />
          </div>
          <div className="shrink-0 text-right"><StatusBadge status={bill.status} />
            {bill.balance > 0 && <p className="mt-0.5 text-xs text-slate-600">{money(bill.balance)} left to pay</p>}
          </div>
        </li>)}
      </ul> : <p className="mt-1 text-slate-600">No bills recorded for this supplier yet.</p>}
    </div>
    {onAddBill && <button type="button" className="primary" onClick={onAddBill}>Record supplier bill</button>}
  </div>
}

export function SupplierBillForm({ suppliers, supplierId, done }) {
  const write = useRecordWrite()
  const [total, setTotal] = useState('')
  const [paid, setPaid] = useState('0')
  const remaining = cents(total) - cents(paid)
  if (!suppliers.length) return <p className="text-slate-600">Add a supplier before recording a bill.</p>
  return <Form label="Save bill" done={done} save={(values) => write('create_supplier_bill', {
    p_supplier_id: values.get('supplier'), p_reference: values.get('reference').trim(),
    p_total: Number(total), p_paid: Number(paid), p_method: values.get('method'), p_due_on: values.get('dueOn') || null,
  })}>
    <p className="text-slate-600">Record each supplier bill once, even if it covers several medicines. Add the units separately in Stock.</p>
    <Field label="Supplier"><select className="field" name="supplier" defaultValue={supplierId || ''} required>
      <option value="">Choose a supplier</option>
      {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}{supplier.phone ? ` · ${supplier.phone}` : ''}</option>)}
    </select></Field>
    <Field label="Bill total (KSh)" type="number" min="0.01" max="9999999999.99" step="0.01" value={total} onChange={(event) => setTotal(event.target.value)} required />
    <Field label="Amount paid now (KSh)" type="number" min="0" max={total || '9999999999.99'} step="0.01" value={paid} onChange={(event) => setPaid(event.target.value)}
      hint="Leave this at 0 if you have not paid anything yet." required />
    {cents(total) > 0 && remaining >= 0 && <p className="rounded-lg bg-blue-50 p-3 text-brand">Still to pay: <strong>{money(remaining)}</strong></p>}
    {Number(paid) > 0 && <MethodField />}
    <Field label="Pay by (optional)" name="dueOn" type="date" />
    <Field label="Invoice number (optional)" name="reference" maxLength={80} />
  </Form>
}

export function SupplierBill({ bill, supplier, onPayment }) {
  if (!bill || !supplier) return <p>This bill is no longer available.</p>
  return <div className="space-y-4">
    <div>
      <p className="break-words font-semibold">{supplier.name}</p>
      <p className="break-words text-slate-600">{dateLabel(bill.created_at)}{bill.reference && ` · Invoice ${bill.reference}`}</p>
      <BillDueDate bill={bill} />
    </div>
    <StatusBadge status={bill.status} />
    <AmountSummary amounts={[
      ['Bill total', cents(bill.total)], ['Amount paid', bill.paid], ['Still to pay', bill.balance],
    ]} />
    <div>
      <h3 className="font-bold">Payment history</h3>
      {bill.entries.length ? <ul className="divide-y divide-slate-100">
        {bill.entries.map((entry) => <li key={entry.id} className="flex justify-between gap-3 py-2">
          <span className="text-slate-600">{entry.method} · {dateLabel(entry.created_at)}</span><strong className="whitespace-nowrap">{money(cents(entry.amount))}</strong>
        </li>)}
      </ul> : <p className="mt-1 text-slate-600">No payments recorded yet.</p>}
    </div>
    {bill.balance > 0 && onPayment && <button type="button" className="primary" onClick={onPayment}>Record supplier payment</button>}
  </div>
}

export function SupplierPaymentForm({ bill, supplier, done, refresh }) {
  const write = useRecordWrite()
  if (!bill || !supplier) return <p>This bill is no longer available.</p>
  if (bill.balance <= 0) return <p>This bill is already paid in full.</p>
  return <Form label="Save supplier payment" done={done} onError={refresh} save={(values) => write('record_supplier_payment', {
    p_bill_id: bill.id, p_amount: Number(values.get('amount')), p_method: values.get('method'),
  })}>
    <p className="break-words text-slate-600">{supplier.name} · {bill.reference || billNumber(bill.id)}</p>
    <AmountSummary amounts={[[ 'Still to pay', bill.balance ]]} />
    <Field label="Amount paid (KSh)" name="amount" type="number" min="0.01" max={bill.balance / 100} step="0.01" defaultValue={bill.balance / 100} required />
    <MethodField />
  </Form>
}
