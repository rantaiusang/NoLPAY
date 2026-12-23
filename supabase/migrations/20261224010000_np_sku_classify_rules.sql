-- Klasifikasi SKU mengikuti kategori supplier + klasifikasi ulang SKU lama.
-- Hanya menulis ke np_sku_meta. Keputusan admin (status 'approved') tidak pernah diubah.
-- Aman dijalankan ulang. Hasil terakhir = jumlah SKU yang berubah per kategori.
begin;

-- sidik jari tabel yang TIDAK boleh berubah; diperiksa lagi sebelum commit
drop table if exists np_guard, np_reclass;
create temp table np_guard as
select 'np_supplier_products' tbl, md5(coalesce(string_agg(md5(t::text), '' order by t.id), '')) h from np_supplier_products t
union all select 'np_product_settings', md5(coalesce(string_agg(md5(t::text), '' order by t.id), '')) from np_product_settings t
union all select 'np_package_supplier_map', md5(coalesce(string_agg(md5(t::text), '' order by t.id), '')) from np_package_supplier_map t
union all select 'np_suppliers', md5(coalesce(string_agg(md5(t::text), '' order by t.id), '')) from np_suppliers t;

-- Kategori mengikuti category_name dari Melo, tanpa pengecualian per brand.
-- Kategori kosong/belum dikenal -> 'lainnya', perlu ditinjau.
create or replace function np_classify_sku(p np_supplier_products, out category text, out status text)
language sql stable set search_path = public as $$
  select coalesce(t.c, 'lainnya'), case when t.c is null then 'review' else 'auto' end
  from (select case lower(btrim(p.raw_data->>'category_name'))
    when 'airtime & data (pulsa & data)' then 'pulsa_data'
    when 'aplikasi & langganan' then 'langganan'
    when 'ewallet' then 'ewallet'
    when 'game' then 'game'
    when 'gift card' then 'gift_card'
    when 'pln' then 'pln'
    when 'social' then 'sosmed'
  end c) t
$$;

create or replace function np_sku_meta_save(p np_supplier_products) returns void language sql set search_path = public as $$
  insert into np_sku_meta as m (supplier_product_id, thumbnail_url, category, status)
  select p.id, case when p.raw_data->'brand_info'->>'thumbnail' ~* '^https?://' then p.raw_data->'brand_info'->>'thumbnail' end, c.category, c.status
  from np_classify_sku(p) c
  on conflict (supplier_product_id) do update set thumbnail_url = excluded.thumbnail_url,
    category = case when m.status = 'approved' then m.category else excluded.category end,
    status = case when m.status = 'approved' then m.status else excluded.status end, updated_at = now()
$$;

-- nama brand/paket sekarang ikut menentukan kategori, jadi perubahannya juga memicu klasifikasi
drop trigger if exists np_sku_meta_sync on np_supplier_products;
create trigger np_sku_meta_sync after insert or update of raw_data, supplier_product_name, game_name_raw, package_name_raw
  on np_supplier_products for each row execute function np_sku_meta_trg();

-- cari nama brand juga; SKU tanpa baris klasifikasi tetap tampil
create or replace function np_sku_meta_list(p_q text, p_category text, p_status text, p_brand text, p_supplier uuid, p_offset int)
returns jsonb language sql stable set search_path = public as $$
  with f as (select p.id supplier_product_id, m.thumbnail_url, coalesce(m.category, 'lainnya') category,
      coalesce(m.status, 'review') status, p.supplier_sku sku, p.supplier_product_name name, p.game_name_raw brand,
      p.supplier_cost cost, s.name supplier
    from np_supplier_products p join np_suppliers s on s.id = p.supplier_id
    left join np_sku_meta m on m.supplier_product_id = p.id
    where (p_q = '' or strpos(lower(concat_ws(' ', p.supplier_sku, p.game_name_raw, p.supplier_product_name)), lower(p_q)) > 0)
      and (p_category = '' or coalesce(m.category, 'lainnya') = p_category)
      and (p_status = '' or coalesce(m.status, 'review') = p_status)
      and (p_brand = '' or p.game_name_raw ilike p_brand) and (p_supplier is null or p.supplier_id = p_supplier))
  select jsonb_build_object('total', (select count(*) from f), 'rows', coalesce((select jsonb_agg(x order by x.brand, x.sku, x.supplier_product_id) from
    (select * from f order by brand, sku, supplier_product_id limit 50 offset greatest(p_offset, 0)) x), '[]'))
$$;

revoke all on function np_classify_sku(np_supplier_products) from public, anon, authenticated;
grant execute on function np_classify_sku(np_supplier_products) to service_role;

-- klasifikasi ulang SKU lama
create temp table np_reclass as
select p.id, m.category old_category, c.category new_category, c.status new_status, m.supplier_product_id is null missing
from np_supplier_products p cross join lateral np_classify_sku(p) c
left join np_sku_meta m on m.supplier_product_id = p.id
where m.status is distinct from 'approved' and (m.category, m.status) is distinct from (c.category, c.status);

select count(np_sku_meta_save(p)) from np_supplier_products p join np_reclass r on r.id = p.id where r.missing;
update np_sku_meta m set category = r.new_category, status = r.new_status, updated_at = now()
from np_reclass r where m.supplier_product_id = r.id and m.status <> 'approved' and not r.missing;

do $$ begin
  if exists (select 1 from np_guard g join (
    select 'np_supplier_products' tbl, md5(coalesce(string_agg(md5(t::text), '' order by t.id), '')) h from np_supplier_products t
    union all select 'np_product_settings', md5(coalesce(string_agg(md5(t::text), '' order by t.id), '')) from np_product_settings t
    union all select 'np_package_supplier_map', md5(coalesce(string_agg(md5(t::text), '' order by t.id), '')) from np_package_supplier_map t
    union all select 'np_suppliers', md5(coalesce(string_agg(md5(t::text), '' order by t.id), '')) from np_suppliers t
  ) n using (tbl) where n.h <> g.h)
  then raise exception 'Data supplier/harga/status/pemetaan berubah saat migrasi; dibatalkan. Jalankan ulang saat tidak ada sinkronisasi.'; end if;
end $$;
commit;

select new_category as kategori, count(*) as sku_diubah,
  count(*) filter (where old_category is distinct from new_category) as pindah_kategori,
  count(*) filter (where new_status = 'auto') as otomatis,
  count(*) filter (where new_status = 'review') as perlu_ditinjau
from np_reclass group by new_category order by new_category;
