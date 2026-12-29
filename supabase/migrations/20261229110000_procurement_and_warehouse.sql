-- ============================================================================
-- Procurement & Warehouse (Thu mua & Kho) + Role-based Price Isolation
-- Roles: admin (full access), staff (Sale), procurement (Thu mua), warehouse (Kho)
-- ============================================================================

-- 1. Expand user roles on public.profiles
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('admin', 'staff', 'procurement', 'warehouse'));

create or replace function private.handle_new_user() returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_role text;
  v_username text;
begin
  v_role := coalesce(new.raw_app_meta_data ->> 'role', 'staff');
  if v_role not in ('admin', 'staff', 'procurement', 'warehouse') then
    v_role := 'staff';
  end if;

  v_username := nullif(trim(coalesce(new.raw_app_meta_data ->> 'username', '')), '');
  if v_username is null and new.email is not null then
    v_username := upper(split_part(new.email, '@', 1));
  end if;

  insert into public.profiles (id, email, username, full_name, department, role, is_active)
  values (
    new.id,
    coalesce(new.email, ''),
    v_username,
    coalesce(new.raw_app_meta_data ->> 'full_name', v_username, ''),
    coalesce(new.raw_app_meta_data ->> 'department', ''),
    v_role,
    true
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

-- 2. Role helper functions (active accounts only)
create or replace function private.user_role() returns text
language sql stable security definer set search_path to ''
as $$
  select p.role
  from public.profiles p
  where p.id = (select auth.uid()) and p.is_active = true;
$$;
revoke all on function private.user_role() from public, anon;
grant execute on function private.user_role() to authenticated;

create or replace function private.can_access_prices() returns boolean
language sql stable security definer set search_path to ''
as $$
  select coalesce((select private.user_role()) in ('admin', 'staff'), false);
$$;
revoke all on function private.can_access_prices() from public, anon;
grant execute on function private.can_access_prices() to authenticated;

create or replace function private.is_procurement_or_admin() returns boolean
language sql stable security definer set search_path to ''
as $$
  select coalesce((select private.user_role()) in ('admin', 'procurement'), false);
$$;
revoke all on function private.is_procurement_or_admin() from public, anon;
grant execute on function private.is_procurement_or_admin() to authenticated;

create or replace function private.is_warehouse_or_admin() returns boolean
language sql stable security definer set search_path to ''
as $$
  select coalesce((select private.user_role()) in ('admin', 'warehouse'), false);
$$;
revoke all on function private.is_warehouse_or_admin() from public, anon;
grant execute on function private.is_warehouse_or_admin() to authenticated;

create or replace function private.can_view_all_purchases() returns boolean
language sql stable security definer set search_path to ''
as $$
  select coalesce((select private.user_role()) in ('admin', 'procurement', 'warehouse'), false);
$$;
revoke all on function private.can_view_all_purchases() from public, anon;
grant execute on function private.can_view_all_purchases() to authenticated;

-- 3. Lock down Sale price tables, documents, settings, storage & sale tracker
--    so procurement and warehouse accounts cannot read them at the database level
drop policy if exists "Active users can view categories" on public.price_categories;
create policy "Sale and admin can view categories" on public.price_categories
  for select to authenticated using ((select private.can_access_prices()));

drop policy if exists "Active users can view versions" on public.price_versions;
create policy "Sale and admin can view versions" on public.price_versions
  for select to authenticated using ((select private.can_access_prices()));

drop policy if exists "Active users can view price items" on public.price_items;
create policy "Sale and admin can view price items" on public.price_items
  for select to authenticated using ((select private.can_access_prices()));

drop policy if exists "Active users can view price notes" on public.price_notes;
create policy "Sale and admin can view price notes" on public.price_notes
  for select to authenticated using ((select private.can_access_prices()));

drop policy if exists "Active users can view documents" on public.documents;
create policy "Sale and admin can view documents" on public.documents
  for select to authenticated using ((select private.can_access_prices()));

drop policy if exists "Active users can view settings" on public.app_settings;
create policy "Sale and admin can view settings" on public.app_settings
  for select to authenticated using ((select private.can_access_prices()));

drop policy if exists "Active users can read price storage" on storage.objects;
create policy "Sale and admin can read price storage" on storage.objects
  for select to authenticated
  using (
    bucket_id in ('price-source-files', 'price-documents')
    and (select private.can_access_prices())
  );

-- Also restrict Sale tracker tables to Sale and Admin only
drop policy if exists "Sales view only their own orders" on public.sale_orders;
drop policy if exists "Sales insert only their own orders" on public.sale_orders;
drop policy if exists "Sales update only their own orders" on public.sale_orders;
drop policy if exists "Sales delete only their own orders" on public.sale_orders;
create policy "Sales view only their own orders" on public.sale_orders
  for select to authenticated
  using ((select private.can_access_prices()) and owner_id = (select auth.uid()));
create policy "Sales insert only their own orders" on public.sale_orders
  for insert to authenticated
  with check ((select private.can_access_prices()) and owner_id = (select auth.uid()));
create policy "Sales update only their own orders" on public.sale_orders
  for update to authenticated
  using ((select private.can_access_prices()) and owner_id = (select auth.uid()))
  with check ((select private.can_access_prices()) and owner_id = (select auth.uid()));
create policy "Sales delete only their own orders" on public.sale_orders
  for delete to authenticated
  using ((select private.can_access_prices()) and owner_id = (select auth.uid()));

drop policy if exists "Sales view only their own shipments" on public.sale_shipments;
drop policy if exists "Sales insert only their own shipments" on public.sale_shipments;
drop policy if exists "Sales update only their own shipments" on public.sale_shipments;
drop policy if exists "Sales delete only their own shipments" on public.sale_shipments;
create policy "Sales view only their own shipments" on public.sale_shipments
  for select to authenticated
  using ((select private.can_access_prices()) and owner_id = (select auth.uid()));
create policy "Sales insert only their own shipments" on public.sale_shipments
  for insert to authenticated
  with check ((select private.can_access_prices()) and owner_id = (select auth.uid()));
create policy "Sales update only their own shipments" on public.sale_shipments
  for update to authenticated
  using ((select private.can_access_prices()) and owner_id = (select auth.uid()))
  with check ((select private.can_access_prices()) and owner_id = (select auth.uid()));
create policy "Sales delete only their own shipments" on public.sale_shipments
  for delete to authenticated
  using ((select private.can_access_prices()) and owner_id = (select auth.uid()));

drop policy if exists "Sales view only their own payments" on public.sale_payments;
drop policy if exists "Sales insert only their own payments" on public.sale_payments;
drop policy if exists "Sales update only their own payments" on public.sale_payments;
drop policy if exists "Sales delete only their own payments" on public.sale_payments;
create policy "Sales view only their own payments" on public.sale_payments
  for select to authenticated
  using ((select private.can_access_prices()) and owner_id = (select auth.uid()));
create policy "Sales insert only their own payments" on public.sale_payments
  for insert to authenticated
  with check ((select private.can_access_prices()) and owner_id = (select auth.uid()));
create policy "Sales update only their own payments" on public.sale_payments
  for update to authenticated
  using ((select private.can_access_prices()) and owner_id = (select auth.uid()))
  with check ((select private.can_access_prices()) and owner_id = (select auth.uid()));
create policy "Sales delete only their own payments" on public.sale_payments
  for delete to authenticated
  using ((select private.can_access_prices()) and owner_id = (select auth.uid()));

-- 4. Safe directory RPC for Procurement/Warehouse/Admin to select assigned Sale
create or replace function public.list_purchase_sales()
returns table (
  id uuid,
  full_name text,
  username text,
  department text
)
language sql stable security definer set search_path to ''
as $$
  select p.id, p.full_name, p.username, p.department
  from public.profiles p
  where (select private.can_view_all_purchases())
    and p.is_active = true
    and p.role in ('staff', 'admin')
  order by coalesce(nullif(p.full_name, ''), p.username, p.email) asc;
$$;
revoke all on function public.list_purchase_sales() from public, anon;
grant execute on function public.list_purchase_sales() to authenticated;

-- 5. Core tables for Procurement & Warehouse
--    Non-sensitive order header (shared across Procurement, Warehouse, Admin, and assigned Sale)
create table public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  order_no bigint generated always as identity unique,
  title text not null default '' check (char_length(title) <= 200),
  sale_user_id uuid references public.profiles (id) on delete set null,
  sale_name text not null default '' check (char_length(sale_name) <= 150),
  sale_department text not null default '' check (char_length(sale_department) <= 100),
  customer_name text not null default '' check (char_length(customer_name) <= 200),
  po_number text not null default '' check (char_length(po_number) <= 200),
  needed_by date,
  expected_delivery_date date,
  status text not null default 'processing'
    check (status in ('processing', 'ordered', 'partial', 'completed', 'closed_short', 'cancelled')),
  status_at timestamptz not null default now(),
  note text not null default '' check (char_length(note) <= 2000),
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index purchase_orders_sale_user_idx on public.purchase_orders (sale_user_id);
create index purchase_orders_status_delivery_idx on public.purchase_orders (status, expected_delivery_date);
create index purchase_orders_created_by_idx on public.purchase_orders (created_by);

-- Helper: can the signed-in user view a given purchase order?
create or replace function private.can_view_purchase_order(p_order_id uuid) returns boolean
language sql stable security definer set search_path to ''
as $$
  select exists (
    select 1
    from public.purchase_orders o
    where o.id = p_order_id
      and (
        (select private.can_view_all_purchases())
        or (
          (select private.user_role()) = 'staff'
          and o.sale_user_id = (select auth.uid())
        )
      )
  );
$$;
revoke all on function private.can_view_purchase_order(uuid) from public, anon;
grant execute on function private.can_view_purchase_order(uuid) to authenticated;

-- Line items inside a purchase order (supports single-item and bundled multi-item orders)
create table public.purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.purchase_orders (id) on delete cascade,
  sort_order integer not null default 0,
  item_name text not null check (char_length(btrim(item_name)) between 1 and 300),
  spec text not null default '' check (char_length(spec) <= 500),
  unit text not null default '' check (char_length(unit) <= 50),
  qty_ordered numeric not null check (qty_ordered > 0),
  note text not null default '' check (char_length(note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index purchase_order_items_order_idx on public.purchase_order_items (order_id, sort_order);

-- Maket / signed PO Excel / reference files attached to an order
create table public.purchase_order_attachments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.purchase_orders (id) on delete cascade,
  file_path text not null check (file_path like order_id::text || '/%'),
  file_name text not null check (char_length(btrim(file_name)) between 1 and 255),
  mime_type text not null default '' check (char_length(mime_type) <= 150),
  file_size bigint not null default 0 check (file_size >= 0),
  uploaded_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now()
);
create index purchase_order_attachments_order_idx on public.purchase_order_attachments (order_id);
create index purchase_order_attachments_uploaded_by_idx on public.purchase_order_attachments (uploaded_by);

-- CONFIDENTIAL TABLES: Supplier & purchase/processing prices (Procurement & Admin ONLY)
create table public.purchase_order_costs (
  order_id uuid primary key references public.purchase_orders (id) on delete cascade,
  supplier_name text not null default '' check (char_length(supplier_name) <= 200),
  supplier_po text not null default '' check (char_length(supplier_po) <= 100),
  currency text not null default 'VND' check (currency in ('VND', 'USD', 'CNY', 'EUR')),
  internal_note text not null default '' check (char_length(internal_note) <= 2000),
  quote_file_path text check (quote_file_path is null or quote_file_path like order_id::text || '/%'),
  quote_file_name text not null default '' check (char_length(quote_file_name) <= 255),
  updated_by uuid default auth.uid() references public.profiles (id),
  updated_at timestamptz not null default now()
);
create index purchase_order_costs_updated_by_idx on public.purchase_order_costs (updated_by);

create table public.purchase_item_costs (
  item_id uuid primary key references public.purchase_order_items (id) on delete cascade,
  order_id uuid not null references public.purchase_orders (id) on delete cascade,
  unit_price numeric check (unit_price is null or unit_price >= 0),
  currency text not null default 'VND' check (currency in ('VND', 'USD', 'CNY', 'EUR')),
  supplier_name text not null default '' check (char_length(supplier_name) <= 200),
  price_note text not null default '' check (char_length(price_note) <= 500),
  updated_at timestamptz not null default now()
);
create index purchase_item_costs_order_idx on public.purchase_item_costs (order_id);

-- Warehouse receiving batches (partial deliveries, defects, delivery slip photos)
create table public.purchase_receipts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.purchase_orders (id) on delete cascade,
  item_id uuid not null references public.purchase_order_items (id) on delete cascade,
  received_date date not null default current_date,
  qty_good numeric not null default 0 check (qty_good >= 0),
  qty_defect numeric not null default 0 check (qty_defect >= 0),
  note text not null default '' check (char_length(note) <= 1000),
  photo_path text check (photo_path is null or photo_path like order_id::text || '/receipts/%'),
  photo_name text not null default '' check (char_length(photo_name) <= 255),
  received_by uuid not null default auth.uid() references public.profiles (id),
  received_by_name text not null default '' check (char_length(received_by_name) <= 150),
  created_at timestamptz not null default now(),
  constraint purchase_receipts_qty_positive check (qty_good > 0 or qty_defect > 0)
);
create index purchase_receipts_order_date_idx on public.purchase_receipts (order_id, received_date desc);
create index purchase_receipts_item_idx on public.purchase_receipts (item_id);
create index purchase_receipts_received_by_idx on public.purchase_receipts (received_by);

-- 6. Integrity triggers & automatic order receiving status calculation
create or replace function private.guard_purchase_order() returns trigger
language plpgsql security definer set search_path to ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.id := old.id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    if new.status is distinct from old.status then
      new.status_at := now();
    else
      new.status_at := old.status_at;
    end if;
  else
    new.status_at := now();
  end if;

  if new.sale_user_id is not null then
    select coalesce(nullif(p.full_name, ''), p.username, p.email), coalesce(p.department, '')
    into new.sale_name, new.sale_department
    from public.profiles p
    where p.id = new.sale_user_id;
  end if;

  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.guard_purchase_order() from public, anon, authenticated;

create trigger guard_purchase_order
  before insert or update on public.purchase_orders
  for each row execute function private.guard_purchase_order();

create or replace function private.guard_purchase_item_cost() returns trigger
language plpgsql set search_path to ''
as $$
declare
  v_item_order_id uuid;
begin
  select order_id into v_item_order_id
  from public.purchase_order_items
  where id = new.item_id;

  if v_item_order_id is null or v_item_order_id <> new.order_id then
    raise exception 'Dòng giá không khớp với đơn thu mua';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.guard_purchase_item_cost() from public, anon, authenticated;

create trigger guard_purchase_item_cost
  before insert or update on public.purchase_item_costs
  for each row execute function private.guard_purchase_item_cost();

create or replace function private.guard_purchase_order_cost() returns trigger
language plpgsql set search_path to ''
as $$
begin
  new.updated_by := coalesce((select auth.uid()), new.updated_by);
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.guard_purchase_order_cost() from public, anon, authenticated;

create trigger guard_purchase_order_cost
  before insert or update on public.purchase_order_costs
  for each row execute function private.guard_purchase_order_cost();

create or replace function private.guard_purchase_receipt() returns trigger
language plpgsql security definer set search_path to ''
as $$
declare
  v_item_order_id uuid;
  v_order_status text;
begin
  if tg_op = 'UPDATE' then
    new.id := old.id;
    new.order_id := old.order_id;
    new.item_id := old.item_id;
    new.received_by := old.received_by;
    new.received_by_name := old.received_by_name;
    new.created_at := old.created_at;
  end if;

  select i.order_id, o.status
  into v_item_order_id, v_order_status
  from public.purchase_order_items i
  join public.purchase_orders o on o.id = i.order_id
  where i.id = new.item_id;

  if v_item_order_id is null or v_item_order_id <> new.order_id then
    raise exception 'Món hàng nhập kho không thuộc đơn thu mua này';
  end if;

  if v_order_status not in ('ordered', 'partial', 'completed') then
    raise exception 'Chỉ được ghi nhận hàng về khi đơn đang ở trạng thái Đã đặt hàng hoặc Về một phần';
  end if;

  if tg_op = 'INSERT' then
    select coalesce(nullif(p.full_name, ''), p.username, p.email)
    into new.received_by_name
    from public.profiles p
    where p.id = new.received_by;
  end if;

  return new;
end;
$$;
revoke all on function private.guard_purchase_receipt() from public, anon, authenticated;

create trigger guard_purchase_receipt
  before insert or update on public.purchase_receipts
  for each row execute function private.guard_purchase_receipt();

create or replace function private.sync_purchase_order_status(p_order_id uuid) returns void
language plpgsql security definer set search_path to ''
as $$
declare
  v_current_status text;
  v_item_count integer;
  v_receipt_count integer;
  v_all_fulfilled boolean;
  v_next_status text;
begin
  select status into v_current_status
  from public.purchase_orders
  where id = p_order_id;

  if v_current_status is null or v_current_status not in ('ordered', 'partial', 'completed') then
    return;
  end if;

  select count(*) into v_item_count
  from public.purchase_order_items
  where order_id = p_order_id;

  select count(*) into v_receipt_count
  from public.purchase_receipts
  where order_id = p_order_id;

  if v_item_count = 0 or v_receipt_count = 0 then
    v_next_status := 'ordered';
  else
    select bool_and(coalesce(r.total_good, 0) >= i.qty_ordered)
    into v_all_fulfilled
    from public.purchase_order_items i
    left join (
      select item_id, sum(qty_good) as total_good
      from public.purchase_receipts
      where order_id = p_order_id
      group by item_id
    ) r on r.item_id = i.id
    where i.order_id = p_order_id;

    if coalesce(v_all_fulfilled, false) then
      v_next_status := 'completed';
    else
      v_next_status := 'partial';
    end if;
  end if;

  if v_next_status is distinct from v_current_status then
    update public.purchase_orders
    set status = v_next_status,
        status_at = now(),
        updated_at = now()
    where id = p_order_id;
  end if;
end;
$$;
revoke all on function private.sync_purchase_order_status(uuid) from public, anon, authenticated;

create or replace function private.after_purchase_receipt_change() returns trigger
language plpgsql security definer set search_path to ''
as $$
begin
  perform private.sync_purchase_order_status(coalesce(new.order_id, old.order_id));
  return null;
end;
$$;
revoke all on function private.after_purchase_receipt_change() from public, anon, authenticated;

create trigger sync_order_status_after_receipt
  after insert or update or delete on public.purchase_receipts
  for each row execute function private.after_purchase_receipt_change();

create or replace function private.after_purchase_item_change() returns trigger
language plpgsql security definer set search_path to ''
as $$
begin
  perform private.sync_purchase_order_status(coalesce(new.order_id, old.order_id));
  return null;
end;
$$;
revoke all on function private.after_purchase_item_change() from public, anon, authenticated;

create trigger sync_order_status_after_item
  after insert or update of qty_ordered or delete on public.purchase_order_items
  for each row execute function private.after_purchase_item_change();

-- 7. Enable RLS and explicit grants on all new tables
alter table public.purchase_orders enable row level security;
revoke all on public.purchase_orders from anon, authenticated;
grant select, insert, update, delete on public.purchase_orders to authenticated;

create policy "Purchase roles view all orders, Sale views assigned orders" on public.purchase_orders
  for select to authenticated
  using (
    (select private.can_view_all_purchases())
    or ((select private.user_role()) = 'staff' and sale_user_id = (select auth.uid()))
  );
create policy "Procurement and Admin can create orders" on public.purchase_orders
  for insert to authenticated
  with check (
    (select private.is_procurement_or_admin())
    and created_by = (select auth.uid())
  );
create policy "Procurement and Admin can update orders" on public.purchase_orders
  for update to authenticated
  using ((select private.is_procurement_or_admin()))
  with check ((select private.is_procurement_or_admin()));
create policy "Procurement and Admin can delete cancelled or processing orders" on public.purchase_orders
  for delete to authenticated
  using (
    (select private.is_procurement_or_admin())
    and status in ('processing', 'cancelled')
  );

alter table public.purchase_order_items enable row level security;
revoke all on public.purchase_order_items from anon, authenticated;
grant select, insert, update, delete on public.purchase_order_items to authenticated;

create policy "Order viewers can view order items" on public.purchase_order_items
  for select to authenticated
  using ((select private.can_view_purchase_order(order_id)));
create policy "Procurement and Admin can insert order items" on public.purchase_order_items
  for insert to authenticated
  with check ((select private.is_procurement_or_admin()));
create policy "Procurement and Admin can update order items" on public.purchase_order_items
  for update to authenticated
  using ((select private.is_procurement_or_admin()))
  with check ((select private.is_procurement_or_admin()));
create policy "Procurement and Admin can delete order items" on public.purchase_order_items
  for delete to authenticated
  using ((select private.is_procurement_or_admin()));

alter table public.purchase_order_attachments enable row level security;
revoke all on public.purchase_order_attachments from anon, authenticated;
grant select, insert, delete on public.purchase_order_attachments to authenticated;

create policy "Order viewers can view order attachments" on public.purchase_order_attachments
  for select to authenticated
  using ((select private.can_view_purchase_order(order_id)));
create policy "Procurement and Admin can add order attachments" on public.purchase_order_attachments
  for insert to authenticated
  with check (
    (select private.is_procurement_or_admin())
    and uploaded_by = (select auth.uid())
  );
create policy "Procurement and Admin can delete order attachments" on public.purchase_order_attachments
  for delete to authenticated
  using ((select private.is_procurement_or_admin()));

-- STRICT CONFIDENTIAL RLS: purchase_order_costs & purchase_item_costs
alter table public.purchase_order_costs enable row level security;
revoke all on public.purchase_order_costs from anon, authenticated;
grant select, insert, update, delete on public.purchase_order_costs to authenticated;

create policy "Only Procurement and Admin can view order costs" on public.purchase_order_costs
  for select to authenticated
  using ((select private.is_procurement_or_admin()));
create policy "Only Procurement and Admin can insert order costs" on public.purchase_order_costs
  for insert to authenticated
  with check ((select private.is_procurement_or_admin()));
create policy "Only Procurement and Admin can update order costs" on public.purchase_order_costs
  for update to authenticated
  using ((select private.is_procurement_or_admin()))
  with check ((select private.is_procurement_or_admin()));
create policy "Only Procurement and Admin can delete order costs" on public.purchase_order_costs
  for delete to authenticated
  using ((select private.is_procurement_or_admin()));

alter table public.purchase_item_costs enable row level security;
revoke all on public.purchase_item_costs from anon, authenticated;
grant select, insert, update, delete on public.purchase_item_costs to authenticated;

create policy "Only Procurement and Admin can view item costs" on public.purchase_item_costs
  for select to authenticated
  using ((select private.is_procurement_or_admin()));
create policy "Only Procurement and Admin can insert item costs" on public.purchase_item_costs
  for insert to authenticated
  with check ((select private.is_procurement_or_admin()));
create policy "Only Procurement and Admin can update item costs" on public.purchase_item_costs
  for update to authenticated
  using ((select private.is_procurement_or_admin()))
  with check ((select private.is_procurement_or_admin()));
create policy "Only Procurement and Admin can delete item costs" on public.purchase_item_costs
  for delete to authenticated
  using ((select private.is_procurement_or_admin()));

-- Warehouse receipts RLS
alter table public.purchase_receipts enable row level security;
revoke all on public.purchase_receipts from anon, authenticated;
grant select, insert, update, delete on public.purchase_receipts to authenticated;

create policy "Order viewers can view receipts" on public.purchase_receipts
  for select to authenticated
  using ((select private.can_view_purchase_order(order_id)));
create policy "Warehouse and Admin can record receipts" on public.purchase_receipts
  for insert to authenticated
  with check (
    (select private.is_warehouse_or_admin())
    and received_by = (select auth.uid())
  );
create policy "Admin or recent warehouse recorder can update receipts" on public.purchase_receipts
  for update to authenticated
  using (
    (select private.is_admin())
    or (
      (select private.user_role()) = 'warehouse'
      and received_by = (select auth.uid())
      and created_at > now() - interval '24 hours'
    )
  )
  with check (
    (select private.is_admin())
    or (
      (select private.user_role()) = 'warehouse'
      and received_by = (select auth.uid())
    )
  );
create policy "Admin or recent warehouse recorder can delete receipts" on public.purchase_receipts
  for delete to authenticated
  using (
    (select private.is_admin())
    or (
      (select private.user_role()) = 'warehouse'
      and received_by = (select auth.uid())
      and created_at > now() - interval '24 hours'
    )
  );

-- 8. Private Storage Buckets & Storage RLS Policies
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  (
    'purchase-attachments',
    'purchase-attachments',
    false,
    26214400,
    array[
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel'
    ]
  ),
  (
    'purchase-quotes',
    'purchase-quotes',
    false,
    26214400,
    array[
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel'
    ]
  )
on conflict (id) do nothing;

-- purchase-attachments: Makets, signed Excel POs, and Warehouse delivery photos
create policy "Authorized purchase roles read attachments" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'purchase-attachments'
    and (
      (select private.can_view_all_purchases())
      or (
        (select private.user_role()) = 'staff'
        and exists (
          select 1 from public.purchase_orders o
          where o.id::text = split_part(objects.name, '/', 1)
            and o.sale_user_id = (select auth.uid())
        )
      )
    )
  );

create policy "Procurement uploads attachments, Warehouse uploads receipt photos" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'purchase-attachments'
    and (
      (select private.is_procurement_or_admin())
      or (
        (select private.user_role()) = 'warehouse'
        and objects.name like '%/receipts/%'
      )
    )
  );

create policy "Procurement updates attachments, Warehouse updates own receipt photos" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'purchase-attachments'
    and (
      (select private.is_procurement_or_admin())
      or (
        (select private.user_role()) = 'warehouse'
        and objects.name like '%/receipts/%'
        and owner_id = (select auth.uid())::text
      )
    )
  )
  with check (
    bucket_id = 'purchase-attachments'
    and (
      (select private.is_procurement_or_admin())
      or (
        (select private.user_role()) = 'warehouse'
        and objects.name like '%/receipts/%'
      )
    )
  );

create policy "Procurement deletes attachments, Warehouse deletes own receipt photos" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'purchase-attachments'
    and (
      (select private.is_procurement_or_admin())
      or (
        (select private.user_role()) = 'warehouse'
        and objects.name like '%/receipts/%'
        and owner_id = (select auth.uid())::text
      )
    )
  );

-- purchase-quotes: Strictly confidential supplier quotes (Procurement & Admin ONLY)
create policy "Only Procurement and Admin can read purchase quotes" on storage.objects
  for select to authenticated
  using (bucket_id = 'purchase-quotes' and (select private.is_procurement_or_admin()));

create policy "Only Procurement and Admin can upload purchase quotes" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'purchase-quotes' and (select private.is_procurement_or_admin()));

create policy "Only Procurement and Admin can update purchase quotes" on storage.objects
  for update to authenticated
  using (bucket_id = 'purchase-quotes' and (select private.is_procurement_or_admin()))
  with check (bucket_id = 'purchase-quotes' and (select private.is_procurement_or_admin()));

create policy "Only Procurement and Admin can delete purchase quotes" on storage.objects
  for delete to authenticated
  using (bucket_id = 'purchase-quotes' and (select private.is_procurement_or_admin()));
