-- Замени YOUR_EMAIL на свой email (маленькими буквами) и запусти в SQL Editor
create function public.is_owner() returns boolean language sql stable
as $$ select coalesce(auth.jwt()->>'email', '') = 'YOUR_EMAIL' $$;

create table public.releases (id text primary key, data jsonb not null);
alter table public.releases enable row level security;
create policy "read all" on public.releases for select using (true);
create policy "owner writes" on public.releases for all to authenticated
  using (public.is_owner()) with check (public.is_owner());
grant select on public.releases to anon, authenticated;
grant insert, update, delete on public.releases to authenticated;

insert into storage.buckets (id, name, public) values ('media', 'media', true);
create policy "owner files" on storage.objects for all to authenticated
  using (bucket_id = 'media' and public.is_owner())
  with check (bucket_id = 'media' and public.is_owner());
