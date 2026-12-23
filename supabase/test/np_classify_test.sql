-- Jalankan setelah migrasi 20261224010000. Diakhiri ROLLBACK: tidak ada data yang tersimpan.
begin;
do $$
declare t record; r record; sp np_supplier_products; v_id uuid;
begin
  for t in select * from (values
    ('Bigo Live','Bigo Live 100 Diamonds','{"category_name":"Social"}','sosmed'),
    ('BIGO LIVE (US and EU)','100 Diamonds','{"category_name":"Social"}','sosmed'),
    ('Bigo Live Gift Card','100 Diamonds','{"category_name":"Social"}','sosmed'),
    ('Discord Gift Card (Global)','Discord Basic: 1 Month Subscription','{"category_name":"Aplikasi & Langganan"}','langganan'),
    ('Discord Nitro','1 Year','{"category_name":"Aplikasi & Langganan"}','langganan'),
    ('Telkomsel','Pulsa 100.000','{"category_name":"Airtime & Data (Pulsa & Data)"}','pulsa_data'),
    ('DANA','Saldo 10.000','{"category_name":"Ewallet"}','ewallet'),
    ('Legacy of Discord - FuriousWings','100 Diamonds','{"category_name":"Game"}','game'),
    ('Amazon Gift Card (USD)','USD 10','{"category_name":"Gift Card"}','gift_card'),
    ('PLN Prepaid','PLN 50.000','{"category_name":"PLN"}','pln'),
    ('Baru','Produk','{"category_name":"Kategori Baru"}','lainnya')
  ) v(brand, name, raw, want) loop
    sp := jsonb_populate_record(null::np_supplier_products, jsonb_build_object(
      'game_name_raw', t.brand, 'package_name_raw', t.name, 'supplier_product_name', t.name, 'raw_data', t.raw::jsonb));
    select * into r from np_classify_sku(sp);
    if r.category <> t.want then raise exception '% / %: dapat %, harusnya %', t.brand, t.name, r.category, t.want; end if;
  end loop;

  -- keputusan manual tidak tertimpa, juga saat sinkron menyentuh kolom SKU (trigger)
  select id into v_id from np_supplier_products order by id limit 1;
  if v_id is null then raise notice 'Tidak ada SKU: uji manual dilewati'; return; end if;
  update np_sku_meta set category = 'lainnya', status = 'approved' where supplier_product_id = v_id;
  update np_supplier_products set raw_data = '{"category_name":"Social"}'::jsonb, game_name_raw = 'Bigo Live',
    package_name_raw = '100 Diamonds', supplier_product_name = 'Bigo Live 100 Diamonds' where id = v_id;
  if not exists (select 1 from np_sku_meta where supplier_product_id = v_id and category = 'lainnya' and status = 'approved')
  then raise exception 'Klasifikasi manual tertimpa'; end if;

  -- SKU yang belum disetujui diklasifikasikan oleh trigger
  update np_sku_meta set status = 'review' where supplier_product_id = v_id;
  update np_supplier_products set raw_data = raw_data where id = v_id;
  if not exists (select 1 from np_sku_meta where supplier_product_id = v_id and category = 'sosmed' and status = 'auto')
  then raise exception 'Trigger tidak mengklasifikasikan SKU'; end if;
  raise notice 'Semua uji lulus';
end $$;
select 'LULUS' as hasil;
rollback;
