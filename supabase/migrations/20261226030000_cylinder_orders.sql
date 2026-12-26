-- Print cylinder orders (đặt trục in). Only two people can see them: the owner, who sends the
-- orders, and the buyer, who buys the cylinders. Being an admin gives no access here.
create table public.cylinder_access (
  role text primary key check (role in ('owner', 'buyer')),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  updated_at timestamptz not null default now()
);

-- 'owner', 'buyer', or null for everyone else and for locked accounts
create function private.cylinder_role() returns text
language sql stable security definer set search_path to ''
as $$
  select a.role
  from public.cylinder_access a
  join public.profiles p on p.id = a.user_id
  where a.user_id = (select auth.uid()) and p.is_active;
$$;
revoke all on function private.cylinder_role() from public, anon;
grant execute on function private.cylinder_role() to authenticated;

alter table public.cylinder_access enable row level security;
revoke all on public.cylinder_access from anon, authenticated;
grant select, insert, update, delete on public.cylinder_access to authenticated;
grant select on public.cylinder_access to service_role;

create policy "Members see their own access, owner sees all" on public.cylinder_access
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.cylinder_role()) = 'owner');
create policy "Owner can appoint the buyer" on public.cylinder_access
  for insert to authenticated
  with check (role = 'buyer' and (select private.cylinder_role()) = 'owner');
create policy "Owner can change the buyer" on public.cylinder_access
  for update to authenticated
  using (role = 'buyer' and (select private.cylinder_role()) = 'owner')
  with check (role = 'buyer' and (select private.cylinder_role()) = 'owner');
create policy "Owner can remove the buyer" on public.cylinder_access
  for delete to authenticated
  using (role = 'buyer' and (select private.cylinder_role()) = 'owner');

create table public.cylinder_orders (
  id uuid primary key,
  order_no bigint generated always as identity unique,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  width_cm numeric not null check (width_cm > 0),
  height_cm numeric not null check (height_cm > 0),
  gusset_cm numeric check (gusset_cm > 0),
  structure text not null default '' check (char_length(structure) <= 300),
  mouth_fold_cm numeric check (mouth_fold_cm > 0),
  handle_gap_cm numeric check (handle_gap_cm > 0),
  film text not null default '' check (char_length(film) <= 100),
  has_sample boolean not null default false,
  colors text[] not null check (cardinality(colors) between 1 and 20),
  invoice_company text not null default '' check (char_length(invoice_company) <= 200),
  needed_by date,
  note text not null default '' check (char_length(note) <= 2000),
  file_path text not null,
  file_name text not null,
  file_size bigint not null,
  status text not null default 'new'
    check (status in ('new', 'received', 'ordered', 'arrived', 'cancelled')),
  status_at timestamptz not null default now(),
  -- Goes up on every content change, so nobody confirms a version they have not seen
  revision integer not null default 1,
  revised_at timestamptz,
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now()
);
create index cylinder_orders_created_by_idx on public.cylinder_orders (created_by);

alter table public.cylinder_orders enable row level security;
revoke all on public.cylinder_orders from anon, authenticated;
grant select, insert, update, delete on public.cylinder_orders to authenticated;

create policy "Owner and buyer can view orders" on public.cylinder_orders
  for select to authenticated using ((select private.cylinder_role()) is not null);
create policy "Owner can create orders" on public.cylinder_orders
  for insert to authenticated
  with check (
    (select private.cylinder_role()) = 'owner'
    and created_by = (select auth.uid()) and status = 'new' and revision = 1
  );
-- What each of them may change is enforced by the trigger below
create policy "Owner and buyer can update orders" on public.cylinder_orders
  for update to authenticated
  using ((select private.cylinder_role()) is not null)
  with check ((select private.cylinder_role()) is not null);
create policy "Owner can delete cancelled orders" on public.cylinder_orders
  for delete to authenticated
  using ((select private.cylinder_role()) = 'owner' and status = 'cancelled');

create function private.guard_cylinder_order() returns trigger
language plpgsql set search_path to ''
as $$
declare
  c_system constant text[] := array['status', 'status_at', 'revision', 'revised_at'];
  v_role text;
begin
  -- No signed-in user means the Supabase dashboard; the API is already covered by the policies
  if (select auth.uid()) is null then
    return new;
  end if;
  v_role := private.cylinder_role();

  new.id := old.id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.status_at := old.status_at;
  new.revision := old.revision;
  new.revised_at := old.revised_at;

  if (to_jsonb(new) - c_system) is distinct from (to_jsonb(old) - c_system) then
    if v_role is distinct from 'owner' then
      raise exception 'Chỉ người gửi đơn mới sửa được nội dung đơn';
    end if;
    if old.status not in ('new', 'received') then
      raise exception 'Trục đã được đặt hoặc đơn đã hủy nên không sửa được nữa';
    end if;
    -- The buyer has to confirm the changed order again
    new.status := 'new';
    new.revision := old.revision + 1;
    new.revised_at := now();
  elsif new.status is distinct from old.status
    and 'cancelled' in (old.status, new.status)
    and v_role is distinct from 'owner' then
    raise exception 'Chỉ người gửi đơn mới hủy hoặc mở lại đơn';
  end if;

  if new.status is distinct from old.status then
    new.status_at := now();
  end if;
  return new;
end;
$$;
revoke all on function private.guard_cylinder_order() from public, anon, authenticated;

create trigger guard_cylinder_order before update on public.cylinder_orders
  for each row execute function private.guard_cylinder_order();

-- Design files: PDF only, 25 MB each
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cylinder-files', 'cylinder-files', false, 26214400, array['application/pdf']);

create policy "Owner and buyer can read cylinder files" on storage.objects
  for select to authenticated
  using (bucket_id = 'cylinder-files' and (select private.cylinder_role()) is not null);
create policy "Owner can upload cylinder files" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'cylinder-files' and (select private.cylinder_role()) = 'owner');
create policy "Owner can delete cylinder files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'cylinder-files' and (select private.cylinder_role()) = 'owner');

-- Daniel sends the orders. The buyer is appointed in the app.
insert into public.cylinder_access (role, user_id)
select 'owner', id from public.profiles where username = 'DAN_XNK' and role = 'admin';
