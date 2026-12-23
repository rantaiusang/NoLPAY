-- Login admin NOL PAY, terpisah dari Supabase Auth.
-- Hanya menambah objek baru. Tabel pelanggan, np_profiles, dan np_user_roles tidak disentuh.
begin;

create table public.np_admin_accounts (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  password_hash text not null,
  password_salt text not null,
  password_version integer not null default 1,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.np_admin_sessions (
  token_hash text primary key,           -- SHA-256 dari token; token asli hanya ada di cookie
  admin_id uuid not null references public.np_admin_accounts(id) on delete cascade,
  password_version integer not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create index on public.np_admin_sessions (admin_id);

create table public.np_admin_login_attempts (
  id bigint generated always as identity primary key,
  bucket text not null,                  -- hash, bukan email/IP mentah
  created_at timestamptz not null default now()
);
create index on public.np_admin_login_attempts (bucket, created_at);

create table public.np_admin_audit (
  id bigint generated always as identity primary key,
  admin_id uuid references public.np_admin_accounts(id) on delete set null,
  action text not null,
  target_table text,
  target_id text,
  after_data jsonb,
  created_at timestamptz not null default now()
);

-- RLS aktif tanpa policy: anon dan pelanggan tidak mendapat akses apa pun
alter table public.np_admin_accounts enable row level security;
alter table public.np_admin_sessions enable row level security;
alter table public.np_admin_login_attempts enable row level security;
alter table public.np_admin_audit enable row level security;
revoke all on public.np_admin_accounts, public.np_admin_sessions, public.np_admin_login_attempts, public.np_admin_audit from public, anon, authenticated;
grant all on public.np_admin_accounts, public.np_admin_sessions, public.np_admin_login_attempts, public.np_admin_audit to service_role;

-- catat percobaan secara atomik; false bila salah satu batas sudah tercapai (jendela 15 menit)
create function public.np_admin_rate_hit(p_keys text[], p_limits int[]) returns boolean
language plpgsql set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('np_admin_rate'));
  delete from np_admin_login_attempts where created_at < now() - interval '15 minutes';
  for i in 1 .. array_length(p_keys, 1) loop
    if (select count(*) from np_admin_login_attempts where bucket = p_keys[i]) >= p_limits[i] then
      return false;
    end if;
  end loop;
  insert into np_admin_login_attempts (bucket) select unnest(p_keys);
  return true;
end $$;

-- akun pertama hanya bisa dibuat saat tabel masih kosong
create function public.np_admin_bootstrap(p_email text, p_hash text, p_salt text) returns uuid
language plpgsql set search_path = public as $$
declare v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('np_admin_bootstrap'));
  if exists (select 1 from np_admin_accounts) then return null; end if;
  insert into np_admin_accounts (email, password_hash, password_salt)
  values (lower(p_email), p_hash, p_salt) returning id into v_id;
  return v_id;
end $$;

revoke all on function public.np_admin_rate_hit(text[], int[]), public.np_admin_bootstrap(text, text, text) from public, anon, authenticated;
grant execute on function public.np_admin_rate_hit(text[], int[]), public.np_admin_bootstrap(text, text, text) to service_role;

commit;
