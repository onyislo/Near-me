begin;

create function public.delete_record(p_kind text, p_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  caller_id uuid := auth.uid();
  line record;
begin
  if caller_id is null then raise exception 'Sign in to delete records.'; end if;

  case p_kind
    when 'sale' then
      perform 1 from public.sales where id = p_id::bigint and owner_id = caller_id and opening_medicines is null for update;
      if not found then raise exception 'Sale not found.'; end if;

      for line in
        select product_id, sum(quantity)::integer as quantity, sum(quantity * unit_cost) as cost_total,
          count(unit_cost) = count(*) as has_cost
        from public.sale_items where sale_id = p_id::bigint and product_id is not null
        group by product_id order by product_id
      loop
        update public.products
        set stock = stock + line.quantity,
            buying_price = case when not line.has_cost then buying_price
              when stock = 0 or buying_price is null then round(line.cost_total / line.quantity, 6)
              else round((stock * buying_price + line.cost_total) / (stock + line.quantity), 6) end
        where id = line.product_id and owner_id = caller_id and stock + line.quantity <= 10000000;
        if not found and exists (select 1 from public.products where id = line.product_id and owner_id = caller_id) then
          raise exception 'Returning these units would exceed the stock limit.';
        end if;
      end loop;

      delete from public.sales where id = p_id::bigint and owner_id = caller_id;
    when 'opening_balance' then
      delete from public.sales where id = p_id::bigint and owner_id = caller_id and opening_medicines is not null;
    when 'payment' then
      delete from public.payments as payment using public.sales as sale
      where payment.id = p_id::bigint and payment.sale_id = sale.id and sale.owner_id = caller_id;
    when 'product' then
      delete from public.products where id = p_id::uuid and owner_id = caller_id;
    when 'customer' then
      begin
        delete from public.customers where id = p_id::uuid and owner_id = caller_id;
      exception when foreign_key_violation then
        raise exception 'Remove the customer’s sales and opening record before deleting the customer.';
      end;
    when 'supplier' then
      begin
        delete from public.suppliers where id = p_id::uuid and owner_id = caller_id;
      exception when foreign_key_violation then
        raise exception 'Remove the supplier’s bills before deleting the supplier.';
      end;
    when 'supplier_bill' then
      delete from public.supplier_bills where id = p_id::bigint and owner_id = caller_id;
    when 'supplier_payment' then
      delete from public.supplier_payments as payment using public.supplier_bills as bill
      where payment.id = p_id::bigint and payment.bill_id = bill.id and bill.owner_id = caller_id;
    else raise exception 'Choose a record to delete.';
  end case;

  if not found then raise exception 'This record is no longer available.'; end if;
end;
$$;

revoke execute on function public.delete_record(text, text) from public, anon, authenticated;
grant execute on function public.delete_record(text, text) to authenticated;

notify pgrst, 'reload schema';

commit;
