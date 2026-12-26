-- Program referal NOL PAY. Butuh tabel np_profiles. Hanya menambah objek baru.
begin;

create table public.np_referrals (
  user_id uuid primary key references public.np_profiles(id) on delete cascade,
  referrer_id uuid not null references public.np_profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (user_id <> referrer_id)
);
create index on public.np_referrals (referrer_id);

-- RLS aktif tanpa policy: browser tidak bisa membaca atau mengubah tabel ini
alter table public.np_referrals enable row level security;
revoke all on public.np_referrals from public, anon, authenticated;

-- Nama trigger sengaja berurutan setelah np_on_member_created (profil dibuat dulu)
create function public.np_handle_referral() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into np_referrals (user_id, referrer_id)
  select me.id, p.id from np_profiles me
  join np_profiles p on p.username = lower(new.raw_user_meta_data->>'ref') and p.id <> me.id
  where me.id = new.id;
  return new;
end $$;

create trigger np_on_member_referral after insert on auth.users
  for each row execute function public.np_handle_referral();

create function public.np_my_referrals() returns bigint
language sql stable security definer set search_path = public as $$
  select count(*) from np_referrals where referrer_id = auth.uid()
$$;
revoke all on function public.np_my_referrals() from public, anon;
grant execute on function public.np_my_referrals() to authenticated;

commit;
