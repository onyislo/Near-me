begin;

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
notify pgrst, 'reload schema';

commit;
