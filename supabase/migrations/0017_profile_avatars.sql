-- Migration 0017: Avatar Foto Profil Pengguna
alter table public.profiles
add column if not exists avatar_path text;

-- Helper function agar user bisa mengupdate avatar mereka sendiri
create or replace function public.update_profile_avatar(
  p_avatar_path text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0001', message = 'Akses ditolak.';
  end if;

  update public.profiles
  set avatar_path = p_avatar_path
  where id = auth.uid();
end;
$$;
