-- Hubungan akun Pi Network dengan akun Supabase Auth. Hanya menambah objek baru.
begin;

create table public.np_pi_accounts (
  pi_uid text primary key,               -- uid dari Pi, unik per aplikasi
  user_id uuid not null unique references auth.users(id) on delete cascade,
  username text not null default '',
  created_at timestamptz not null default now(),
  last_login_at timestamptz not null default now()
);

-- RLS aktif tanpa policy: hanya Edge Function (service_role) yang bisa mengakses
alter table public.np_pi_accounts enable row level security;
revoke all on public.np_pi_accounts from public, anon, authenticated;
grant all on public.np_pi_accounts to service_role;

commit;
