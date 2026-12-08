import { assembleRecords, averageBuyingPrice, cents } from './data'

export const editLabels = {
  add_product: 'Add medicine', update_product: 'Edit medicine', change_stock: 'Change stock',
  add_customer: 'Add customer', add_supplier: 'Add supplier', create_sale: 'Record sale',
  link_sale_customer: 'Link customer', record_payment: 'Record customer payment',
  add_supplier_with_delivery: 'Add supplier and delivery', create_supplier_bill: 'Record supplier bill', record_supplier_payment: 'Record supplier payment',
}

export function projectRecords({ records, changes, resolved }) {
  if (!records || !changes?.length) return records
  const products = new Map(records.products.map((row) => [row.id, row]))
  const sales = new Map(records.sales.map((row) => [String(row.id), row]))
  const bills = new Map(records.bills.map((row) => [String(row.id), row]))
  const customers = new Map(records.customers.map((row) => [row.id, row]))
  const suppliers = new Map(records.suppliers.map((row) => [row.id, row]))
  const payments = [...records.payments]
  const supplierPayments = records.bills.flatMap((bill) => bill.entries)
  const resolve = (id) => resolved?.[id] ?? String(id)
  const addPayment = (rows, reference, id, amount, method, created_at, editId) => {
    if (amount > 0) rows.unshift({ id: editId, [reference]: id, amount, method, created_at })
  }

  for (const { id, operation, payload, occurredAt } of changes) {
    const temporaryId = `pending:${id}`
    const product = products.get(payload.p_product_id)
    switch (operation) {
      case 'add_product': products.set(id, { id, ...payload }); break
      case 'update_product':
        if (product) products.set(product.id, { ...product, name: payload.p_name, sku: payload.p_sku, price: payload.p_price,
          buying_price: payload.p_buying_price ?? product.buying_price, reorder_level: payload.p_reorder_level })
        break
      case 'change_stock':
        if (product) products.set(product.id, { ...product, stock: product.stock + payload.p_change,
          buying_price: averageBuyingPrice(product, payload.p_change, payload.p_purchase_total) })
        break
      case 'add_customer': {
        customers.set(id, { id, name: payload.p_name ?? payload.name, phone: payload.p_phone ?? payload.phone ?? null })
        const debt = payload.p_opening_debt ?? 0
        const medicines = payload.p_opening_medicines ?? []
        if (debt > 0 || medicines.length) sales.set(temporaryId, {
          id: temporaryId, customer_id: id, total: debt, opening_medicines: medicines, sale_items: [], created_at: occurredAt,
        })
        break
      }
      case 'add_supplier': suppliers.set(id, { id, ...payload }); break
      case 'create_sale': {
        const customerId = payload.p_customer_id ?? (payload.p_customer_name ? id : null)
        if (customerId === id) customers.set(id, { id, name: payload.p_customer_name, phone: payload.p_customer_phone })
        const items = payload.p_items.map((item) => {
          const row = products.get(item.product_id)
          if (row) products.set(row.id, { ...row, stock: row.stock - item.quantity })
          return { ...item, id: item.product_id, product_name: row?.name ?? 'Medicine', unit_cost: row?.buying_price ?? null }
        })
        sales.set(temporaryId, {
          id: temporaryId, reference: payload.p_reference, created_at: occurredAt, customer_id: customerId, sale_items: items,
          total: items.reduce((sum, item) => sum + cents(item.unit_price) * item.quantity, 0) / 100,
        })
        addPayment(payments, 'sale_id', temporaryId, payload.p_paid, payload.p_method, occurredAt, id)
        break
      }
      case 'link_sale_customer': {
        const saleId = resolve(payload.p_sale_id)
        const sale = sales.get(saleId)
        if (sale) sales.set(saleId, { ...sale, customer_id: payload.p_customer_id })
        break
      }
      case 'record_payment': {
        const sale = sales.get(resolve(payload.p_sale_id))
        if (sale) addPayment(payments, 'sale_id', sale.id, payload.p_amount, payload.p_method, occurredAt, id)
        break
      }
      case 'add_supplier_with_delivery':
      case 'create_supplier_bill': {
        const newSupplier = operation === 'add_supplier_with_delivery'
        const bill = newSupplier ? payload.p_bill : payload
        if (newSupplier) suppliers.set(id, { id, name: payload.p_name, phone: payload.p_phone })
        bills.set(temporaryId, { id: temporaryId, supplier_id: newSupplier ? id : bill.p_supplier_id, reference: bill.p_reference, total: bill.p_total,
          due_on: bill.p_due_on, created_at: occurredAt, delivery_items: bill.p_items ?? [] })
        addPayment(supplierPayments, 'bill_id', temporaryId, bill.p_paid, bill.p_method, occurredAt, id)
        break
      }
      case 'record_supplier_payment': {
        const bill = bills.get(resolve(payload.p_bill_id))
        if (bill) addPayment(supplierPayments, 'bill_id', bill.id, payload.p_amount, payload.p_method, occurredAt, id)
        break
      }
      default: break
    }
  }
  const newest = (left, right) => Date.parse(right.created_at) - Date.parse(left.created_at)
  return assembleRecords({ products: [...products.values()], rawSales: [...sales.values()].sort(newest), payments: payments.sort(newest),
    customers: [...customers.values()], suppliers: [...suppliers.values()], rawBills: [...bills.values()].sort(newest), supplierPayments: supplierPayments.sort(newest) })
}
