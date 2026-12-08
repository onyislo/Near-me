import { useId, useRef, useState } from 'react'
import { Plus, Trash2, Truck, UsersRound } from 'lucide-react'
import { billNumber, cents, customerRecordLabel, dateLabel, isOpeningRecord, money, todayKey } from './data'
import { ContactFields, DeleteRecordButton, Field, Form, MethodField, useRecordWrite } from './forms'
import { SearchList, StatusBadge } from './records'

const matchContact = (contact, query) => [contact.name, contact.phone].some((value) => value?.toLowerCase().includes(query))

function AmountSummary({ amounts }) {
  return <dl className="space-y-2 rounded-lg bg-slate-50 p-3">
    {amounts.map(([label, amount]) => <div key={label} className="flex justify-between gap-3">
      <dt>{label}</dt><dd className="whitespace-nowrap font-semibold tabular-nums">{money(amount)}</dd>
    </div>)}
  </dl>
}

function CustomerOpeningFields({ products }) {
  const listId = useId()
  const nextLine = useRef(0)
  const [hasDebt, setHasDebt] = useState(false)
  const [lines, setLines] = useState([])
  return <>
    <Field label="Does this customer already owe money?">
      <select className="field" value={hasDebt ? 'yes' : 'no'} onChange={(event) => setHasDebt(event.target.value === 'yes')}>
        <option value="no">No debt</option><option value="yes">Has an existing debt</option>
      </select>
    </Field>
    {hasDebt && <Field label="Amount they already owe (KSh)" name="openingDebt" type="number" min="0.01" max="9999999999.99" step="0.01" required />}
    <div className="space-y-3 rounded-lg border border-slate-200 p-3">
      <h3 className="font-semibold">Medicines already taken (optional)</h3>
      <p className="text-sm text-slate-600">This is past history. It won’t deduct stock or count as a new sale.</p>
      <datalist id={listId}>{[...new Set(products.map((product) => product.name))].map((name) => <option key={name} value={name} />)}</datalist>
      {lines.map((line, index) => <div key={line} className="grid grid-cols-[minmax(0,1fr)_4.5rem_auto] items-end gap-2">
        <Field label={`Medicine ${index + 1}`} name="openingMedicine" list={listId} maxLength={100} required />
        <Field label="Units" name="openingQuantity" type="number" min="1" max="10000" defaultValue="1" required />
        <button type="button" className="grid size-10 place-items-center rounded-lg text-slate-600 hover:bg-slate-100" aria-label={`Remove medicine ${index + 1}`} onClick={() => setLines(lines.filter((item) => item !== line))}><Trash2 size={17} /></button>
      </div>)}
      <button type="button" className="text-link" disabled={lines.length >= 30} onClick={() => setLines([...lines, nextLine.current++])}><Plus size={16} /> Add medicine taken</button>
    </div>
  </>
}

export function CustomerForm({ done, products = [] }) {
  const write = useRecordWrite()
  return <Form label="Add customer" done={done} save={(values) => {
    const name = values.get('name').trim()
    if (!name) throw new Error('Enter the customer name.')
    const phone = values.get('phone').trim() || null
    const quantities = values.getAll('openingQuantity')
    const medicines = values.getAll('openingMedicine').map((item, index) => ({ name: item.trim(), quantity: Number(quantities[index]) }))
    if (medicines.some((medicine) => !medicine.name)) throw new Error('Enter the name of each medicine taken.')
    return write('add_customer', { p_name: name, p_phone: phone, p_opening_debt: Number(values.get('openingDebt')), p_opening_medicines: medicines })
  }}>
    <ContactFields kind="Customer" />
    <CustomerOpeningFields products={products} />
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
      <h3 className="font-bold">Sales and medicine history</h3>
      {sales.length ? <ul className="divide-y divide-slate-100">
        {sales.map((sale) => {
          const opening = isOpeningRecord(sale)
          const historyOnly = opening && cents(sale.total) === 0
          const items = sale.opening_medicines ?? sale.sale_items
          return <li key={sale.id} className="flex justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <button type="button" className="text-link" onClick={() => onSale(sale.id)}>{customerRecordLabel(sale)}</button>
              <p className="text-xs text-slate-600">{opening && 'Recorded '}{dateLabel(sale.created_at)}{!historyOnly && ` · ${money(cents(sale.total))}`}</p>
              {items.length > 0 && <ul className="mt-1 text-sm text-slate-600">{items.map((item, index) => <li key={item.id ?? index} className="break-words">{item.quantity} × {item.product_name ?? item.name}</li>)}</ul>}
            </div>
            {!historyOnly && <div className="shrink-0 text-right"><StatusBadge status={sale.status} />
              {sale.balance > 0 && <p className="mt-0.5 text-xs text-slate-600">{money(sale.balance)} owed</p>}
            </div>}
          </li>
        })}
      </ul> : <p className="mt-1 text-slate-600">No sales or medicines recorded for this customer yet.</p>}
    </div>
    <DeleteRecordButton kind="customer" id={customer.id} name={customer.name} />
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
    <div className="flex flex-wrap items-center gap-2">
      {onAddBill && <button type="button" className="primary" onClick={onAddBill}>Record supplier bill</button>}
      <DeleteRecordButton kind="supplier" id={supplier.id} name={supplier.name} />
    </div>
  </div>
}

export function SupplierForm({ done, products = [] }) {
  const write = useRecordWrite()
  return <SupplierBillEditor label="Add supplier" done={done} products={products} optional save={(values, bill) => {
    const name = values.get('name').trim()
    if (!name) throw new Error('Enter the supplier name.')
    const phone = values.get('phone').trim() || null
    return bill ? write('add_supplier_with_delivery', { p_name: name, p_phone: phone, p_bill: bill }) : write('add_supplier', { name, phone })
  }}>
    <ContactFields kind="Supplier" />
  </SupplierBillEditor>
}

function SupplierBillEditor({ label, save, done, products, optional, children }) {
  const listId = useId()
  const nextLine = useRef(0)
  const [includeBill, setIncludeBill] = useState(!optional)
  const [lines, setLines] = useState([])
  const [billTotal, setBillTotal] = useState('')
  const [payment, setPayment] = useState('none')
  const [paid, setPaid] = useState('')
  const total = lines.length ? lines.reduce((sum, line) => sum + cents(line.cost), 0) : cents(billTotal)
  const amountPaid = payment === 'full' ? total : payment === 'part' ? cents(paid) : 0
  const validPartial = payment !== 'part' || (amountPaid > 0 && amountPaid < total)

  return <Form label={label} done={done} save={(values) => {
    if (!includeBill) return save(values, null)
    if (!(total > 0 && total <= cents(9999999999.99))) throw new Error('Enter a valid bill total.')
    if (!validPartial) throw new Error('Enter a partial payment greater than zero and less than the bill total.')
    const quantities = values.getAll('deliveryQuantity')
    const items = values.getAll('deliveryItem').map((item, index) => ({ name: item.trim(), quantity: Number(quantities[index]), total: cents(lines[index].cost) / 100 }))
    if (items.some((item) => !item.name)) throw new Error('Enter a name for each supplied item.')
    return save(values, {
      p_items: items, p_total: total / 100, p_paid: amountPaid / 100, p_method: amountPaid > 0 ? values.get('method') : null,
      p_due_on: values.get('dueOn') || null, p_reference: values.get('reference').trim(),
    })
  }}>
    {children}
    {optional && <Field label="Add a delivery for this supplier?">
      <select className="field" value={includeBill ? 'yes' : 'no'} onChange={(event) => setIncludeBill(event.target.value === 'yes')}>
        <option value="no">Just add the supplier</option><option value="yes">Record delivery and payment</option>
      </select>
    </Field>}
    {includeBill && <>
      <div className="space-y-3 rounded-lg border border-slate-200 p-3">
        <h3 className="font-semibold">Medicines or stock supplied (optional)</h3>
        <p className="text-sm text-slate-600">Record each delivery once. Add its units separately in Stock if you haven’t counted them yet.</p>
        <datalist id={listId}>{[...new Set(products.map((product) => product.name))].map((name) => <option key={name} value={name} />)}</datalist>
        {lines.map((line, index) => <div key={line.id} className="space-y-2 border-b border-slate-100 pb-3">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
            <Field label={`Supplied item ${index + 1}`} name="deliveryItem" list={listId} maxLength={100} required />
            <button type="button" className="grid size-10 place-items-center rounded-lg text-slate-600 hover:bg-slate-100" aria-label={`Remove item ${index + 1}`} onClick={() => setLines(lines.filter(({ id }) => id !== line.id))}><Trash2 size={17} /></button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Units" name="deliveryQuantity" type="number" min="1" max="10000000" defaultValue="1" required />
            <Field label="Cost for these units (KSh)" type="number" min="0" max="9999999999.99" step="0.01" value={line.cost} required
              onChange={(event) => setLines(lines.map((previous) => previous.id === line.id ? { ...previous, cost: event.target.value } : previous))} />
          </div>
        </div>)}
        <button type="button" className="text-link" disabled={lines.length >= 30} onClick={() => setLines([...lines, { id: nextLine.current++, cost: '' }])}><Plus size={16} /> Add supplied item</button>
      </div>
      {!lines.length && <Field label="Bill total (KSh)" type="number" min="0.01" max="9999999999.99" step="0.01" value={billTotal} onChange={(event) => setBillTotal(event.target.value)} required />}
      <Field label="How much did you pay the supplier?">
        <select className="field" value={payment} onChange={(event) => setPayment(event.target.value)}>
          <option value="none">Not paid yet</option><option value="part">Paid part</option><option value="full">Paid in full</option>
        </select>
      </Field>
      {payment === 'part' && <Field label="Amount already paid (KSh)" type="number" min="0.01" max={total > 1 ? (total - 1) / 100 : undefined} step="0.01" value={paid} onChange={(event) => setPaid(event.target.value)} required />}
      {payment !== 'none' && <MethodField />}
      {total > 0 && validPartial && <AmountSummary amounts={[[ 'Bill total', total ], [ 'Amount paid', amountPaid ], [ 'Still to pay', total - amountPaid ]]} />}
      <Field label="Pay by (optional)" name="dueOn" type="date" />
      <Field label="Invoice number (optional)" name="reference" maxLength={80} />
    </>}
  </Form>
}

export function SupplierBillForm({ suppliers, supplierId, done, products = [] }) {
  const write = useRecordWrite()
  if (!suppliers.length) return <p className="text-slate-600">Add a supplier before recording a bill.</p>
  return <SupplierBillEditor label="Save bill" products={products} done={done} save={(values, bill) => write('create_supplier_bill', { ...bill, p_supplier_id: values.get('supplier') })}>
    <Field label="Supplier"><select className="field" name="supplier" defaultValue={supplierId || ''} required>
      <option value="">Choose a supplier</option>
      {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}{supplier.phone ? ` · ${supplier.phone}` : ''}</option>)}
    </select></Field>
  </SupplierBillEditor>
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
    {bill.delivery_items?.length > 0 && <div>
      <h3 className="font-bold">Supplied items</h3>
      <ul className="divide-y divide-slate-100">{bill.delivery_items.map((item, index) => <li key={index} className="flex justify-between gap-3 py-2">
        <span className="min-w-0 break-words">{item.quantity} × {item.name}</span><strong className="shrink-0 whitespace-nowrap">{money(cents(item.total))}</strong>
      </li>)}</ul>
    </div>}
    <AmountSummary amounts={[
      ['Bill total', cents(bill.total)], ['Amount paid', bill.paid], ['Still to pay', bill.balance],
    ]} />
    <div>
      <h3 className="font-bold">Payment history</h3>
      {bill.entries.length ? <ul className="divide-y divide-slate-100">
        {bill.entries.map((entry) => <li key={entry.id} className="flex justify-between gap-3 py-2">
          <span className="text-slate-600">{entry.method} · {dateLabel(entry.created_at)}</span>
          <div className="text-right"><strong className="block whitespace-nowrap">{money(cents(entry.amount))}</strong>
            <DeleteRecordButton kind="supplier_payment" id={entry.id} name={`${money(cents(entry.amount))} · ${billNumber(bill.id)}`} />
          </div>
        </li>)}
      </ul> : <p className="mt-1 text-slate-600">No payments recorded yet.</p>}
    </div>
    <div className="flex flex-wrap items-center gap-2">
      {bill.balance > 0 && onPayment && <button type="button" className="primary" onClick={onPayment}>Record supplier payment</button>}
      <DeleteRecordButton kind="supplier_bill" id={bill.id} name={billNumber(bill.id)} />
    </div>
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
