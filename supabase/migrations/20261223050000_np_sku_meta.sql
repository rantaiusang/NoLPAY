-- Tambahan saja: thumbnail brand + klasifikasi SKU. Tabel/view lama tidak diubah.
begin;
create table if not exists np_sku_meta (
  supplier_product_id uuid primary key references np_supplier_products(id) on delete cascade,
  thumbnail_url text,
  category text not null default 'lainnya' check (category in ('game','pulsa_data','gift_card','ewallet','pln','sosmed','langganan','lainnya')),
  status text not null default 'review' check (status in ('review','auto','approved')),
  updated_at timestamptz not null default now());
alter table np_sku_meta enable row level security;
revoke all on np_sku_meta from anon, authenticated;
create index if not exists np_sku_meta_filter on np_sku_meta(status, category);

-- skor: kategori/tipe supplier 3, brand 2, nama/deskripsi 1. Seri atau skor < 3 = perlu ditinjau.
create or replace function np_classify(r jsonb, p_name text, out category text, out status text)
language sql immutable as $$
  with rules(c, re) as (values
    ('game','\m(games?|diamonds?|mobile legends|free fire|pubg|genshin|valorant|uc)\M'),
    ('pulsa_data','\m(pulsa|paket data|kuota|telkomsel|indosat|xl|axis|tri|smartfren)\M'),
    ('gift_card','\m(gift ?cards?|voucher game|google play|itunes|steam wallet|psn)\M'),
    ('ewallet','\m(e-?wallet|e-?money|dana|ovo|gopay|shopeepay|linkaja)\M'),
    ('pln','\m(pln|token listrik|listrik)\M'),
    ('sosmed','\m(sosial media|social media|followers|likes|subscribers)\M'),
    ('langganan','\m(langganan|streaming|netflix|spotify|disney|vidio|canva|youtube premium)\M')),
  s as (select c,
      (lower(concat_ws(' ', r->>'category_name', r->>'type_name')) ~ re)::int * 3
    + (lower(coalesce(r->'brand_info'->>'name','')) ~ re)::int * 2
    + (lower(concat_ws(' ', p_name, r->>'description')) ~ re)::int as n from rules),
  t as (select c, n, lead(n) over (order by n desc) nx from s order by n desc limit 1)
  select case when n > 0 and n > nx then c else 'lainnya' end,
         case when n >= 3 and n > nx then 'auto' else 'review' end from t
$$;

-- disimpan saat SKU masuk/berubah; koreksi admin ('approved') tidak pernah ditimpa
create or replace function np_sku_meta_save(p np_supplier_products) returns void language sql set search_path = public as $$
  insert into np_sku_meta as m (supplier_product_id, thumbnail_url, category, status)
  select p.id, case when p.raw_data->'brand_info'->>'thumbnail' ~* '^https?://' then p.raw_data->'brand_info'->>'thumbnail' end, c.category, c.status
  from np_classify(coalesce(p.raw_data,'{}'), p.supplier_product_name) c
  on conflict (supplier_product_id) do update set thumbnail_url = excluded.thumbnail_url,
    category = case when m.status = 'approved' then m.category else excluded.category end,
    status = case when m.status = 'approved' then m.status else excluded.status end, updated_at = now()
$$;
create or replace function np_sku_meta_trg() returns trigger language plpgsql set search_path = public as $$
begin perform np_sku_meta_save(new); return null; end $$;
drop trigger if exists np_sku_meta_sync on np_supplier_products;
create trigger np_sku_meta_sync after insert or update of raw_data, supplier_product_name on np_supplier_products
  for each row execute function np_sku_meta_trg();
select count(np_sku_meta_save(p)) from np_supplier_products p; -- isi data lama

-- aktivasi BARU wajib klasifikasi disetujui; SKU yang sudah aktif tidak terganggu
create or replace function np_require_approved() returns trigger language plpgsql set search_path = public as $$
begin
  if new.is_active
     and not exists (select 1 from np_product_settings where supplier_product_id = new.supplier_product_id and is_active)
     and not exists (select 1 from np_sku_meta where supplier_product_id = new.supplier_product_id and status = 'approved')
  then raise exception 'Setujui klasifikasi SKU dulu (menu Klasifikasi SKU)'; end if;
  return new;
end $$;
drop trigger if exists np_require_approved on np_product_settings;
create trigger np_require_approved before insert or update of is_active on np_product_settings
  for each row execute function np_require_approved();

create or replace function np_sku_meta_list(p_q text, p_category text, p_status text, p_brand text, p_supplier uuid, p_offset int)
returns jsonb language sql stable set search_path = public as $$
  with f as (select m.*, p.supplier_sku sku, p.supplier_product_name name, p.game_name_raw brand, p.supplier_cost cost, s.name supplier
    from np_sku_meta m join np_supplier_products p on p.id = m.supplier_product_id join np_suppliers s on s.id = p.supplier_id
    where (p_q = '' or strpos(lower(p.supplier_sku||' '||p.supplier_product_name), lower(p_q)) > 0)
      and (p_category = '' or m.category = p_category) and (p_status = '' or m.status = p_status)
      and (p_brand = '' or p.game_name_raw ilike p_brand) and (p_supplier is null or p.supplier_id = p_supplier))
  select jsonb_build_object('total', (select count(*) from f), 'rows', coalesce((select jsonb_agg(x) from
    (select * from f order by brand, sku, supplier_product_id limit 50 offset greatest(p_offset,0)) x), '[]'))
$$;

-- publik: hanya gambar paket yang memang sudah ada di katalog publik
create or replace view np_public_thumbnails as
  select distinct on (c.package_id) c.package_id, m.thumbnail_url
  from np_public_catalog c join np_package_supplier_map x on x.package_id = c.package_id
  join np_sku_meta m on m.supplier_product_id = x.supplier_product_id
  where m.thumbnail_url is not null order by c.package_id, x.priority, m.supplier_product_id;
revoke all on np_public_thumbnails from anon, authenticated;
grant select on np_public_thumbnails to anon, authenticated;

revoke all on function np_classify(jsonb,text), np_sku_meta_save(np_supplier_products), np_sku_meta_list(text,text,text,text,uuid,int) from public, anon, authenticated;
grant execute on function np_classify(jsonb,text), np_sku_meta_save(np_supplier_products), np_sku_meta_list(text,text,text,text,uuid,int) to service_role;
grant select, insert, update on np_sku_meta to service_role;
commit;
