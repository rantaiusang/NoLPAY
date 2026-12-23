-- Sinkronisasi memakai upsert pada (supplier_id, supplier_sku), jadi butuh indeks unik.
-- Tidak mengubah atau menghapus data. Bila sudah ada SKU ganda, migration ini gagal tanpa mengubah apa pun.
create unique index if not exists np_supplier_products_supplier_sku_uidx
  on public.np_supplier_products (supplier_id, supplier_sku);
