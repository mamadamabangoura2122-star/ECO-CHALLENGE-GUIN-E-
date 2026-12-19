-- MPMIR DIGITAL — à exécuter une seule fois dans Supabase > SQL Editor
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  role text not null default 'partner' check (role in ('admin','partner')),
  created_at timestamptz not null default now()
);

create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  kind text not null,
  file_path text not null unique,
  file_name text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','changes_requested')),
  admin_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create or replace function public.is_mpmir_admin()
returns boolean language sql stable security definer
set search_path = public
as $$
  select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.handle_mpmir_new_user()
returns trigger language plpgsql security definer
set search_path = public
as $$
begin
  insert into public.profiles(id, display_name, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name',''), 'partner')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_mpmir on auth.users;
create trigger on_auth_user_created_mpmir
after insert on auth.users
for each row execute procedure public.handle_mpmir_new_user();

alter table public.profiles enable row level security;
alter table public.submissions enable row level security;

drop policy if exists "profile owner or admin read" on public.profiles;
create policy "profile owner or admin read" on public.profiles
for select to authenticated using (id = auth.uid() or public.is_mpmir_admin());

drop policy if exists "partner updates own display name" on public.profiles;
create policy "partner updates own display name" on public.profiles
for update to authenticated using (id = auth.uid()) with check (id = auth.uid() and role = 'partner');

drop policy if exists "submission owner approved or admin read" on public.submissions;
create policy "submission owner approved or admin read" on public.submissions
for select to authenticated using (owner_id = auth.uid() or status = 'approved' or public.is_mpmir_admin());

drop policy if exists "partner inserts own pending" on public.submissions;
create policy "partner inserts own pending" on public.submissions
for insert to authenticated with check (owner_id = auth.uid() and status = 'pending');

drop policy if exists "admin updates submissions" on public.submissions;
create policy "admin updates submissions" on public.submissions
for update to authenticated using (public.is_mpmir_admin()) with check (public.is_mpmir_admin());

insert into storage.buckets (id,name,public,file_size_limit)
values ('mpmir-files','mpmir-files',false,15728640)
on conflict (id) do update set public=false,file_size_limit=15728640;

drop policy if exists "mpmir upload own folder" on storage.objects;
create policy "mpmir upload own folder" on storage.objects
for insert to authenticated with check (
  bucket_id = 'mpmir-files' and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "mpmir read authorized files" on storage.objects;
create policy "mpmir read authorized files" on storage.objects
for select to authenticated using (
  bucket_id = 'mpmir-files' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.is_mpmir_admin()
    or exists (
      select 1 from public.submissions s
      where s.file_path = name and s.status = 'approved'
    )
  )
);

-- Après création du compte du responsable, exécuter séparément la requête
-- ci-dessous en remplaçant l'adresse par SON adresse de connexion :
-- update public.profiles p set role='admin'
-- from auth.users u where p.id=u.id and u.email='ADRESSE_EMAIL_DU_RESPONSABLE';
