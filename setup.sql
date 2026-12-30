-- Полная настройка сайта. Безопасно запускать повторно: Supabase → SQL Editor.
-- Замени YOUR_EMAIL на свой email (маленькими буквами), кавычки оставь.

-- 1. Владелец: только этот email может менять данные
create or replace function public.is_owner() returns boolean
language sql stable set search_path = ''
as $$ select coalesce(auth.jwt()->>'email', '') = 'YOUR_EMAIL' $$;

-- 2. Релизы: читать может любой, менять только владелец
create table if not exists public.releases (id text primary key, data jsonb not null);
alter table public.releases enable row level security;
drop policy if exists "read all" on public.releases;
create policy "read all" on public.releases for select using (true);
drop policy if exists "owner writes" on public.releases;
create policy "owner writes" on public.releases for all to authenticated
  using (public.is_owner()) with check (public.is_owner());
revoke all on public.releases from anon, authenticated;
grant select on public.releases to anon, authenticated;
grant insert, update, delete on public.releases to authenticated;

-- 3. Хранилище: читать может любой, писать только владелец.
--    Принимаются только картинки и mp3, не больше 50 МБ на файл.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 52428800,
  array['image/jpeg','image/png','image/webp','image/gif','audio/mpeg','audio/mp3'])
on conflict (id) do update set
  public = true,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "owner files" on storage.objects;
create policy "owner files" on storage.objects for all to authenticated
  using (bucket_id = 'media' and public.is_owner())
  with check (bucket_id = 'media' and public.is_owner());
