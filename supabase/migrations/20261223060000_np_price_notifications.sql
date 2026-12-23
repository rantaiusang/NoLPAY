-- Notifikasi perubahan harga modal. np_supplier_price_logs dan trigger lamanya tidak diubah.
begin;
create table if not exists np_admin_notifications (
  id bigint generated always as identity primary key,
  supplier_product_id uuid not null references np_supplier_products(id) on delete cascade,
  supplier_id uuid, sku text, name text,
  old_cost numeric not null check (old_cost > 0), new_cost numeric not null check (new_cost > 0),
  diff numeric generated always as (new_cost - old_cost) stored,
  pct numeric generated always as (round((new_cost - old_cost) * 100 / old_cost, 2)) stored,
  kind text generated always as (case when new_cost > old_cost then 'up' else 'down' end) stored,
  old_sell numeric, sync_ref timestamptz, created_at timestamptz not null default now(),
  read_at timestamptz, read_by uuid);
create index if not exists np_notif_time on np_admin_notifications(created_at desc);
alter table np_admin_notifications enable row level security;
revoke all on np_admin_notifications from anon, authenticated;
grant select, update on np_admin_notifications to service_role;

create or replace function np_on_cost_change() returns trigger language plpgsql security definer set search_path = public as $$
declare sell numeric;
begin
  -- harga kosong/nol tidak pernah menimpa harga valid
  if new.supplier_cost is null or new.supplier_cost <= 0 then new.supplier_cost := old.supplier_cost; end if;
  if old.supplier_cost > 0 and new.supplier_cost <> old.supplier_cost then
    begin  -- kegagalan notifikasi tidak boleh menghentikan sinkronisasi
      select effective_price into sell from np_sku_pricing where supplier_product_id = old.id limit 1;
      insert into np_admin_notifications (supplier_product_id, supplier_id, sku, name, old_cost, new_cost, old_sell, sync_ref)
      values (new.id, new.supplier_id, new.supplier_sku, new.supplier_product_name, old.supplier_cost, new.supplier_cost, sell, new.last_synced_at);
    exception when others then raise warning 'notifikasi harga gagal untuk %: %', new.supplier_sku, sqlerrm;
    end;
  end if;
  return new;
end $$;
drop trigger if exists np_cost_notify on np_supplier_products;
create trigger np_cost_notify before update of supplier_cost on np_supplier_products for each row execute function np_on_cost_change();

-- harga jual aktif dan batas margin dibaca saat ini; cakupan aturan: all, supplier, game, package
create or replace view np_notif_view as
  select n.*, s.name supplier, p.effective_price sell, st.is_active,
    n.old_sell - n.old_cost margin_before, p.effective_price - p.supplier_cost margin_now, r.min_margin,
    case when p.effective_price is null or p.effective_price <= 0 then 'noprice'
         when p.effective_price < p.supplier_cost then 'loss'
         when p.effective_price - p.supplier_cost < r.min_margin then 'review' else 'safe' end margin_status
  from np_admin_notifications n
  left join np_suppliers s on s.id = n.supplier_id
  left join lateral (select * from np_sku_pricing x where x.supplier_product_id = n.supplier_product_id limit 1) p on true
  left join np_product_settings st on st.supplier_product_id = n.supplier_product_id
  left join lateral (select coalesce(max(min_margin), 0) min_margin from np_price_rules r where r.is_active and (
      r.applies_to = 'all' or (r.applies_to = 'supplier' and r.target_id = n.supplier_id)
      or (r.applies_to = 'game' and r.target_id = p.game_id)
      or (r.applies_to = 'package' and r.target_id in (select package_id from np_package_supplier_map m where m.supplier_product_id = n.supplier_product_id)))) r on true;
revoke all on np_notif_view from anon, authenticated;

create or replace function np_notif_list(p_type text, p_read text, p_supplier uuid, p_q text, p_offset int)
returns jsonb language sql stable set search_path = public as $$
  with f as (select * from np_notif_view where (p_type = '' or kind = p_type)
    and (p_read = '' or (read_at is null) = (p_read = 'unread')) and (p_supplier is null or supplier_id = p_supplier)
    and (p_q = '' or strpos(lower(sku || ' ' || name), lower(p_q)) > 0))
  select jsonb_build_object(
    'summary', (select jsonb_build_object('total', count(*), 'up', count(*) filter (where kind = 'up'),
       'down', count(*) filter (where kind = 'down'), 'unread', count(*) filter (where read_at is null),
       'review', count(distinct supplier_product_id) filter (where margin_status in ('loss','review'))) from np_notif_view),
    'total', (select count(*) from f),
    'rows', coalesce((select jsonb_agg(x) from (select * from f order by created_at desc, id desc limit 30 offset greatest(p_offset,0)) x), '[]'))
$$;
revoke all on function np_notif_list(text,text,uuid,text,int) from public, anon, authenticated;
grant select on np_notif_view to service_role;
grant execute on function np_notif_list(text,text,uuid,text,int) to service_role;
commit;
