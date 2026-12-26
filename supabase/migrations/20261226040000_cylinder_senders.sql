-- More people can send print cylinder orders. A sender only ever sees their own orders and
-- files; the owner and the buyer see all of them. The owner picks the senders in the app.
create table public.cylinder_senders (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- 'owner', 'buyer', 'sender', or null for everyone else and for locked accounts
create or replace function private.cylinder_role() returns text
language sql stable security definer set search_path to ''
as $$
  select coalesce(
    (select a.role from public.cylinder_access a where a.user_id = p.id),
    (select 'sender' from public.cylinder_senders s where s.user_id = p.id)
  )
  from public.profiles p
  where p.id = (select auth.uid()) and p.is_active;
$$;

alter table public.cylinder_senders enable row level security;
revoke all on public.cylinder_senders from anon, authenticated;
grant select, insert, delete on public.cylinder_senders to authenticated;

create policy "Senders see their own entry, owner sees all" on public.cylinder_senders
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.cylinder_role()) = 'owner');
create policy "Owner can add senders" on public.cylinder_senders
  for insert to authenticated with check ((select private.cylinder_role()) = 'owner');
create policy "Owner can remove senders" on public.cylinder_senders
  for delete to authenticated using ((select private.cylinder_role()) = 'owner');

-- Who sent it, copied onto the order because the buyer cannot read other people's profiles
alter table public.cylinder_orders
  add column sender_name text not null default '',
  add column sender_department text not null default '',
  -- A file belongs to one order, so nobody can point their own order at someone else's file
  add constraint cylinder_orders_file_path_check check (file_path like id::text || '/%');

update public.cylinder_orders o
set sender_name = coalesce(nullif(p.full_name, ''), p.username, p.email), sender_department = p.department
from public.profiles p
where p.id = o.created_by;

create function private.stamp_cylinder_sender() returns trigger
language plpgsql security definer set search_path to ''
as $$
begin
  select coalesce(nullif(p.full_name, ''), p.username, p.email), coalesce(p.department, '')
  into new.sender_name, new.sender_department
  from public.profiles p
  where p.id = new.created_by;
  return new;
end;
$$;
revoke all on function private.stamp_cylinder_sender() from public, anon, authenticated;

create trigger stamp_cylinder_sender before insert on public.cylinder_orders
  for each row execute function private.stamp_cylinder_sender();

drop policy "Owner and buyer can view orders" on public.cylinder_orders;
drop policy "Owner can create orders" on public.cylinder_orders;
drop policy "Owner and buyer can update orders" on public.cylinder_orders;
drop policy "Owner can delete cancelled orders" on public.cylinder_orders;

create policy "Owner and buyer view all orders, senders their own" on public.cylinder_orders
  for select to authenticated
  using (
    (select private.cylinder_role()) in ('owner', 'buyer')
    or ((select private.cylinder_role()) = 'sender' and created_by = (select auth.uid()))
  );
create policy "Owner and senders can create orders" on public.cylinder_orders
  for insert to authenticated
  with check (
    (select private.cylinder_role()) in ('owner', 'sender')
    and created_by = (select auth.uid()) and status = 'new' and revision = 1
  );
-- What each of them may change is enforced by the trigger below
create policy "Owner and buyer update all orders, senders their own" on public.cylinder_orders
  for update to authenticated
  using (
    (select private.cylinder_role()) in ('owner', 'buyer')
    or ((select private.cylinder_role()) = 'sender' and created_by = (select auth.uid()))
  )
  with check (
    (select private.cylinder_role()) in ('owner', 'buyer')
    or ((select private.cylinder_role()) = 'sender' and created_by = (select auth.uid()))
  );
create policy "Owner deletes cancelled orders, senders their own" on public.cylinder_orders
  for delete to authenticated
  using (
    status = 'cancelled'
    and (
      (select private.cylinder_role()) = 'owner'
      or ((select private.cylinder_role()) = 'sender' and created_by = (select auth.uid()))
    )
  );

create or replace function private.guard_cylinder_order() returns trigger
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
  new.sender_name := old.sender_name;
  new.sender_department := old.sender_department;
  new.status_at := old.status_at;
  new.revision := old.revision;
  new.revised_at := old.revised_at;

  if (to_jsonb(new) - c_system) is distinct from (to_jsonb(old) - c_system) then
    if v_role is null or v_role = 'buyer' then
      raise exception 'Chỉ người gửi đơn mới sửa được nội dung đơn';
    end if;
    if old.status not in ('new', 'received') then
      raise exception 'Trục đã được đặt hoặc đơn đã hủy nên không sửa được nữa';
    end if;
    -- The buyer has to confirm the changed order again
    new.status := 'new';
    new.revision := old.revision + 1;
    new.revised_at := now();
  elsif new.status is distinct from old.status then
    if v_role = 'buyer' and 'cancelled' in (old.status, new.status) then
      raise exception 'Chỉ người gửi đơn mới hủy hoặc mở lại đơn';
    end if;
    if v_role = 'sender' then
      if new.status = 'cancelled' and old.status not in ('new', 'received') then
        raise exception 'Trục đã được đặt nên không hủy được. Hãy liên hệ người phụ trách mua trục';
      end if;
      if new.status <> 'cancelled' and not (old.status = 'cancelled' and new.status = 'new') then
        raise exception 'Chỉ người phụ trách mua trục mới đổi được trạng thái này';
      end if;
    end if;
  end if;

  if new.status is distinct from old.status then
    new.status_at := now();
  end if;
  return new;
end;
$$;

drop policy "Owner and buyer can read cylinder files" on storage.objects;
drop policy "Owner can upload cylinder files" on storage.objects;
drop policy "Owner can delete cylinder files" on storage.objects;

create policy "Owner and buyer read all cylinder files, senders their own" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'cylinder-files'
    and (
      (select private.cylinder_role()) in ('owner', 'buyer')
      or (
        (select private.cylinder_role()) = 'sender'
        and (
          owner_id = (select auth.uid())::text
          -- The owner may have replaced the file on this sender's order
          or exists (
            select 1 from public.cylinder_orders o
            where o.file_path = objects.name and o.created_by = (select auth.uid())
          )
        )
      )
    )
  );
create policy "Owner and senders can upload cylinder files" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'cylinder-files' and (select private.cylinder_role()) in ('owner', 'sender'));
create policy "Owner deletes any cylinder file, senders their own" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'cylinder-files'
    and (
      (select private.cylinder_role()) = 'owner'
      or (
        (select private.cylinder_role()) = 'sender'
        and (
          owner_id = (select auth.uid())::text
          or exists (
            select 1 from public.cylinder_orders o
            where o.file_path = objects.name and o.created_by = (select auth.uid())
          )
        )
      )
    )
  );

-- Design files can also be images
update storage.buckets
set allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png']
where id = 'cylinder-files';
