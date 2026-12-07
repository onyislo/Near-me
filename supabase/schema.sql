begin;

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

commit;
