// Alasan sebuah SKU belum tampil di katalog publik. Hanya membaca, tidak mengubah data.
// supplier_status, SKU aktif, mapping, dan status paket/produk/game dilaporkan terpisah.
export async function attachReasons(db: any, rows: any[]) {
  const byId = async (table: string, cols: string, ids: unknown[], key = "id") => {
    const list = [...new Set(ids.filter(Boolean))];
    if (!list.length) return new Map<string, any>();
    const r = await db.from(table).select(cols).in(key, list);
    if (r.error) throw new Error(r.error.message);
    return new Map<string, any>(r.data.map((x: any) => [x[key], x]));
  };
  const packs = await byId("np_game_packages", "id,game_product_id,is_active", rows.map((r) => r.package_id));
  const prods = await byId("np_game_products", "id,game_id,is_active", [...packs.values()].map((x) => x.game_product_id));
  const games = await byId("np_games", "id,category_id,is_active", [...prods.values()].map((x) => x.game_id));
  const cats = await byId("np_game_categories", "id,is_active", [...games.values()].map((x) => x.category_id));
  // np_sku_meta belum ada bila migrasinya belum dijalankan
  const meta = await byId("np_sku_meta", "supplier_product_id,status", rows.map((r) => r.supplier_product_id), "supplier_product_id").catch(() => null);
  return rows.map((r) => ({ ...r, reasons: reasonsFor(r, packs, prods, games, cats, meta) }));
}

function reasonsFor(r: any, packs: Map<string, any>, prods: Map<string, any>, games: Map<string, any>, cats: Map<string, any>, meta: Map<string, any> | null) {
  const pack = packs.get(r.package_id), prod = prods.get(pack?.game_product_id), game = games.get(prod?.game_id);
  // halaman publik (app.js) menyaring game dan kategori sendiri, di luar view
  const web: string[] = [];
  if (game && !game.is_active) web.push("Game nonaktif");
  if (game?.category_id && !cats.get(game.category_id)?.is_active) web.push("Kategori nonaktif");
  if (r.publishable) return web;

  const out: string[] = [];
  const available = r.available ?? (r.supplier_status === "available" && r.supplier_active);
  if (!available) out.push("Supplier tidak available atau nonaktif");
  if (!r.package_id) out.push("Belum dipetakan");
  else if (!pack || !prod || !game) out.push("Mapping menunjuk paket, produk, atau game yang tidak ada");
  const price = Number(r.effective_price ?? 0);
  if (!(price > 0)) out.push("Harga jual belum diatur");
  else if (price < Number(r.supplier_cost)) out.push("Harga jual di bawah modal");
  if (!r.is_active) {
    out.push("SKU nonaktif");
    if (meta && meta.get(r.supplier_product_id)?.status !== "approved") out.push("Klasifikasi SKU belum disetujui");
  }
  if (pack && !pack.is_active) out.push("Paket nonaktif");
  if (prod && !prod.is_active) out.push("Produk nonaktif");
  out.push(...web);
  return out.length ? out : ["Syarat lain di view katalog, jalankan query audit"];
}
