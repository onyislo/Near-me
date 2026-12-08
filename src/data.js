import { createClient } from '@supabase/supabase-js'

export const backendUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
let authStorageKey

function connect() {
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
  if (!backendUrl || !key) return null
  try {
    authStorageKey = `sb-${new URL(backendUrl).hostname.split('.')[0]}-auth-token`
    return createClient(backendUrl, key, { auth: { storageKey: authStorageKey } })
  } catch { return null }
}

export const db = connect()

export function rememberedAccountId() {
  if (!db) return null
  try { return JSON.parse(window.localStorage.getItem(authStorageKey))?.user?.id ?? null } catch { return null }
}

export const methods = ['Cash', 'M-Pesa', 'Card', 'Bank transfer']
export const cents = (value) => Math.round(Number(value) * 100)
const numbers = new Intl.NumberFormat('en-KE', { maximumFractionDigits: 2 })
export const money = (amount) => `KSh ${numbers.format(amount / 100)}`
const buyingPrices = new Intl.NumberFormat('en-KE', { maximumFractionDigits: 6 })
export const buyingPriceLabel = (price) => price == null ? 'Not recorded' : `KSh ${buyingPrices.format(price)}`
export const maxBuyingTotal = (units) => Math.min(9999999999.99, cents(99999999.99) * units / 100)
const microUnits = (price) => BigInt(Math.round(Number(price) * 1_000_000))
const roundRatio = (amount, divisor) => (amount + divisor / 2n) / divisor

export function averageBuyingPrice(product, units, purchaseTotal) {
  const previousPrice = product.buying_price ?? null
  if (units <= 0 || purchaseTotal == null) return previousPrice
  const previousUnits = previousPrice == null ? 0 : Math.max(0, product.stock)
  const previousCost = previousUnits ? microUnits(previousPrice) * BigInt(previousUnits) : 0n
  const totalCost = previousCost + BigInt(cents(purchaseTotal)) * 10_000n
  return Number(roundRatio(totalCost, BigInt(previousUnits + units))) / 1_000_000
}

export function saleMargin(items) {
  if (!items.length || items.some((item) => item.unit_cost == null)) return null
  let revenue = 0
  let cost = 0n
  for (const item of items) {
    revenue += cents(item.unit_price) * item.quantity
    cost += microUnits(item.unit_cost) * BigInt(item.quantity)
  }
  return revenue - Number(roundRatio(cost, 10_000n))
}

export const marginLabel = (margin) => margin == null ? 'Buying cost not recorded' : margin === 0 ? 'Break-even' : `Gross ${margin > 0 ? 'profit' : 'loss'}: ${money(Math.abs(margin))}`
export const saleNumber = (id) => String(id).startsWith('pending:') ? `Pending sale ${id.slice(8, 16)}` : `NM-${String(id).padStart(4, '0')}`
export const isOpeningRecord = (record) => record.opening_medicines != null
export const customerRecordLabel = (record) => isOpeningRecord(record) ? (cents(record.total) > 0 ? 'Opening balance' : 'Earlier medicines') : saleNumber(record.id)
export const billNumber = (id) => String(id).startsWith('pending:') ? `Pending bill ${id.slice(8, 16)}` : `SUP-${String(id).padStart(4, '0')}`
export const isLow = (product) => product.stock <= product.reorder_level
const businessDay = new Intl.DateTimeFormat('en-KE', { dateStyle: 'full', timeZone: 'Africa/Nairobi' })
const shortDay = new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium', timeZone: 'Africa/Nairobi' })
const weekday = new Intl.DateTimeFormat('en-KE', { weekday: 'short', timeZone: 'Africa/Nairobi' })
const calendarDay = new Intl.DateTimeFormat('en-KE', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Africa/Nairobi' })
export const todayLabel = () => businessDay.format(new Date())
export const dateLabel = (timestamp) => shortDay.format(new Date(timestamp))

function dateKey(date) {
  const { year, month, day } = Object.fromEntries(calendarDay.formatToParts(date).map(({ type, value }) => [type, value]))
  return `${year}-${month}-${day}`
}

export const todayKey = () => dateKey(new Date())

export async function result(request) {
  const { data, error, status } = await request
  if (error) throw Object.assign(new Error(error.message), { status, code: error.code })
  return data
}

const insertTables = { add_product: 'products', add_supplier: 'suppliers' }
export function writeLiveRecord(operation, payload) {
  if (navigator.onLine === false) throw new Error('Turn on Keep an offline copy before editing offline.')
  const table = insertTables[operation]
  return result(table ? db.from(table).insert(payload) : db.rpc(operation, payload))
}

async function readPages(createQuery, key = 'id') {
  const records = []
  let cursor = null
  while (true) {
    const query = createQuery().order(key, { ascending: false }).limit(200)
    const rows = await result(cursor === null ? query : query.lt(key, cursor))
    if (!rows.length) return records
    records.push(...rows)
    cursor = rows.at(-1)[key]
  }
}

const read = (table, columns) => readPages(() => db.from(table).select(columns))

export function loadMedicineSales(day) {
  return readPages(() => db.rpc('daily_medicine_sales', { p_day: day }), 'product_id')
}

export function offlineMedicineSales({ sales, products }, day) {
  const rows = new Map(products.map((product) => [product.id, {
    product_id: product.id, product_name: product.name, sku: product.sku,
    units_sold: 0, sales_amount: 0, stock_remaining: product.stock, reorder_level: product.reorder_level,
  }]))
  for (const sale of sales) {
    if (isOpeningRecord(sale) || dateKey(new Date(sale.created_at)) !== day) continue
    for (const item of sale.sale_items) {
      const row = rows.get(item.product_id)
      if (!row) continue
      row.units_sold += item.quantity
      row.sales_amount += cents(item.unit_price) * item.quantity
    }
  }
  return [...rows.values()].map((row) => ({ ...row, sales_amount: row.sales_amount / 100 }))
}

function groupBy(rows, key) {
  const groups = new Map()
  for (const row of rows) {
    const value = row[key]
    if (!groups.has(value)) groups.set(value, [])
    groups.get(value).push(row)
  }
  return groups
}

function withPayments(record, entries = []) {
  const paid = entries.reduce((total, entry) => total + cents(entry.amount), 0)
  const balance = cents(record.total) - paid
  return { ...record, entries, paid, balance, status: balance === 0 ? 'Paid' : paid > 0 ? 'Part-paid' : 'Unpaid' }
}

function accountTotals(contacts, records, key) {
  const byContact = groupBy(records, key)
  return contacts.map((contact) => {
    const transactions = byContact.get(contact.id) ?? []
    return {
      ...contact,
      transactions,
      paid: transactions.reduce((total, record) => total + record.paid, 0),
      balance: transactions.reduce((total, record) => total + record.balance, 0),
    }
  }).sort((left, right) => left.name.localeCompare(right.name))
}

export async function loadRecords() {
  const [products, rawSales, payments, customers, suppliers, rawBills, supplierPayments] = await Promise.all([
    read('products', 'id,name,sku,price,buying_price,stock,reorder_level'),
    read('sales', 'id,reference,total,created_at,customer_id,opening_medicines,sale_items(id,product_id,product_name,quantity,unit_price,unit_cost)'),
    read('payments', 'id,sale_id,amount,method,created_at'),
    read('customers', 'id,name,phone'),
    read('suppliers', 'id,name,phone'),
    read('supplier_bills', 'id,supplier_id,reference,total,due_on,created_at,delivery_items'),
    read('supplier_payments', 'id,bill_id,amount,method,created_at'),
  ])
  return assembleRecords({ products, rawSales, payments, customers, suppliers, rawBills, supplierPayments })
}

export function assembleRecords({ products, rawSales, payments, customers, suppliers, rawBills, supplierPayments }) {
  const bySale = groupBy(payments, 'sale_id')
  const byBill = groupBy(supplierPayments, 'bill_id')
  const customersById = new Map(customers.map((customer) => [customer.id, customer]))
  const sales = rawSales.map((sale) => ({
    ...withPayments(sale, bySale.get(sale.id)), customer: customersById.get(sale.customer_id), margin: saleMargin(sale.sale_items),
  }))
  const bills = rawBills.map((bill) => withPayments(bill, byBill.get(bill.id)))
  return {
    products: [...products].sort((left, right) => left.name.localeCompare(right.name)),
    sales,
    payments,
    customers: accountTotals(customers, sales, 'customer_id'),
    suppliers: accountTotals(suppliers, bills, 'supplier_id'),
    bills,
  }
}

export function dashboardStats({ sales, payments, products }, now = new Date()) {
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(now.getTime() - (6 - index) * 86_400_000)
    return { key: dateKey(day), date: dateLabel(day), label: weekday.format(day), sales: 0, collections: 0, saleCount: 0, paymentCount: 0, margin: 0, salesWithoutCost: 0 }
  })
  const byDate = new Map(days.map((day) => [day.date, day]))
  const paymentStatus = { Paid: 0, 'Part-paid': 0, Unpaid: 0 }
  let outstanding = 0
  let openCount = 0
  for (const sale of sales) {
    if (sale.balance > 0) {
      outstanding += sale.balance
      openCount += 1
    }
    if (isOpeningRecord(sale)) continue
    paymentStatus[sale.status] += 1
    const day = byDate.get(dateLabel(sale.created_at))
    if (day) {
      day.sales += cents(sale.total)
      day.saleCount += 1
      if (sale.margin == null) day.salesWithoutCost += 1
      else day.margin += sale.margin
    }
  }
  for (const payment of payments) {
    const day = byDate.get(dateLabel(payment.created_at))
    if (day) {
      day.collections += cents(payment.amount)
      day.paymentCount += 1
    }
  }
  const lowStock = products.filter(isLow).sort((left, right) => left.stock - right.stock || left.name.localeCompare(right.name))
  return {
    days,
    today: days.at(-1),
    paymentStatus,
    outstanding,
    openCount,
    lowStock,
    outOfStock: lowStock.filter((product) => product.stock === 0).length,
  }
}
