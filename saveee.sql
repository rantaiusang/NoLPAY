-- =====================================================================
-- NOL PAY: member, level, badge (Supabase). Satu file.
--
-- URUTAN PERINTAH
-- 1. Backup database, atau coba dulu di project percobaan.
-- 2. Jalankan SQL CEK (BAGIAN A): salin, hapus tanda "--", lalu Run.
--    Kalau np_profiles atau np_orders sudah ada, berhenti di sini.
-- 3. Ganti "member.domainkamu.com" di BAGIAN B dan BAGIAN D.
-- 4. Salin seluruh file ini ke SQL Editor, lalu Run.
--    Hanya BAGIAN B dan C yang dijalankan.
-- 5. Authentication: aktifkan provider Email, MATIKAN "Confirm email",
--    panjang minimal password 8.
-- 6. Pasang kode BAGIAN D di app.js (belum tersambung ke form).
-- 7. Daftar satu akun uji, lalu cek katalog tetap tampil setelah login.
--
-- Angka syarat level hanya contoh. SQL ini belum diuji di database.
-- =====================================================================

-- ===== BAGIAN A: SQL CEK =====
-- -- apakah tabel lama sudah ada
-- select table_name, column_name, data_type, is_nullable, column_default
-- from information_schema.columns
-- where table_schema = 'public'
--   and table_name in ('np_profiles', 'np_user_roles', 'np_orders')
-- order by table_name, ordinal_position;
--
-- -- trigger yang sudah ada di akun login
-- select tgname, pg_get_triggerdef(oid)
-- from pg_trigger
-- where tgrelid = 'auth.users'::regclass and not tgisinternal;

-- ===== BAGIAN B: SQL UTAMA =====
begin;

do $$ begin
  if to_regclass('public.np_profiles') is not null or to_regclass('public.np_orders') is not null then
    raise exception 'np_profiles atau np_orders sudah ada. Cek dulu strukturnya.';
  end if;
end $$;

-- LEVEL
create table public.np_member_levels (
  code text primary key,
  name text not null,
  rank int not null unique,
  min_spend numeric not null default 0 check (min_spend >= 0),   -- total belanja sukses
  min_orders int not null default 0 check (min_orders >= 0)      -- jumlah transaksi sukses
);

insert into public.np_member_levels (code, name, rank, min_spend, min_orders) values
  ('bronze',   'Bronze',   1, 0,       0),
  ('silver',   'Silver',   2, 500000,  0),
  ('gold',     'Gold',     3, 2000000, 0),
  ('platinum', 'Platinum', 4, 5000000, 0);

-- PROFIL MEMBER
create table public.np_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{4,20}$'),
  whatsapp text not null check (whatsapp ~ '^(08|628)[0-9]{7,12}$'),
  level text not null default 'bronze' references public.np_member_levels(code),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- BADGE
create table public.np_badges (
  code text primary key,
  name text not null,
  description text
);

insert into public.np_badges (code, name, description) values
  ('member_baru',       'Member Baru',       'Berhasil mendaftar'),
  ('transaksi_pertama', 'Transaksi Pertama', 'Top up pertama berhasil');

create table public.np_user_badges (
  user_id uuid not null references public.np_profiles(id) on delete cascade,
  badge_code text not null references public.np_badges(code) on delete cascade,
  earned_at timestamptz not null default now(),
  primary key (user_id, badge_code)
);

-- TRANSAKSI
create table public.np_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.np_profiles(id) on delete set null,
  package_id uuid references public.np_game_packages(id),
  target jsonb not null default '{}',   -- User ID game, server, dll.
  amount numeric not null check (amount > 0),
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'processing', 'success', 'failed', 'refunded')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.np_orders (user_id, status);

-- PROFIL OTOMATIS SAAT DAFTAR
create function public.np_handle_new_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if split_part(new.email, '@', 2) is distinct from 'member.domainkamu.com' then
    return new;  -- bukan member NOL PAY
  end if;
  insert into np_profiles (id, username, whatsapp)
  values (new.id, lower(split_part(new.email, '@', 1)), new.raw_user_meta_data->>'whatsapp');
  insert into np_user_badges (user_id, badge_code) values (new.id, 'member_baru');
  return new;
end $$;

create trigger np_on_member_created after insert on auth.users
  for each row execute function public.np_handle_new_member();

-- HITUNG LEVEL DAN BADGE
create function public.np_refresh_member(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_count int; v_spend numeric;
begin
  -- kunci baris member agar dua transaksi bersamaan tidak saling menimpa
  perform 1 from np_profiles where id = p_user for update;

  select count(*), coalesce(sum(amount), 0) into v_count, v_spend
  from np_orders where user_id = p_user and status = 'success';

  update np_profiles set updated_at = now(), level = coalesce((
    select code from np_member_levels
    where v_spend >= min_spend and v_count >= min_orders
    order by rank desc limit 1), 'bronze')
  where id = p_user;

  if v_count > 0 then
    insert into np_user_badges (user_id, badge_code)
    values (p_user, 'transaksi_pertama') on conflict do nothing;
  else
    delete from np_user_badges where user_id = p_user and badge_code = 'transaksi_pertama';
  end if;
end $$;

create function public.np_on_order_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is not null then perform np_refresh_member(new.user_id); end if;
  return null;
end $$;

create trigger np_order_level after insert or update of status, amount, user_id on public.np_orders
  for each row execute function public.np_on_order_change();

revoke all on function public.np_handle_new_member(), public.np_refresh_member(uuid),
  public.np_on_order_change() from public, anon, authenticated;

-- KEAMANAN
alter table public.np_member_levels enable row level security;
alter table public.np_profiles      enable row level security;
alter table public.np_badges        enable row level security;
alter table public.np_user_badges   enable row level security;
alter table public.np_orders        enable row level security;

revoke all on public.np_member_levels, public.np_profiles, public.np_badges,
  public.np_user_badges, public.np_orders from anon, authenticated;

grant select on public.np_member_levels, public.np_badges to anon, authenticated;
create policy np_levels_read on public.np_member_levels for select using (true);
create policy np_badges_read on public.np_badges for select using (true);

grant select on public.np_profiles, public.np_user_badges, public.np_orders to authenticated;
grant update (whatsapp) on public.np_profiles to authenticated;

create policy np_profile_read on public.np_profiles for select to authenticated
  using (id = auth.uid());
create policy np_profile_update on public.np_profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
create policy np_user_badges_read on public.np_user_badges for select to authenticated
  using (user_id = auth.uid());
create policy np_orders_read on public.np_orders for select to authenticated
  using (user_id = auth.uid());

grant all on public.np_member_levels, public.np_profiles, public.np_badges,
  public.np_user_badges, public.np_orders to service_role;

-- VIEW PUBLIK (tanpa WhatsApp)
create view public.np_public_members as
select p.username, p.level,
  coalesce(jsonb_agg(b.name order by u.earned_at) filter (where b.code is not null), '[]'::jsonb) as badges
from public.np_profiles p
left join public.np_user_badges u on u.user_id = p.id
left join public.np_badges b on b.code = u.badge_code
group by p.id;

revoke all on public.np_public_members from anon, authenticated;
grant select on public.np_public_members to anon, authenticated;

commit;

-- ===== BAGIAN C: PASTIKAN BERHASIL =====
select code, name, min_spend, min_orders from public.np_member_levels order by rank;

-- Kalau syarat level diubah, hitung ulang:
-- select public.np_refresh_member(id) from public.np_profiles;

-- ===== BAGIAN D: JAVASCRIPT (salin ke app.js, hapus tanda "--") =====
-- const MEMBER_DOMAIN = 'member.domainkamu.com';
-- const toEmail = u => `${u.trim().toLowerCase()}@${MEMBER_DOMAIN}`;
--
-- async function register(username, whatsapp, password) {
--   const { error } = await db.auth.signUp({
--     email: toEmail(username), password, options: { data: { whatsapp } }
--   });
--   if (error) throw new Error('Pendaftaran gagal. Username mungkin sudah dipakai.');
-- }
--
-- async function login(username, password) {
--   const { error } = await db.auth.signInWithPassword({ email: toEmail(username), password });
--   if (error) throw new Error('Username atau password salah.');
-- }
--
-- async function myProfile() {
--   const { data: { session } } = await db.auth.getSession();
--   if (!session) return null;
--   const { data, error } = await db.from('np_profiles')
--     .select('username,whatsapp,level,np_user_badges(earned_at,np_badges(name))')
--     .eq('id', session.user.id).single();
--   if (error) throw error;
--   return data;
-- }
--
-- const logout = () => db.auth.signOut();
