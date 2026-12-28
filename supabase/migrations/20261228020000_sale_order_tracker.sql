-- Private per-Sale order tracking (Production by Customer + Shipping Status + Payment Status).
-- Strict owner-only isolation: ONLY the active user whose auth.uid() = owner_id can read or
-- modify their own rows. Even admins have zero access to another Sale's private orders.

create table public.sale_orders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  customer_name text not null check (char_length(btrim(customer_name)) between 1 and 120),
  po_number text not null check (char_length(btrim(po_number)) between 1 and 120),
  product text not null default '' check (char_length(product) <= 200),
  qty integer check (qty is null or qty >= 0),
  weaving_start text not null default '' check (char_length(weaving_start) <= 100),
  printing_start text not null default '' check (char_length(printing_start) <= 100),
  heat_seal_start text not null default '' check (char_length(heat_seal_start) <= 100),
  sewing_start text not null default '' check (char_length(sewing_start) <= 100),
  subcontract_return text not null default '' check (char_length(subcontract_return) <= 100),
  label_order text not null default '' check (char_length(label_order) <= 120),
  other_item_order text not null default '' check (char_length(other_item_order) <= 120),
  carton_order text not null default '' check (char_length(carton_order) <= 120),
  packing_status text not null default '' check (char_length(packing_status) <= 120),
  ship_booking text not null default '' check (char_length(ship_booking) <= 120),
  crd_date date,
  request_fty_etd date,
  inspection_date text not null default '' check (char_length(inspection_date) <= 80),
  factory_etd date,
  production_status text not null default '' check (char_length(production_status) <= 80),
  note text not null default '' check (char_length(note) <= 2000),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index sale_orders_owner_idx on public.sale_orders (owner_id, sort_order, created_at desc);

create table public.sale_shipments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  customer_name text not null check (char_length(btrim(customer_name)) between 1 and 120),
  po_so text not null default '' check (char_length(po_so) <= 150),
  booking_no text not null default '' check (char_length(booking_no) <= 120),
  forwarder text not null default '' check (char_length(forwarder) <= 120),
  pod text not null default '' check (char_length(pod) <= 120),
  ctn_type text not null default 'FCL' check (char_length(ctn_type) <= 40),
  etd date,
  eta date,
  cy_cutoff text not null default '' check (char_length(cy_cutoff) <= 80),
  si_cutoff text not null default '' check (char_length(si_cutoff) <= 80),
  vgm_cutoff text not null default '' check (char_length(vgm_cutoff) <= 80),
  crd_date text not null default '' check (char_length(crd_date) <= 80),
  loading_date text not null default '' check (char_length(loading_date) <= 80),
  status text not null default '' check (char_length(status) <= 80),
  note text not null default '' check (char_length(note) <= 2000),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index sale_shipments_owner_idx on public.sale_shipments (owner_id, sort_order, created_at desc);

create table public.sale_payments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  customer_name text not null check (char_length(btrim(customer_name)) between 1 and 120),
  po_invoice text not null default '' check (char_length(po_invoice) <= 150),
  currency text not null default 'USD' check (currency in ('USD', 'VND', 'EUR', 'CNY')),
  total_amount numeric not null default 0 check (total_amount >= 0),
  deposit_amount numeric not null default 0 check (deposit_amount >= 0),
  deposit_date date,
  payment_term text not null default '' check (char_length(payment_term) <= 120),
  due_date date,
  paid_date date,
  status text not null default 'unpaid' check (status in ('unpaid', 'deposit_paid', 'paid')),
  note text not null default '' check (char_length(note) <= 2000),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index sale_payments_owner_idx on public.sale_payments (owner_id, sort_order, created_at desc);

-- Keep owner_id immutable and bump updated_at on every update
create or replace function private.guard_sale_tracker_row() returns trigger
language plpgsql set search_path to ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.id := old.id;
    new.owner_id := old.owner_id;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.guard_sale_tracker_row() from public, anon, authenticated;

create trigger guard_sale_orders before update on public.sale_orders
  for each row execute function private.guard_sale_tracker_row();
create trigger guard_sale_shipments before update on public.sale_shipments
  for each row execute function private.guard_sale_tracker_row();
create trigger guard_sale_payments before update on public.sale_payments
  for each row execute function private.guard_sale_tracker_row();

-- Strict owner-only RLS on all 3 tables
alter table public.sale_orders enable row level security;
revoke all on public.sale_orders from anon, authenticated;
grant select, insert, update, delete on public.sale_orders to authenticated;

create policy "Sales view only their own orders" on public.sale_orders
  for select to authenticated
  using ((select private.is_active_user()) and owner_id = (select auth.uid()));
create policy "Sales insert only their own orders" on public.sale_orders
  for insert to authenticated
  with check ((select private.is_active_user()) and owner_id = (select auth.uid()));
create policy "Sales update only their own orders" on public.sale_orders
  for update to authenticated
  using ((select private.is_active_user()) and owner_id = (select auth.uid()))
  with check ((select private.is_active_user()) and owner_id = (select auth.uid()));
create policy "Sales delete only their own orders" on public.sale_orders
  for delete to authenticated
  using ((select private.is_active_user()) and owner_id = (select auth.uid()));

alter table public.sale_shipments enable row level security;
revoke all on public.sale_shipments from anon, authenticated;
grant select, insert, update, delete on public.sale_shipments to authenticated;

create policy "Sales view only their own shipments" on public.sale_shipments
  for select to authenticated
  using ((select private.is_active_user()) and owner_id = (select auth.uid()));
create policy "Sales insert only their own shipments" on public.sale_shipments
  for insert to authenticated
  with check ((select private.is_active_user()) and owner_id = (select auth.uid()));
create policy "Sales update only their own shipments" on public.sale_shipments
  for update to authenticated
  using ((select private.is_active_user()) and owner_id = (select auth.uid()))
  with check ((select private.is_active_user()) and owner_id = (select auth.uid()));
create policy "Sales delete only their own shipments" on public.sale_shipments
  for delete to authenticated
  using ((select private.is_active_user()) and owner_id = (select auth.uid()));

alter table public.sale_payments enable row level security;
revoke all on public.sale_payments from anon, authenticated;
grant select, insert, update, delete on public.sale_payments to authenticated;

create policy "Sales view only their own payments" on public.sale_payments
  for select to authenticated
  using ((select private.is_active_user()) and owner_id = (select auth.uid()));
create policy "Sales insert only their own payments" on public.sale_payments
  for insert to authenticated
  with check ((select private.is_active_user()) and owner_id = (select auth.uid()));
create policy "Sales update only their own payments" on public.sale_payments
  for update to authenticated
  using ((select private.is_active_user()) and owner_id = (select auth.uid()))
  with check ((select private.is_active_user()) and owner_id = (select auth.uid()));
create policy "Sales delete only their own payments" on public.sale_payments
  for delete to authenticated
  using ((select private.is_active_user()) and owner_id = (select auth.uid()));
