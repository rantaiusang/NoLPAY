// Klien katalog Melo H2H, sesuai https://h2h.melostore.id/en/docs
// Hanya GET. Tidak ada endpoint transaksi di sini, jadi saldo supplier tidak bisa terpotong.
const BASE = "https://api.melostore.id/api/v1/h2h";
// sama seperti must(), tetapi menyebut langkah yang gagal agar jelas di dashboard
const step = (label: string, r: any) => { if (r.error) throw new Error(`Database, ${label}: ${r.error.message}${r.error.code ? ` (kode ${r.error.code})` : ""}`); return r.data; };
const env = (k: string) => (globalThis as any).Deno.env.get(k) ?? "";

export async function melo(path: "/profile" | "/profile/balance" | `/pricelists?${string}`): Promise<any> {
  const key = env("H2H_API_KEY"), secret = env("H2H_SECRET_KEY");
  if (!key || !secret) throw new Error("H2H_API_KEY atau H2H_SECRET_KEY belum diisi di Edge Function Secrets");
  const res = await fetch(BASE + path, { signal: AbortSignal.timeout(20000),
    headers: { Accept: "application/json", "X-API-Key": key, "X-Secret-Key": secret } });
  const body = await res.json().catch(() => null);
  if (res.ok && body?.success === true && body.data) return body;
  const wait = Number(res.headers.get("retry-after"));
  const detail = [body?.error_code, body?.message, body?.errors ? JSON.stringify(body.errors) : null,
    res.status === 403 ? "periksa status akun dan IP whitelist Melo" : null].filter(Boolean).join(", ");
  const error: any = new Error(`Melo HTTP ${res.status}: ${detail || "respons tidak dikenali"}`.slice(0, 500));
  if (res.status === 429) error.wait = wait > 0 ? wait : 60;
  throw error;
}

export async function supplierId(db: any) {
  const found = step("cari supplier", await db.from("np_suppliers").select("id").ilike("code", "melo%").order("id").limit(1));
  return found[0]?.id ?? step("daftarkan supplier", await db.from("np_suppliers").insert({ name: "Melo H2H", code: "melo", api_base_url: "https://api.melostore.id" }).select("id").single()).id;
}

// Satu panggilan mengambil paling banyak MAX_PAGES halaman, menyimpannya, lalu mengembalikan cursor lanjutan.
// Bila kena HTTP 429, hasil yang sudah diambil tetap disimpan dan browser menunggu sebelum melanjutkan.
const MAX_PAGES = 20, BUDGET_MS = 40_000;

async function fetchPages(cursor: string) {
  const items = new Map<string, any>(), began = Date.now();
  let total: number | null = null, wait = 0;
  for (let n = 0; n < MAX_PAGES && Date.now() - began < BUDGET_MS; n++) {
    let body: any;
    try { body = await melo(`/pricelists?limit=500${cursor ? "&cursor=" + encodeURIComponent(cursor) : ""}`); }
    catch (e) { if (!(e as any).wait) throw e; wait = (e as any).wait; break; }
    const { data, meta } = body, page = meta?.pagination;
    if (!Array.isArray(data) || typeof page?.has_more !== "boolean") throw new Error("Format pricelists Melo tidak sesuai dokumentasi");
    const brands = new Map((meta.brands ?? []).map((b: any) => [b.id, b]));
    for (const p of data) {
      if (!p.sku_code || !p.name || typeof p.price !== "number") throw new Error("Ada produk Melo tanpa sku_code, name, atau price");
      items.set(p.sku_code, { p, brand: brands.get(p.brand_id), form: meta.inquiry_forms?.[p.inquiry_form_key] ?? null });
    }
    if (typeof page.total === "number") total = page.total;
    if (!page.has_more) return { items, total, wait: 0, next: null };
    if (!page.next_cursor || page.next_cursor === cursor) throw new Error("Paginasi Melo tidak maju");
    cursor = page.next_cursor;
  }
  return { items, total, wait, next: cursor };
}

export async function syncCatalog(db: any, resume: { cursor?: unknown; started?: unknown } = {}) {
  // started menandai satu putaran sinkron; semua SKU putaran ini diberi last_synced_at yang sama
  const given = Date.parse(String(resume.started ?? ""));
  if (resume.cursor && !(given <= Date.now() && given > Date.now() - 6 * 3600_000)) throw new Error("Sesi sinkron kedaluwarsa, mulai ulang");
  const now = resume.cursor ? new Date(given).toISOString() : new Date().toISOString();
  const { items, total, wait, next } = await fetchPages(String(resume.cursor ?? ""));
  const sid = await supplierId(db), skus = [...items.keys()], old = new Map<string, any>();
  for (let i = 0; i < skus.length; i += 200)
    step("baca SKU lama", await db.from("np_supplier_products").select("id,supplier_sku,supplier_cost").eq("supplier_id", sid).in("supplier_sku", skus.slice(i, i + 200)))
      .forEach((r: any) => old.set(r.supplier_sku, r));
  // hanya kolom data supplier; mapping, harga jual, dan status aktif tidak disentuh
  // harga kosong/tidak valid: pakai harga lama; SKU baru tanpa harga valid dilewati
  const cost = (p: any) => Number(p.price) > 0 ? Number(p.price) : old.get(p.sku_code)?.supplier_cost;
  const rows = [...items.values()].filter(({ p }) => cost(p) != null).map(({ p, brand, form }) => ({
    supplier_id: sid, supplier_sku: p.sku_code, supplier_product_name: p.name, package_name_raw: p.name,
    game_name_raw: brand?.name ?? p.category_name, supplier_cost: cost(p), currency: "IDR", // harga Melo dalam MC/IDR
    supplier_status: p.status === "active" ? "available" : "unavailable",
    raw_data: { ...p, brand_info: brand ?? null, form }, last_synced_at: now,
  }));
  for (let i = 0; i < rows.length; i += 500)
    step("simpan SKU", await db.from("np_supplier_products").upsert(rows.slice(i, i + 500), { onConflict: "supplier_id,supplier_sku" }));

  const logs = rows.filter((r) => old.has(r.supplier_sku) && Number(old.get(r.supplier_sku).supplier_cost) !== r.supplier_cost)
    .map((r) => ({ supplier_product_id: old.get(r.supplier_sku).id, old_cost: old.get(r.supplier_sku).supplier_cost, new_cost: r.supplier_cost }));
  // riwayat harga dicatat trigger database (np_supplier_products_cost_log)

  const result = { done: next === null, started: now, next_cursor: next, wait, diambil: rows.length, total_melo: total,
    baru: rows.filter((r) => !old.has(r.supplier_sku)).length, harga_berubah: logs.length };
  if (next !== null) return result;

  const counted = await db.from("np_supplier_products").select("id", { count: "exact", head: true }).eq("supplier_id", sid).gte("last_synced_at", now);
  step("hitung SKU", counted);
  const saved = counted.count ?? 0, complete = total === null || saved >= total;
  // SKU yang hilang dari Melo ditandai, tidak dihapus. Dilewati bila katalog kosong atau tidak utuh.
  if (saved && complete)
    step("tandai SKU yang hilang", await db.from("np_supplier_products").update({ supplier_status: "unknown" }).eq("supplier_id", sid).lt("last_synced_at", now));
  return { ...result, total: saved, lengkap: complete };
}
