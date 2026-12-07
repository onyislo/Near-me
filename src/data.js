import { createClient } from '@supabase/supabase-js'

function connect() {
  const url = import.meta.env.VITE_SUPABASE_URL?.trim()
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
  if (!url || !key) return null
  try { return createClient(url, key) } catch { return null }
}

export const db = connect()
export const methods = ['Cash', 'M-Pesa', 'Card', 'Bank transfer']
export const cents = (value) => Math.round(Number(value) * 100)
const numbers = new Intl.NumberFormat('en-KE', { maximumFractionDigits: 2 })
export const money = (amount) => `KSh ${numbers.format(amount / 100)}`
export const saleNumber = (id) => `NM-${String(id).padStart(4, '0')}`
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

export async function result(request) {
  const { data, error } = await request
  if (error) throw new Error(error.message)
  return data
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

export async function loadRecords() {
  const [products, sales, payments] = await Promise.all([
    read('products', 'id,name,sku,price,stock,reorder_level'),
    read('sales', 'id,reference,total,created_at,sale_items(id,product_name,quantity,unit_price)'),
    read('payments', 'id,sale_id,amount,method,created_at'),
  ])
  const bySale = new Map()
  for (const payment of payments) {
    if (!bySale.has(payment.sale_id)) bySale.set(payment.sale_id, [])
    bySale.get(payment.sale_id).push(payment)
  }
  return {
    products: products.sort((left, right) => left.name.localeCompare(right.name)),
    sales: sales.map((sale) => {
      const entries = bySale.get(sale.id) || []
      const balance = cents(sale.total) - entries.reduce((total, entry) => total + cents(entry.amount), 0)
      return { ...sale, entries, balance, status: balance === 0 ? 'Paid' : entries.length ? 'Part-paid' : 'Unpaid' }
    }),
    payments,
  }
}

export function dashboardStats({ sales, payments, products }, now = new Date()) {
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(now.getTime() - (6 - index) * 86_400_000)
    return { key: dateKey(day), date: dateLabel(day), label: weekday.format(day), sales: 0, collections: 0, saleCount: 0, paymentCount: 0 }
  })
  const byDate = new Map(days.map((day) => [day.date, day]))
  const paymentStatus = { Paid: 0, 'Part-paid': 0, Unpaid: 0 }
  let outstanding = 0
  for (const sale of sales) {
    paymentStatus[sale.status] += 1
    if (sale.balance > 0) outstanding += sale.balance
    const day = byDate.get(dateLabel(sale.created_at))
    if (day) {
      day.sales += cents(sale.total)
      day.saleCount += 1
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
    openCount: paymentStatus['Part-paid'] + paymentStatus.Unpaid,
    lowStock,
    outOfStock: lowStock.filter((product) => product.stock === 0).length,
  }
}
