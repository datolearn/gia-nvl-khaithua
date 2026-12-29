-- Move SECURITY DEFINER body into non-exposed private schema so public RPC is SECURITY INVOKER
create or replace function private.list_purchase_sales()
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
revoke all on function private.list_purchase_sales() from public, anon;
grant execute on function private.list_purchase_sales() to authenticated;

create or replace function public.list_purchase_sales()
returns table (
  id uuid,
  full_name text,
  username text,
  department text
)
language sql stable security invoker set search_path to ''
as $$
  select id, full_name, username, department
  from private.list_purchase_sales();
$$;
revoke all on function public.list_purchase_sales() from public, anon;
grant execute on function public.list_purchase_sales() to authenticated;
