begin;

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

notify pgrst, 'reload schema';

commit;
