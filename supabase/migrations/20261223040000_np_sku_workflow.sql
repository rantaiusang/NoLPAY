-- Alur kerja SKU. HANYA menambah fungsi: tidak ada tabel, kolom, view, atau data yang diubah saat dijalankan.
-- Semua fungsi hanya bisa dipanggil service_role (lewat Edge Function np-admin yang memeriksa sesi admin).
begin;

-- nama yang dibandingkan: huruf kecil, tanpa pemisah ribuan, tanda baca, dan akhiran jamak
create or replace function public.np_norm(t text) returns text language sql immutable as $$
  select btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(lower(coalesce(t,'')),
    '(\d)[.,](?=\d{3}(\D|$))', '\1', 'g'), '\+', ' + ', 'g'), '[^[:alnum:]+%]+', ' ', 'g'), '([a-z]{2,}[a-rt-z])s\M', '\1', 'g'))
$$;

create or replace function public.np_slug(t text) returns text language sql immutable as $$
  select coalesce(nullif(btrim(regexp_replace(lower(coalesce(t,'')), '[^a-z0-9]+', '-', 'g'), '-'), ''), substr(md5(coalesce(t,'')), 1, 8))
$$;

-- apakah angka nominal terlihat di kode SKU supplier (mis. "1580 + 110 Bonds" -> ab1690b, "10000 Stars" -> tel10ks)
create or replace function public.np_sku_code_ok(p_sku text, p_nominal_norm text) returns boolean language sql immutable as $$
  with n as (select m[1]::numeric v from regexp_matches(p_nominal_norm, '(\d+)', 'g') m),
       c as (select v from n union all select sum(v) from n having count(*) > 1)
  select not exists (select 1 from n)
    or exists (select 1 from c where strpos(split_part(lower(p_sku), '-', 1), v::text) > 0
         or (v >= 1000 and v % 1000 = 0 and strpos(split_part(lower(p_sku), '-', 1), (v / 1000)::bigint::text || 'k') > 0))
$$;

-- saran mapping untuk SKU yang belum dipetakan. Hanya membaca.
create or replace function public.np_sku_suggestions()
returns table (supplier_product_id uuid, game text, product text, nominal text, match_key text,
               package_id uuid, confidence text, reason text, variants bigint)
language sql stable set search_path = public as $$
  with s as materialized (
    select sp.id, sp.supplier_sku, sp.supplier_cost, sp.supplier_status,
      coalesce(nullif(btrim(sp.game_name_raw), ''), 'Tanpa nama') game,
      coalesce(nullif(btrim(sp.raw_data->>'type_name'), ''), 'Top up') product,
      coalesce(nullif(btrim(sp.package_name_raw), ''), sp.supplier_product_name) nominal
    from np_supplier_products sp
  ), k as materialized (
    select s.*, np_norm(game) gk, np_norm(product) tk, np_norm(nominal) nk from s
  ), grp as (
    select gk, tk, nk, count(*) variants, min(supplier_cost) lo, max(supplier_cost) hi
    from k where supplier_status = 'available' group by gk, tk, nk
  ), ex as materialized (
    select np_norm(g.name) gk, np_norm(pr.name) tk, np_norm(pk.name) nk, pk.id
    from np_game_packages pk
    join np_game_products pr on pr.id = pk.game_product_id
    join np_games g on g.id = pr.game_id
  ), same as (
    select gk, tk, nk, count(*) n, (array_agg(id order by id))[1] id from ex group by gk, tk, nk
  ), elsewhere as (
    select gk, nk, count(*) n, (array_agg(id order by id))[1] id from ex group by gk, nk
  )
  select k.id, k.game, k.product, k.nominal, md5(k.gk || '|' || k.tk || '|' || k.nk),
    coalesce(same.id, elsewhere.id),
    case when k.nk = '' or grp.hi > grp.lo * 1.3 or not np_sku_code_ok(k.supplier_sku, k.nk)
           or coalesce(same.n, 0) > 1 or (same.id is null and elsewhere.id is not null) then 'cek' else 'cocok' end,
    case when k.nk = '' then 'Nama nominal kosong'
         when grp.hi > grp.lo * 1.3 then 'Modal antar SKU bernama sama berbeda lebih dari 30%'
         when not np_sku_code_ok(k.supplier_sku, k.nk) then 'Angka nominal tidak ada di kode SKU'
         when coalesce(same.n, 0) > 1 then 'Ada lebih dari satu nominal serupa'
         when same.id is null and elsewhere.id is not null then 'Nominal serupa ada di produk lain'
         when same.id is not null then 'Nominal sudah ada'
         else 'Game/produk/nominal akan dibuat nonaktif' end,
    coalesce(grp.variants, 0)
  from k
  left join grp using (gk, tk, nk)
  left join same on same.gk = k.gk and same.tk = k.tk and same.nk = k.nk
  left join elsewhere on elsewhere.gk = k.gk and elsewhere.nk = k.nk
  where not exists (select 1 from np_package_supplier_map m where m.supplier_product_id = k.id)
$$;

-- semua SKU dengan harga dan status kerja
create or replace function public.np_sku_rows()
returns table (supplier_product_id uuid, supplier_id uuid, supplier_name text, supplier_sku text, name text, game text,
               category text, supplier_cost numeric, effective_price numeric, custom_price numeric, price_source text,
               margin numeric, margin_percent numeric, is_active boolean, publishable boolean, package_id uuid,
               available boolean, status text)
language sql stable set search_path = public as $$
  select v.supplier_product_id, v.supplier_id, v.supplier_name, v.supplier_sku, v.supplier_product_name,
    coalesce(nullif(btrim(v.game_name_raw), ''), 'Tanpa nama'), coalesce(nullif(sp.raw_data->>'category_name', ''), 'Lainnya'),
    v.supplier_cost, v.effective_price, v.custom_price, v.price_source, v.margin, v.margin_percent, v.is_active, v.publishable,
    v.package_id, v.supplier_status = 'available' and v.supplier_active,
    case when not (v.supplier_status = 'available' and v.supplier_active) then 'unavailable'
         when v.package_id is null then 'unmapped'
         when v.effective_price is null or v.effective_price <= 0 then 'noprice'
         when v.effective_price < v.supplier_cost then 'below'
         when v.publishable then 'published'
         when v.is_active then 'active'
         else 'ready' end
  from np_sku_pricing v join np_supplier_products sp on sp.id = v.supplier_product_id
$$;

create or replace function public.np_sku_summary() returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'total', count(*),
    'available', count(*) filter (where available),
    'unmapped', count(*) filter (where available and package_id is null),
    'mapped', count(*) filter (where available and package_id is not null),
    'noprice', count(*) filter (where available and (effective_price is null or effective_price <= 0)),
    'below', count(*) filter (where status = 'below'),
    'ready', count(*) filter (where status in ('ready', 'active')),
    'published', count(*) filter (where publishable),
    'catalog', (select count(distinct package_id) from np_public_catalog))
  from np_sku_rows()
$$;

create or replace function public.np_sku_workspace(p_q text default '', p_supplier uuid default null, p_game text default '',
  p_category text default '', p_status text default '', p_limit int default 50, p_offset int default 0)
returns jsonb language sql stable set search_path = public as $$
  with sug as materialized (select * from np_sku_suggestions()),
  f as materialized (
    select r.*, s.game s_game, s.product s_product, s.nominal s_nominal, s.match_key, s.package_id s_package_id,
           s.confidence, s.reason, s.variants
    from np_sku_rows() r left join sug s using (supplier_product_id)
    where (coalesce(p_q, '') = '' or strpos(lower(r.supplier_sku || ' ' || r.name || ' ' || r.game), lower(p_q)) > 0)
      and (p_supplier is null or r.supplier_id = p_supplier)
      and (coalesce(p_game, '') = '' or r.game = p_game)
      and (coalesce(p_category, '') = '' or r.category = p_category)
      and case coalesce(p_status, '')
            when '' then true
            when 'unmapped' then r.available and r.package_id is null
            when 'match' then r.status = 'unmapped' and s.confidence = 'cocok'
            when 'check' then r.status = 'unmapped' and s.confidence = 'cek'
            when 'mapped' then r.available and r.package_id is not null
            when 'noprice' then r.available and (r.effective_price is null or r.effective_price <= 0)
            when 'ready' then r.status in ('ready', 'active')
            when 'published' then r.publishable
            when 'inactive' then r.status = 'ready'
            when 'on' then r.is_active
            else r.status = p_status end
  ), page as (
    select * from f order by game, supplier_cost, supplier_sku, supplier_product_id
    limit least(greatest(p_limit, 1), 1000) offset greatest(p_offset, 0)
  )
  select jsonb_build_object('total', (select count(*) from f), 'rows', coalesce((
    select jsonb_agg(to_jsonb(p) || jsonb_build_object('package_label',
        (select g.name || ' / ' || pr.name || ' / ' || pk.name from np_game_packages pk
         join np_game_products pr on pr.id = pk.game_product_id join np_games g on g.id = pr.game_id
         where pk.id = coalesce(p.package_id, p.s_package_id)))
      order by p.game, p.supplier_cost, p.supplier_sku, p.supplier_product_id) from page p), '[]'::jsonb))
$$;

create or replace function public.np_sku_filters() returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'suppliers', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name) from np_suppliers), '[]'::jsonb),
    'games', coalesce((select jsonb_agg(x order by x) from (select distinct coalesce(nullif(btrim(game_name_raw), ''), 'Tanpa nama') x from np_supplier_products) a), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(x order by x) from (select distinct coalesce(nullif(raw_data->>'category_name', ''), 'Lainnya') x from np_supplier_products) b), '[]'::jsonb))
$$;

-- cari nominal tujuan untuk mapping manual
create or replace function public.np_package_search(p_q text) returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', label) order by label), '[]'::jsonb) from (
    select pk.id, g.name || ' / ' || pr.name || ' / ' || pk.name label
    from np_game_packages pk join np_game_products pr on pr.id = pk.game_product_id join np_games g on g.id = pr.game_id
    where not exists (select 1 from regexp_split_to_table(lower(btrim(coalesce(p_q, ''))), '\s+') w
                      where strpos(np_norm(g.name || ' ' || pr.name || ' ' || pk.name), np_norm(w)) = 0)
    order by 2 limit 50) x
$$;

-- simpan saran yang DISETUJUI admin. p_items: [{"id": uuid, "key": match_key yang dilihat admin}]
-- Saran dihitung ulang di server; yang sudah berubah atau sudah dipetakan dilewati. Atomik.
create or replace function public.np_sku_approve(p_items jsonb) returns jsonb language plpgsql set search_path = public as $$
declare r record; v_game uuid; v_prod uuid; v_pack uuid; done int := 0; total int := jsonb_array_length(p_items);
begin
  if total > 1000 then raise exception 'Maksimal 1000 SKU per persetujuan'; end if;
  perform pg_advisory_xact_lock(hashtext('np_sku_approve'));
  for r in
    select s.*, sp.raw_data from np_sku_suggestions() s
    join (select distinct (e->>'id')::uuid id, e->>'key' k from jsonb_array_elements(p_items) e) i
      on i.id = s.supplier_product_id and i.k = s.match_key
    join np_supplier_products sp on sp.id = s.supplier_product_id
    where sp.supplier_status = 'available'
  loop
    v_pack := r.package_id;
    if v_pack is null then
      select id into v_game from np_games where np_norm(name) = np_norm(r.game) order by id limit 1;
      if v_game is null then
        insert into np_games (id, name, slug, is_active, sort_order, created_at, updated_at)
        values (gen_random_uuid(), r.game,
          case when exists (select 1 from np_games where slug = np_slug(r.game)) then np_slug(r.game) || '-' || substr(md5(np_norm(r.game)), 1, 6) else np_slug(r.game) end,
          false, 0, now(), now()) returning id into v_game;
      end if;
      select id into v_prod from np_game_products where game_id = v_game and np_norm(name) = np_norm(r.product) order by id limit 1;
      if v_prod is null then
        insert into np_game_products (id, game_id, name, slug, product_type, is_active, sort_order, created_at, updated_at)
        values (gen_random_uuid(), v_game, r.product,
          case when exists (select 1 from np_game_products where slug = np_slug(r.game || ' ' || r.product))
               then np_slug(r.game || ' ' || r.product) || '-' || substr(md5(v_game::text || np_norm(r.product)), 1, 6) else np_slug(r.game || ' ' || r.product) end,
          case when coalesce(r.raw_data->>'category_name', '') ~* 'gift|voucher' then 'voucher'
               when r.product ~* 'member|subscri|langganan|pass' then 'subscription' else 'topup' end,
          false, 0, now(), now()) returning id into v_prod;
      end if;
      -- nominal yang baru dibuat oleh SKU sebelumnya dalam persetujuan ini dipakai ulang
      select id into v_pack from np_game_packages where game_product_id = v_prod and np_norm(name) = np_norm(r.nominal) order by id limit 1;
      if v_pack is null then
        insert into np_game_packages (id, game_product_id, name, display_order, is_active, created_at, updated_at)
        values (gen_random_uuid(), v_prod, r.nominal, 0, false, now(), now()) returning id into v_pack;
      end if;
    end if;
    insert into np_game_fields (id, game_id, field_key, label, field_type, is_required, sort_order, created_at)
    select gen_random_uuid(), pr.game_id, f.v->>'key', coalesce(f.v->>'name', f.v->>'key'), 'text',
           coalesce((f.v->>'required')::boolean, true), (f.n - 1)::int, now()
    from np_game_packages pk join np_game_products pr on pr.id = pk.game_product_id,
         jsonb_array_elements(case when jsonb_typeof(r.raw_data->'form'->'fields') = 'array' then r.raw_data->'form'->'fields' else '[]'::jsonb end)
           with ordinality f(v, n)
    where pk.id = v_pack and coalesce(f.v->>'key', '') <> ''
    on conflict (game_id, field_key) do nothing;
    insert into np_package_supplier_map (id, package_id, supplier_product_id, is_preferred, priority, created_at)
    values (gen_random_uuid(), v_pack, r.supplier_product_id, false, 100, now());
    done := done + 1;
  end loop;
  return jsonb_build_object('berhasil', done, 'dilewati', total - done);
end $$;

-- p_mode: 'activate' (SKU aktif, hanya bila sudah dipetakan dan harganya valid),
--         'publish'  (SKU aktif yang valid: nominal, produk, dan gamenya diaktifkan),
--         'deactivate' (SKU nonaktif sehingga hilang dari katalog). Harga jual tidak pernah diubah.
create or replace function public.np_sku_set_state(p_ids uuid[], p_mode text) returns jsonb language plpgsql set search_path = public as $$
declare v_ids uuid[]; v_packs uuid[];
begin
  if p_mode not in ('activate', 'publish', 'deactivate') then raise exception 'Aksi tidak dikenal'; end if;
  if cardinality(p_ids) > 1000 then raise exception 'Maksimal 1000 SKU per aksi'; end if;
  select coalesce(array_agg(supplier_product_id), '{}'), coalesce(array_agg(package_id), '{}') into v_ids, v_packs
  from np_sku_rows() r
  where r.supplier_product_id = any (p_ids)
    and case p_mode when 'deactivate' then true
          when 'activate' then r.status in ('ready', 'active', 'published')
          else r.status in ('active', 'published') end;
  if p_mode = 'publish' then
    update np_game_packages set is_active = true where id = any (v_packs) and not is_active;
    update np_game_products set is_active = true where not is_active and id in (select game_product_id from np_game_packages where id = any (v_packs));
    update np_games set is_active = true where not is_active and id in
      (select pr.game_id from np_game_packages pk join np_game_products pr on pr.id = pk.game_product_id where pk.id = any (v_packs));
  else
    insert into np_product_settings (id, supplier_product_id, is_active, fixed_margin, margin_percent, priority, created_at, updated_at)
    select gen_random_uuid(), x, p_mode = 'activate', 0, 0, 100, now(), now() from (select distinct unnest(v_ids) x) a
    on conflict (supplier_product_id) do update set is_active = excluded.is_active;
  end if;
  return jsonb_build_object('berhasil', cardinality(v_ids), 'dilewati', cardinality(p_ids) - cardinality(v_ids));
end $$;

do $$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and proname in
    ('np_norm','np_slug','np_sku_code_ok','np_sku_suggestions','np_sku_rows','np_sku_summary','np_sku_workspace','np_sku_filters','np_package_search','np_sku_approve','np_sku_set_state')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
