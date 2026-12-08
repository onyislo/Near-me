begin;

alter table public.products add column if not exists buying_price numeric(14,6) check (buying_price between 0 and 99999999.99);
alter table public.sale_items add column if not exists unit_cost numeric(14,6) check (unit_cost between 0 and 99999999.99);
alter table public.sales add column if not exists opening_medicines jsonb
  check (opening_medicines is null or (customer_id is not null and jsonb_typeof(opening_medicines) = 'array'));
alter table public.supplier_bills add column if not exists delivery_items jsonb not null default '[]'::jsonb check (jsonb_typeof(delivery_items) = 'array');
grant insert (buying_price) on public.products to authenticated;

create or replace function public.update_product(
  p_product_id uuid, p_name text, p_sku text, p_price numeric,
  p_reorder_level integer, p_stock_change integer, p_buying_price numeric
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_buying_price is not null and (p_buying_price not between 0 and 99999999.99 or p_buying_price <> round(p_buying_price, 2)) then
    raise exception 'Enter a valid buying cost per unit.';
  end if;
  perform public.update_product(p_product_id, p_name, p_sku, p_price, p_reorder_level, p_stock_change);
  if p_buying_price is not null then
    update public.products set buying_price = p_buying_price where id = p_product_id and owner_id = (select auth.uid());
  end if;
end;
$$;

create or replace function public.change_stock(p_product_id uuid, p_change integer, p_purchase_total numeric)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_purchase_total is null then
    perform public.change_stock(p_product_id, p_change);
    return;
  end if;
  if p_change is null or p_change not between 1 and 10000000 then
    raise exception 'Enter a valid number of units to add.';
  end if;
  if p_purchase_total not between 0 and least(9999999999.99, p_change * 99999999.99) or p_purchase_total <> round(p_purchase_total, 2) then
    raise exception 'Enter the total buying cost for the added units.';
  end if;
  update public.products
  set stock = stock + p_change,
      buying_price = case when stock = 0 or buying_price is null then round(p_purchase_total / p_change, 6)
        else round((stock * buying_price + p_purchase_total) / (stock + p_change), 6) end
  where id = p_product_id and owner_id = (select auth.uid()) and stock + p_change <= 10000000;
  if not found then raise exception 'Could not change stock. Check how many units are left and try again.'; end if;
end;
$$;

create or replace function public.write_sale(p_items jsonb, p_reference text, p_paid numeric, p_method text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  caller_id uuid := auth.uid();
  new_sale_id bigint;
  line record;
  sale_total numeric := 0;
  item_name text;
  item_price numeric;
  item_cost numeric;
begin
  if caller_id is null then raise exception 'Sign in to record sales.'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'Choose products to sell.'; end if;
  if jsonb_array_length(p_items) not between 1 and 30 then raise exception 'A sale needs 1–30 lines.'; end if;
  if p_paid is null or p_paid < 0 or p_paid <> round(p_paid, 2) then raise exception 'Invalid initial payment.'; end if;
  if exists (select 1 from jsonb_to_recordset(p_items) as item(product_id uuid, quantity integer, unit_price numeric)
             where product_id is null or quantity is null or quantity not between 1 and 10000
               or unit_price is null or unit_price not between 0 and 99999999.99) then
    raise exception 'Each sale line needs a product, price, and quantity from 1 to 10,000.';
  end if;

  insert into public.sales (owner_id, reference) values (caller_id, nullif(trim(p_reference), ''))
    returning id into new_sale_id;
  for line in
    select product_id, sum(quantity)::integer as quantity, min(unit_price) as unit_price, max(unit_price) as max_price
    from jsonb_to_recordset(p_items) as item(product_id uuid, quantity integer, unit_price numeric)
    group by product_id order by product_id
  loop
    update public.products set stock = stock - line.quantity
    where id = line.product_id and owner_id = caller_id and stock >= line.quantity
      and price = line.unit_price and price = line.max_price
    returning name, price, buying_price into item_name, item_price, item_cost;
    if not found then raise exception 'Stock or pricing changed. Refresh the workspace and try again.'; end if;
    insert into public.sale_items (sale_id, product_id, product_name, quantity, unit_price, unit_cost)
      values (new_sale_id, line.product_id, item_name, line.quantity, item_price, item_cost);
    sale_total := sale_total + item_price * line.quantity;
  end loop;

  update public.sales set total = sale_total where id = new_sale_id;
  if p_paid > 0 then perform public.record_payment(new_sale_id, p_paid, p_method); end if;
  return new_sale_id;
end;
$$;

create or replace function public.write_customer(
  p_customer_id uuid, p_name text, p_phone text, p_opening_debt numeric, p_opening_medicines jsonb, p_created_at timestamptz
) returns bigint language plpgsql set search_path = '' as $$
declare
  caller_id uuid := auth.uid();
  opening_id bigint;
  medicine record;
  medicines jsonb := '[]'::jsonb;
begin
  if caller_id is null then raise exception 'Sign in to add a customer.'; end if;
  if p_opening_debt is null or p_opening_debt not between 0 and 9999999999.99 or p_opening_debt <> round(p_opening_debt, 2) then
    raise exception 'Enter a valid opening debt amount.';
  end if;
  if jsonb_typeof(p_opening_medicines) is distinct from 'array' then raise exception 'Enter a list of medicines already taken.'; end if;
  if jsonb_array_length(p_opening_medicines) > 30 then raise exception 'Enter at most 30 medicines already taken.'; end if;
  for medicine in select * from jsonb_to_recordset(p_opening_medicines) as item(name text, quantity integer)
  loop
    if nullif(trim(medicine.name), '') is null or char_length(trim(medicine.name)) > 100
      or medicine.quantity is null or medicine.quantity not between 1 and 10000 then
      raise exception 'Enter a name and a valid unit count for each medicine.';
    end if;
    medicines := medicines || jsonb_build_array(jsonb_build_object('name', trim(medicine.name), 'quantity', medicine.quantity));
  end loop;

  insert into public.customers (id, owner_id, name, phone)
    values (p_customer_id, caller_id, trim(p_name), nullif(trim(p_phone), ''));
  if p_opening_debt > 0 or jsonb_array_length(medicines) > 0 then
    insert into public.sales (owner_id, customer_id, total, opening_medicines, created_at)
      values (caller_id, p_customer_id, p_opening_debt, medicines, p_created_at) returning id into opening_id;
  end if;
  return opening_id;
end;
$$;

create or replace function public.add_customer(p_name text, p_phone text, p_opening_debt numeric, p_opening_medicines jsonb)
returns bigint language sql security definer set search_path = '' as $$
  select public.write_customer(gen_random_uuid(), p_name, p_phone, p_opening_debt, p_opening_medicines, now());
$$;

create or replace function public.create_supplier_bill(
  p_supplier_id uuid, p_reference text, p_total numeric, p_paid numeric, p_method text, p_due_on date, p_items jsonb
) returns bigint language plpgsql security definer set search_path = '' as $$
declare
  bill_id bigint;
  item record;
  items jsonb := '[]'::jsonb;
  item_total numeric := 0;
begin
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'Enter a list of supplied items.'; end if;
  if jsonb_array_length(p_items) > 30 then raise exception 'Enter at most 30 supplied items.'; end if;
  for item in select * from jsonb_to_recordset(p_items) as entry(name text, quantity integer, total numeric)
  loop
    if nullif(trim(item.name), '') is null or char_length(trim(item.name)) > 100
      or item.quantity is null or item.quantity not between 1 and 10000000
      or item.total is null or item.total not between 0 and 9999999999.99 or item.total <> round(item.total, 2) then
      raise exception 'Enter a name, unit count, and valid cost for each supplied item.';
    end if;
    items := items || jsonb_build_array(jsonb_build_object('name', trim(item.name), 'quantity', item.quantity, 'total', item.total));
    item_total := item_total + item.total;
  end loop;
  if jsonb_array_length(items) > 0 and p_total is distinct from item_total then
    raise exception 'The bill total must match the costs of the supplied items.';
  end if;
  bill_id := public.create_supplier_bill(p_supplier_id, p_reference, p_total, p_paid, p_method, p_due_on);
  update public.supplier_bills set delivery_items = items where id = bill_id and owner_id = (select auth.uid());
  return bill_id;
end;
$$;

create or replace function public.write_supplier_delivery(p_supplier_id uuid, p_name text, p_phone text, p_bill jsonb)
returns bigint language plpgsql set search_path = '' as $$
declare
  caller_id uuid := auth.uid();
begin
  if caller_id is null then raise exception 'Sign in to add a supplier.'; end if;
  if jsonb_typeof(p_bill) is distinct from 'object' then raise exception 'Enter the delivery details.'; end if;
  insert into public.suppliers (id, owner_id, name, phone)
    values (p_supplier_id, caller_id, trim(p_name), nullif(trim(p_phone), ''));
  return public.create_supplier_bill(p_supplier_id, p_bill->>'p_reference', (p_bill->>'p_total')::numeric,
    (p_bill->>'p_paid')::numeric, p_bill->>'p_method', (p_bill->>'p_due_on')::date, p_bill->'p_items');
end;
$$;

create or replace function public.add_supplier_with_delivery(p_name text, p_phone text, p_bill jsonb)
returns bigint language sql security definer set search_path = '' as $$
  select public.write_supplier_delivery(gen_random_uuid(), p_name, p_phone, p_bill);
$$;

create or replace function public.apply_offline_edit(
  p_owner_id uuid, p_edit_id uuid, p_operation text, p_payload jsonb, p_occurred_at timestamptz
) returns text language plpgsql security definer set search_path = '' as $$
declare
  caller_id uuid := auth.uid();
  occurred_at timestamptz := least(coalesce(p_occurred_at, now()), now());
  args jsonb := p_payload;
  prior public.offline_edits%rowtype;
  reference_id text;
  saved_id text;
  parent_id bigint;
  last_payment_id bigint;
  contact_id uuid;
begin
  if caller_id is null or caller_id is distinct from p_owner_id then
    raise exception 'Sign in with the account that saved this change.' using errcode = '42501';
  end if;
  if jsonb_typeof(args) is distinct from 'object' then raise exception 'Invalid saved change.'; end if;

  insert into public.offline_edits (owner_id, edit_id, operation, payload)
    values (caller_id, p_edit_id, p_operation, args) on conflict do nothing;
  if not found then
    select * into prior from public.offline_edits where owner_id = caller_id and edit_id = p_edit_id;
    if prior.operation is distinct from p_operation or prior.payload is distinct from args then
      raise exception 'This change ID was already used for a different change.';
    end if;
    return prior.result_id;
  end if;

  if p_operation in ('record_payment', 'link_sale_customer', 'record_supplier_payment') then
    reference_id := args ->> case when p_operation = 'record_supplier_payment' then 'p_bill_id' else 'p_sale_id' end;
    if reference_id like 'pending:%' then
      select result_id into reference_id from public.offline_edits
        where owner_id = caller_id and edit_id = substring(reference_id from 9)::uuid
          and operation in (case when p_operation = 'record_supplier_payment' then 'create_supplier_bill' else 'create_sale' end,
            case p_operation when 'record_payment' then 'add_customer' when 'record_supplier_payment' then 'add_supplier_with_delivery' end);
      if reference_id is null then raise exception 'The earlier sale, balance, or bill has not synced.'; end if;
    end if;
    parent_id := reference_id::bigint;
  end if;

  case p_operation
    when 'add_product' then
      insert into public.products (id, owner_id, name, sku, price, stock, reorder_level, buying_price)
        values (p_edit_id, caller_id, args->>'name', args->>'sku', (args->>'price')::numeric,
          (args->>'stock')::integer, (args->>'reorder_level')::integer, (args->>'buying_price')::numeric);
    when 'update_product' then
      perform 1 from public.products where id = (args->>'p_product_id')::uuid and owner_id = caller_id
        and name is not distinct from (args #>> '{expected,name}')
        and sku is not distinct from (args #>> '{expected,sku}')
        and price is not distinct from (args #>> '{expected,price}')::numeric
        and reorder_level is not distinct from (args #>> '{expected,reorder_level}')::integer
        and (args->>'p_buying_price' is null or buying_price is not distinct from (args #>> '{expected,buying_price}')::numeric) for update;
      if not found then raise exception 'Medicine details changed on the server. Compare with the latest record and enter the edit again.'; end if;
      perform public.update_product((args->>'p_product_id')::uuid, args->>'p_name', args->>'p_sku',
        (args->>'p_price')::numeric, (args->>'p_reorder_level')::integer, 0, (args->>'p_buying_price')::numeric);
    when 'change_stock' then
      perform public.change_stock((args->>'p_product_id')::uuid, (args->>'p_change')::integer, (args->>'p_purchase_total')::numeric);
    when 'add_customer' then
      saved_id := public.write_customer(p_edit_id, coalesce(args->>'p_name', args->>'name'), coalesce(args->>'p_phone', args->>'phone'),
        coalesce((args->>'p_opening_debt')::numeric, 0), coalesce(args->'p_opening_medicines', '[]'::jsonb), occurred_at)::text;
    when 'add_supplier' then
      insert into public.suppliers (id, owner_id, name, phone) values (p_edit_id, caller_id, args->>'name', args->>'phone');
    when 'add_supplier_with_delivery' then
      parent_id := public.write_supplier_delivery(p_edit_id, args->>'p_name', args->>'p_phone', args->'p_bill');
      update public.supplier_bills set created_at = occurred_at where id = parent_id;
      update public.supplier_payments set created_at = occurred_at where bill_id = parent_id;
      saved_id := parent_id::text;
    when 'create_sale' then
      contact_id := (args->>'p_customer_id')::uuid;
      if contact_id is null and nullif(trim(args->>'p_customer_name'), '') is not null then
        insert into public.customers (id, owner_id, name, phone)
          values (p_edit_id, caller_id, trim(args->>'p_customer_name'), nullif(trim(args->>'p_customer_phone'), ''));
        contact_id := p_edit_id;
      end if;
      parent_id := public.create_sale(args->'p_items', args->>'p_reference', (args->>'p_paid')::numeric, args->>'p_method', contact_id, null, null);
      update public.sales set created_at = occurred_at where id = parent_id;
      update public.payments set created_at = occurred_at where sale_id = parent_id;
      saved_id := parent_id::text;
    when 'link_sale_customer' then
      perform public.link_sale_customer(parent_id, (args->>'p_customer_id')::uuid);
    when 'record_payment' then
      perform 1 from public.sales where id = parent_id and owner_id = caller_id for update;
      if not found then raise exception 'Sale not found.'; end if;
      select coalesce(max(id), 0) into last_payment_id from public.payments where sale_id = parent_id;
      perform public.record_payment(parent_id, (args->>'p_amount')::numeric, args->>'p_method');
      update public.payments set created_at = occurred_at where sale_id = parent_id and id > last_payment_id;
    when 'create_supplier_bill' then
      parent_id := public.create_supplier_bill((args->>'p_supplier_id')::uuid, args->>'p_reference', (args->>'p_total')::numeric,
        (args->>'p_paid')::numeric, args->>'p_method', (args->>'p_due_on')::date, coalesce(args->'p_items', '[]'::jsonb));
      update public.supplier_bills set created_at = occurred_at where id = parent_id;
      update public.supplier_payments set created_at = occurred_at where bill_id = parent_id and id > last_payment_id;
      saved_id := parent_id::text;
    when 'record_supplier_payment' then
      perform 1 from public.supplier_bills where id = parent_id and owner_id = caller_id for update;
      if not found then raise exception 'Supplier bill not found.'; end if;
      select coalesce(max(id), 0) into last_payment_id from public.supplier_payments where bill_id = parent_id;
      perform public.record_supplier_payment(parent_id, (args->>'p_amount')::numeric, args->>'p_method');
      update public.supplier_payments set created_at = occurred_at where bill_id = parent_id and id > last_payment_id;
    else raise exception 'Unknown offline change.';
  end case;

  update public.offline_edits set result_id = saved_id where owner_id = caller_id and edit_id = p_edit_id;
  return saved_id;
end;
$$;

revoke execute on function public.write_customer(uuid, text, text, numeric, jsonb, timestamptz),
  public.write_supplier_delivery(uuid, text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.update_product(uuid, text, text, numeric, integer, integer, numeric),
  public.change_stock(uuid, integer, numeric), public.add_customer(text, text, numeric, jsonb),
  public.create_supplier_bill(uuid, text, numeric, numeric, text, date, jsonb), public.add_supplier_with_delivery(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.update_product(uuid, text, text, numeric, integer, integer, numeric),
  public.change_stock(uuid, integer, numeric), public.add_customer(text, text, numeric, jsonb),
  public.create_supplier_bill(uuid, text, numeric, numeric, text, date, jsonb), public.add_supplier_with_delivery(text, text, jsonb) to authenticated;

notify pgrst, 'reload schema';

commit;
