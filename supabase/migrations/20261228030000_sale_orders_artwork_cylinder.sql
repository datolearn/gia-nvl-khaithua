-- Add artwork/cylinder readiness tracking column to private per-Sale production orders
alter table public.sale_orders
  add column if not exists artwork_cylinder text not null default '';
