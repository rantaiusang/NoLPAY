// Klien katalog Melo H2H, sesuai https://h2h.melostore.id/en/docs
// Hanya GET. Tidak ada endpoint transaksi di sini, jadi saldo supplier tidak bisa terpotong.
const BASE = "https://api.melostore.id/api/v1/h2h";
const must = (r: any) => { if (r.error) throw new Error(r.error.message); return r.data; };
const env = (k: string) => (globalThis as any).Deno.env.get(k) ?? "";

export async function melo(path: "/profile" | "/profile/balance" | `/pricelists?${string}`): Promise<any> {
  const key = env("H2H_API_KEY"), secret = env("H2H_SECRET_KEY");
  if (!key || !secret) throw new Error("H2H_API_KEY atau H2H_SECRET_KEY belum diisi di Edge Function Secrets");
  for (let attempt = 0;; attempt++) {
    const res = await fetch(BASE + path, { signal: AbortSignal.timeout(20000),
      headers: { Accept: "application/json", "X-API-Key": key, "X-Secret-Key": secret } });
    const body = await res.json().catch(() => null);
    if (res.ok && body?.success === true && body.data) return body;
    const wait = Number(res.headers.get("retry-after"));
    if (res.status === 429 && attempt === 0 && wait > 0 && wait <= 30) {
      await new Promise((ok) => setTimeout(ok, wait * 1000));
      continue;
    }
    const detail = [body?.error_code, body?.message, body?.errors ? JSON.stringify(body.errors) : null,
      res.status === 429 && wait ? `coba lagi dalam ${wait} detik` : null,
      res.status === 403 ? "periksa status akun dan IP whitelist Melo" : null].filter(Boolean).join(", ");
    throw new Error(`Melo HTTP ${res.status}: ${detail || "respons tidak dikenali"}`.slice(0, 500));
  }
}

export async function supplierId(db: any) {
  const found = must(await db.from("np_suppliers").select("id").ilike("code", "melo%").order("id").limit(1));
  return found[0]?.id ?? must(await db.from("np_suppliers").insert({ name: "Melo H2H", code: "melo", api_base_url: "https://api.melostore.id" }).select("id").single()).id;
}

// Ambil SEMUA halaman dulu, baru tulis. Bila Melo gagal di tengah jalan, katalog lama tidak berubah.
async function fetchCatalog() {
  const items = new Map<string, any>();
  const seenCursors = new Set<string>();
  let cursor = "", received = 0, expected: number | null = null;
  do {
    const { data, meta } = await melo(`/pricelists?limit=500${cursor ? "&cursor=" + encodeURIComponent(cursor) : ""}`);
    const page = meta?.pagination;
    if (!Array.isArray(data) || typeof page?.has_more !== "boolean") throw new Error("Format pricelists Melo tidak sesuai dokumentasi");
    const brands = new Map((meta.brands ?? []).map((b: any) => [b.id, b.name]));
    for (const p of data) {
      if (!p.sku_code || !p.name || typeof p.price !== "number") throw new Error("Ada produk Melo tanpa sku_code, name, atau price");
      items.set(p.sku_code, { p, brand: brands.get(p.brand_id), form: meta.inquiry_forms?.[p.inquiry_form_key] ?? null });
    }
    received += data.length;
    if (typeof page.total === "number") expected = page.total;
    cursor = "";
    if (page.has_more) {
      cursor = page.next_cursor;
      if (!cursor || seenCursors.has(cursor)) throw new Error("Paginasi Melo tidak maju");
      seenCursors.add(cursor);
    }
  } while (cursor);
  return { items, complete: expected === null || received >= expected };
}

export async function syncCatalog(db: any) {
  const { items, complete } = await fetchCatalog();
  const sid = await supplierId(db), now = new Date().toISOString(), old = new Map<string, any>();
  for (let i = 0;; i += 1000) {
    const rows = must(await db.from("np_supplier_products").select("id,supplier_sku,supplier_cost").eq("supplier_id", sid).order("id").range(i, i + 999));
    rows.forEach((r: any) => old.set(r.supplier_sku, r));
    if (rows.length < 1000) break;
  }
  // hanya kolom data supplier; mapping, harga jual, dan status aktif tidak disentuh
  const rows = [...items.values()].map(({ p, brand, form }) => ({
    supplier_id: sid, supplier_sku: p.sku_code, supplier_product_name: p.name, package_name_raw: p.name,
    game_name_raw: brand ?? p.category_name, supplier_cost: p.price,
    supplier_status: p.status === "active" ? "available" : "unavailable",
    raw_data: { ...p, form }, last_synced_at: now,
  }));
  for (let i = 0; i < rows.length; i += 500)
    must(await db.from("np_supplier_products").upsert(rows.slice(i, i + 500), { onConflict: "supplier_id,supplier_sku" }));

  const logs = rows.filter((r) => old.has(r.supplier_sku) && Number(old.get(r.supplier_sku).supplier_cost) !== r.supplier_cost)
    .map((r) => ({ supplier_product_id: old.get(r.supplier_sku).id, old_cost: old.get(r.supplier_sku).supplier_cost, new_cost: r.supplier_cost }));
  if (logs.length) must(await db.from("np_supplier_price_logs").insert(logs));

  // SKU yang hilang dari Melo ditandai, tidak dihapus. Dilewati bila katalog kosong atau tidak utuh.
  if (rows.length && complete)
    must(await db.from("np_supplier_products").update({ supplier_status: "unknown" }).eq("supplier_id", sid).lt("last_synced_at", now));

  return { total: rows.length, baru: rows.filter((r) => !old.has(r.supplier_sku)).length, harga_berubah: logs.length, lengkap: complete };
}
