-- Settings the app needs but that must not be written in the source code.
-- The values themselves (key `carton_rates`) are entered directly in Supabase, not here.
create table public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
grant select, insert, update, delete on public.app_settings to authenticated;

create policy "Active users can view settings" on public.app_settings
  for select to authenticated using (private.is_active_user());
create policy "Admins can insert settings" on public.app_settings
  for insert to authenticated with check (private.is_admin());
create policy "Admins can update settings" on public.app_settings
  for update to authenticated using (private.is_admin()) with check (private.is_admin());
create policy "Admins can delete settings" on public.app_settings
  for delete to authenticated using (private.is_admin());

-- Installers and latest.json for auto-update. Public to read by exact URL; there is no
-- storage policy for it, so only the publish-release function can write or list files.
insert into storage.buckets (id, name, public, file_size_limit)
values ('app-releases', 'app-releases', true, 26214400);
