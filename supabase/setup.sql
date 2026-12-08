begin;

do $near_me_setup$
begin
  if to_regclass('public.products') is null then
    execute $schema_migration$
create table public.products (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 100),
  sku text check (char_length(sku) between 1 and 40),
  price numeric(10,2) not null check (price between 0 and 99999999.99),
  stock integer not null default 0 check (stock between 0 and 10000000),
  reorder_level integer not null default 5 check (reorder_level between 0 and 10000000),
  unique (owner_id, sku)
);

create table public.sales (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users on delete cascade,
  reference text check (char_length(reference) <= 80),
  total numeric(16,2) not null default 0 check (total >= 0),
  created_at timestamptz not null default now()
);

create table public.sale_items (
  id bigint generated always as identity primary key,
  sale_id bigint not null references public.sales on delete cascade,
  product_id uuid references public.products on delete set null,
  product_name text not null,
  quantity integer not null check (quantity > 0),
  unit_price numeric(10,2) not null check (unit_price >= 0)
);

create table public.payments (
  id bigint generated always as identity primary key,
  sale_id bigint not null references public.sales on delete cascade,
  amount numeric(16,2) not null check (amount > 0),
  method text not null check (method in ('Cash', 'M-Pesa', 'Card', 'Bank transfer')),
  created_at timestamptz not null default now()
);

create index sales_owner_id_idx on public.sales (owner_id, id);
create index sales_owner_day_idx on public.sales (owner_id, created_at, id);
create index sale_items_sale_id_idx on public.sale_items (sale_id);
create index payments_sale_id_idx on public.payments (sale_id);

alter table public.products enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.payments enable row level security;

create policy products_read on public.products for select to authenticated
  using (owner_id = (select auth.uid()));
create policy products_add on public.products for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy sales_read on public.sales for select to authenticated
  using (owner_id = (select auth.uid()));
create policy sale_items_read on public.sale_items for select to authenticated
  using (exists (select 1 from public.sales where sales.id = sale_items.sale_id and sales.owner_id = (select auth.uid())));
create policy payments_read on public.payments for select to authenticated
  using (exists (select 1 from public.sales where sales.id = payments.sale_id and sales.owner_id = (select auth.uid())));

revoke all on public.products, public.sales, public.sale_items, public.payments from public, anon, authenticated;
grant select on public.products, public.sales, public.sale_items, public.payments to authenticated;
grant insert (name, sku, price, stock, reorder_level) on public.products to authenticated;

create function public.update_product(
  p_product_id uuid, p_name text, p_sku text, p_price numeric,
  p_reorder_level integer, p_stock_change integer
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_stock_change is null or p_stock_change not between -10000000 and 10000000 then
    raise exception 'Enter a valid stock change.';
  end if;
  update public.products
  set name = trim(p_name), sku = nullif(trim(p_sku), ''), price = p_price,
      reorder_level = p_reorder_level, stock = stock + p_stock_change
  where id = p_product_id and owner_id = (select auth.uid())
    and stock + p_stock_change between 0 and 10000000;
  if not found then raise exception 'Product not found, or stock would be out of range.'; end if;
end;
$$;

create function public.record_payment(p_sale_id bigint, p_amount numeric, p_method text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  sale_total numeric;
  amount_paid numeric;
begin
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter a positive payment amount with at most two decimal places.';
  end if;
  if p_method is null or p_method not in ('Cash', 'M-Pesa', 'Card', 'Bank transfer') then
    raise exception 'Choose a payment method.';
  end if;
  select total into sale_total from public.sales
    where id = p_sale_id and owner_id = (select auth.uid()) for update;
  if not found then raise exception 'Sale not found.'; end if;
  select coalesce(sum(amount), 0) into amount_paid from public.payments where sale_id = p_sale_id;
  if p_amount > sale_total - amount_paid then raise exception 'Payment exceeds the remaining balance.'; end if;
  insert into public.payments (sale_id, amount, method) values (p_sale_id, p_amount, p_method);
end;
$$;

create function public.create_sale(p_items jsonb, p_reference text, p_paid numeric, p_method text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  caller_id uuid := auth.uid();
  new_sale_id bigint;
  line record;
  sale_total numeric := 0;
  item_name text;
  item_price numeric;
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
    returning name, price into item_name, item_price;
    if not found then raise exception 'Stock or pricing changed. Refresh the workspace and try again.'; end if;
    insert into public.sale_items (sale_id, product_id, product_name, quantity, unit_price)
      values (new_sale_id, line.product_id, item_name, line.quantity, item_price);
    sale_total := sale_total + item_price * line.quantity;
  end loop;

  update public.sales set total = sale_total where id = new_sale_id;
  if p_paid > 0 then perform public.record_payment(new_sale_id, p_paid, p_method); end if;
  return new_sale_id;
end;
$$;

create function public.daily_medicine_sales(
  p_day date default (now() at time zone 'Africa/Nairobi')::date
) returns table (
  product_id uuid,
  product_name text,
  sku text,
  units_sold bigint,
  sales_amount numeric,
  stock_remaining integer,
  reorder_level integer
) language sql stable security invoker set search_path = '' as $$
  with sold as (
    select item.product_id, sum(item.quantity) as units_sold,
           sum(item.quantity * item.unit_price) as sales_amount
    from public.sales as sale
    join public.sale_items as item on item.sale_id = sale.id
    where sale.owner_id = (select auth.uid())
      and sale.created_at >= (p_day::timestamp at time zone 'Africa/Nairobi')
      and sale.created_at < ((p_day + 1)::timestamp at time zone 'Africa/Nairobi')
      and item.product_id is not null
    group by item.product_id
  )
  select product.id, product.name, product.sku,
         coalesce(sold.units_sold, 0::bigint), coalesce(sold.sales_amount, 0::numeric),
         product.stock, product.reorder_level
  from public.products as product
  left join sold on sold.product_id = product.id
  where product.owner_id = (select auth.uid());
$$;

revoke execute on function public.update_product(uuid, text, text, numeric, integer, integer),
  public.record_payment(bigint, numeric, text), public.create_sale(jsonb, text, numeric, text),
  public.daily_medicine_sales(date)
  from public, anon, authenticated;
grant execute on function public.update_product(uuid, text, text, numeric, integer, integer),
  public.record_payment(bigint, numeric, text), public.create_sale(jsonb, text, numeric, text),
  public.daily_medicine_sales(date) to authenticated;
    $schema_migration$;
  end if;

  if to_regprocedure('public.create_sale(jsonb,text,numeric,text,uuid,text,text)') is null then
    execute $pharmacy_workflows_migration$
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 100),
  phone text check (char_length(phone) between 1 and 40),
  unique (owner_id, id)
);

alter table public.sales add column customer_id uuid,
  add foreign key (owner_id, customer_id) references public.customers (owner_id, id);

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 100),
  phone text check (char_length(phone) between 1 and 40),
  unique (owner_id, id)
);

create table public.supplier_bills (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users on delete cascade,
  supplier_id uuid not null,
  reference text check (char_length(reference) <= 80),
  total numeric(12,2) not null check (total > 0),
  due_on date,
  created_at timestamptz not null default now(),
  foreign key (owner_id, supplier_id) references public.suppliers (owner_id, id)
);

create table public.supplier_payments (
  id bigint generated always as identity primary key,
  bill_id bigint not null references public.supplier_bills on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  method text not null check (method in ('Cash', 'M-Pesa', 'Card', 'Bank transfer')),
  created_at timestamptz not null default now()
);

create index sales_owner_customer_idx on public.sales (owner_id, customer_id) where customer_id is not null;
create index supplier_bills_owner_id_idx on public.supplier_bills (owner_id, id);
create index supplier_bills_owner_supplier_idx on public.supplier_bills (owner_id, supplier_id);
create index supplier_payments_bill_id_idx on public.supplier_payments (bill_id);

alter table public.customers enable row level security;
alter table public.suppliers enable row level security;
alter table public.supplier_bills enable row level security;
alter table public.supplier_payments enable row level security;

create policy customers_read on public.customers for select to authenticated
  using (owner_id = (select auth.uid()));
create policy customers_add on public.customers for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy suppliers_read on public.suppliers for select to authenticated
  using (owner_id = (select auth.uid()));
create policy suppliers_add on public.suppliers for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy supplier_bills_read on public.supplier_bills for select to authenticated
  using (owner_id = (select auth.uid()));
create policy supplier_payments_read on public.supplier_payments for select to authenticated
  using (exists (select 1 from public.supplier_bills where id = supplier_payments.bill_id and owner_id = (select auth.uid())));

revoke all on public.customers, public.suppliers, public.supplier_bills, public.supplier_payments from public, anon, authenticated;
grant select on public.customers, public.suppliers, public.supplier_bills, public.supplier_payments to authenticated;
grant insert (name, phone) on public.customers, public.suppliers to authenticated;

create function public.change_stock(p_product_id uuid, p_change integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_change is null or p_change = 0 or p_change not between -10000000 and 10000000 then
    raise exception 'Enter a valid number of units.';
  end if;
  update public.products set stock = stock + p_change
  where id = p_product_id and owner_id = (select auth.uid()) and stock + p_change between 0 and 10000000;
  if not found then raise exception 'Could not change stock. Check how many units are left and try again.'; end if;
end;
$$;

alter function public.create_sale(jsonb, text, numeric, text) rename to write_sale;
revoke execute on function public.write_sale(jsonb, text, numeric, text) from public, anon, authenticated;

create function public.create_sale(
  p_items jsonb, p_reference text, p_paid numeric, p_method text,
  p_customer_id uuid default null, p_customer_name text default null, p_customer_phone text default null
) returns bigint language plpgsql security definer set search_path = '' as $$
declare
  caller_id uuid := auth.uid();
  chosen_customer_id uuid := p_customer_id;
  new_sale_id bigint;
begin
  if caller_id is null then raise exception 'Sign in to record sales.'; end if;
  if chosen_customer_id is not null then
    if not exists (select 1 from public.customers where id = chosen_customer_id and owner_id = caller_id) then
      raise exception 'Customer not found.';
    end if;
  elsif nullif(trim(p_customer_name), '') is not null then
    insert into public.customers (owner_id, name, phone)
      values (caller_id, trim(p_customer_name), nullif(trim(p_customer_phone), '')) returning id into chosen_customer_id;
  end if;

  new_sale_id := public.write_sale(p_items, p_reference, p_paid, p_method);
  if chosen_customer_id is null then
    if p_paid < (select total from public.sales where id = new_sale_id) then
      raise exception 'Choose or add a customer when they still owe money.';
    end if;
  else
    update public.sales set customer_id = chosen_customer_id where id = new_sale_id;
  end if;
  return new_sale_id;
end;
$$;

create function public.link_sale_customer(p_sale_id bigint, p_customer_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  caller_id uuid := auth.uid();
begin
  if not exists (select 1 from public.customers where id = p_customer_id and owner_id = caller_id) then
    raise exception 'Customer not found.';
  end if;
  update public.sales set customer_id = p_customer_id where id = p_sale_id and owner_id = caller_id and customer_id is null;
  if not found then raise exception 'This sale is unavailable or already has a customer.'; end if;
end;
$$;

create function public.record_supplier_payment(p_bill_id bigint, p_amount numeric, p_method text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  bill_total numeric;
  amount_paid numeric;
begin
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter an amount greater than zero with at most two decimal places.';
  end if;
  if p_method is null or p_method not in ('Cash', 'M-Pesa', 'Card', 'Bank transfer') then
    raise exception 'Choose a payment method.';
  end if;
  select total into bill_total from public.supplier_bills
    where id = p_bill_id and owner_id = (select auth.uid()) for update;
  if not found then raise exception 'Supplier bill not found.'; end if;
  select coalesce(sum(amount), 0) into amount_paid from public.supplier_payments where bill_id = p_bill_id;
  if p_amount > bill_total - amount_paid then raise exception 'Payment is more than the amount you still owe.'; end if;
  insert into public.supplier_payments (bill_id, amount, method) values (p_bill_id, p_amount, p_method);
end;
$$;

create function public.create_supplier_bill(
  p_supplier_id uuid, p_reference text, p_total numeric, p_paid numeric, p_method text, p_due_on date
) returns bigint language plpgsql security definer set search_path = '' as $$
declare
  caller_id uuid := auth.uid();
  new_bill_id bigint;
begin
  if not exists (select 1 from public.suppliers where id = p_supplier_id and owner_id = caller_id) then
    raise exception 'Choose a supplier.';
  end if;
  if p_total is null or p_total not between 0.01 and 9999999999.99 or p_total <> round(p_total, 2) then
    raise exception 'Enter a valid bill total.';
  end if;
  if p_paid is null or p_paid not between 0 and p_total or p_paid <> round(p_paid, 2) then
    raise exception 'Amount paid cannot be more than the bill total.';
  end if;
  insert into public.supplier_bills (owner_id, supplier_id, reference, total, due_on)
    values (caller_id, p_supplier_id, nullif(trim(p_reference), ''), p_total, p_due_on) returning id into new_bill_id;
  if p_paid > 0 then perform public.record_supplier_payment(new_bill_id, p_paid, p_method); end if;
  return new_bill_id;
end;
$$;

revoke execute on function public.change_stock(uuid, integer),
  public.create_sale(jsonb, text, numeric, text, uuid, text, text),
  public.link_sale_customer(bigint, uuid),
  public.record_supplier_payment(bigint, numeric, text),
  public.create_supplier_bill(uuid, text, numeric, numeric, text, date) from public, anon, authenticated;
grant execute on function public.change_stock(uuid, integer),
  public.create_sale(jsonb, text, numeric, text, uuid, text, text),
  public.link_sale_customer(bigint, uuid),
  public.record_supplier_payment(bigint, numeric, text),
  public.create_supplier_bill(uuid, text, numeric, numeric, text, date) to authenticated;
    $pharmacy_workflows_migration$;
  end if;

  if to_regprocedure('public.apply_offline_edit(uuid,uuid,text,jsonb,timestamptz)') is null then
    execute $offline_sync_migration$
create table public.offline_edits (
  owner_id uuid not null references auth.users on delete cascade,
  edit_id uuid not null,
  operation text not null,
  payload jsonb not null,
  result_id text,
  primary key (owner_id, edit_id)
);

alter table public.offline_edits enable row level security;
revoke all on public.offline_edits from public, anon, authenticated;

create function public.apply_offline_edit(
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
          and operation = case when p_operation = 'record_supplier_payment' then 'create_supplier_bill' else 'create_sale' end;
      if reference_id is null then raise exception 'The earlier sale or bill has not synced.'; end if;
    end if;
    parent_id := reference_id::bigint;
  end if;

  case p_operation
    when 'add_product' then
      insert into public.products (id, owner_id, name, sku, price, stock, reorder_level)
        values (p_edit_id, caller_id, args->>'name', args->>'sku', (args->>'price')::numeric,
          (args->>'stock')::integer, (args->>'reorder_level')::integer);
    when 'update_product' then
      perform 1 from public.products where id = (args->>'p_product_id')::uuid and owner_id = caller_id
        and name is not distinct from (args #>> '{expected,name}')
        and sku is not distinct from (args #>> '{expected,sku}')
        and price is not distinct from (args #>> '{expected,price}')::numeric
        and reorder_level is not distinct from (args #>> '{expected,reorder_level}')::integer for update;
      if not found then raise exception 'Medicine details changed on the server. Compare with the latest record and enter the edit again.'; end if;
      perform public.update_product((args->>'p_product_id')::uuid, args->>'p_name', args->>'p_sku',
        (args->>'p_price')::numeric, (args->>'p_reorder_level')::integer, 0);
    when 'change_stock' then
      perform public.change_stock((args->>'p_product_id')::uuid, (args->>'p_change')::integer);
    when 'add_customer' then
      insert into public.customers (id, owner_id, name, phone) values (p_edit_id, caller_id, args->>'name', args->>'phone');
    when 'add_supplier' then
      insert into public.suppliers (id, owner_id, name, phone) values (p_edit_id, caller_id, args->>'name', args->>'phone');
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
        (args->>'p_paid')::numeric, args->>'p_method', (args->>'p_due_on')::date);
      update public.supplier_bills set created_at = occurred_at where id = parent_id;
      update public.supplier_payments set created_at = occurred_at where bill_id = parent_id;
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

revoke execute on function public.apply_offline_edit(uuid, uuid, text, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.apply_offline_edit(uuid, uuid, text, jsonb, timestamptz) to authenticated;
    $offline_sync_migration$;
  end if;

  if to_regprocedure('public.add_supplier_with_delivery(text,text,jsonb)') is null then
    execute $purchase_costs_and_account_history_migration$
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
    $purchase_costs_and_account_history_migration$;
  end if;

  if to_regprocedure('public.delete_record(text,text)') is null then
    execute $delete_records_migration$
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
    $delete_records_migration$;
  end if;
end;
$near_me_setup$;

notify pgrst, 'reload schema';

commit;
