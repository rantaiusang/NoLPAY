import { createClient } from "npm:@supabase/supabase-js@2.45.4";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "Access-Control-Allow-Origin": "https://nolpay.vercel.app", "Access-Control-Allow-Headers": "authorization,apikey,content-type,x-client-info" };
const COLS: Record<string,string> = {
  np_games: "name,slug,category_id,publisher,logo_url,banner_url,description,is_active,sort_order",
  np_game_categories: "name,slug,sort_order,is_active",
  np_game_products: "game_id,name,slug,product_type,is_active,sort_order",
  np_game_packages: "game_product_id,name,nominal_value,nominal_unit,display_order,is_active",
  np_suppliers: "name,is_active",
};
const must = (r: any) => { if (r.error) throw new Error(r.error.message); return r.data; };
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || crypto.randomUUID().slice(0, 8);

async function melo(path: string) {
  const res = await fetch("https://api.melostore.id/api/v1/h2h" + path, { signal: AbortSignal.timeout(20000), headers: {
    Accept: "application/json", "X-API-Key": Deno.env.get("H2H_API_KEY") ?? "", "X-Secret-Key": Deno.env.get("H2H_SECRET_KEY") ?? "" } });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.success) throw new Error(`Melo HTTP ${res.status}: ${body?.message ?? "respons tidak dikenali"}`);
  return body;
}
async function supplier() {
  const found = must(await db.from("np_suppliers").select("id").ilike("code", "melo%").limit(1));
  return found[0]?.id ?? must(await db.from("np_suppliers").insert({ name: "Melo H2H", code: "melo", api_base_url: "https://api.melostore.id" }).select("id").single()).id;
}
async function sync() {
  const sid = await supplier(), start = new Date().toISOString(), old = new Map();
  for (let i = 0;; i += 1000) {
    const rows = must(await db.from("np_supplier_products").select("id,supplier_sku,supplier_cost").eq("supplier_id", sid).order("id").range(i, i + 999));
    rows.forEach((r: any) => old.set(r.supplier_sku, r));
    if (rows.length < 1000) break;
  }
  let cursor = "", total = 0;
  do {
    const { data, meta } = await melo("/pricelists?limit=500" + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""));
    const brands = new Map((meta.brands ?? []).map((b: any) => [b.id, b.name]));
    if (data.length) must(await db.from("np_supplier_products").upsert(data.map((p: any) => ({
      supplier_id: sid, supplier_sku: p.sku_code, supplier_product_name: p.name, package_name_raw: p.name,
      game_name_raw: brands.get(p.brand_id) ?? p.category_name, supplier_cost: p.price,
      supplier_status: p.status === "active" ? "available" : "unavailable",
      raw_data: { ...p, form: meta.inquiry_forms?.[p.inquiry_form_key] ?? null }, last_synced_at: start,
    })), { onConflict: "supplier_id,supplier_sku" }));
    const logs = data.filter((p: any) => old.has(p.sku_code) && +old.get(p.sku_code).supplier_cost !== p.price)
      .map((p: any) => ({ supplier_product_id: old.get(p.sku_code).id, old_cost: old.get(p.sku_code).supplier_cost, new_cost: p.price }));
    if (logs.length) must(await db.from("np_supplier_price_logs").insert(logs));
    total += data.length;
    const next = meta.pagination?.has_more ? meta.pagination.next_cursor : "";
    if (next && next === cursor) throw new Error("Paginasi Melo tidak maju");
    cursor = next;
  } while (cursor);
  if (total) must(await db.from("np_supplier_products").update({ supplier_status: "unknown" }).eq("supplier_id", sid).lt("last_synced_at", start));
  return { total };
}
// buat game/produk/paket (nonaktif) dari satu SKU, lalu petakan
async function importSku(id: string) {
  if (must(await db.from("np_package_supplier_map").select("id").eq("supplier_product_id", id)).length) throw new Error("SKU sudah dipetakan");
  const sp = must(await db.from("np_supplier_products").select("*").eq("id", id).single());
  const ensure = async (table: string, key: any, row: any) => {
    const hit = must(await db.from(table).select("id").match(key).limit(1));
    return hit[0]?.id ?? must(await db.from(table).insert({ ...key, ...row }).select("id").single()).id;
  };
  const name = sp.game_name_raw ?? "Tanpa nama", type = sp.raw_data?.type_name ?? "Top up";
  const game = await ensure("np_games", { slug: slug(name) }, { name, is_active: false });
  const prod = await ensure("np_game_products", { slug: slug(name + " " + type) }, { game_id: game, name: type, is_active: false });
  const pack = await ensure("np_game_packages", { game_product_id: prod, name: sp.package_name_raw }, { is_active: false });
  for (const [i, f] of (sp.raw_data?.form?.fields ?? []).entries())
    must(await db.from("np_game_fields").upsert({ game_id: game, field_key: f.key, label: f.name, is_required: f.required ?? true, sort_order: i }, { onConflict: "game_id,field_key", ignoreDuplicates: true }));
  must(await db.from("np_package_supplier_map").insert({ package_id: pack, supplier_product_id: id }));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const reply = (b: unknown, status = 200) => Response.json(b, { status, headers: cors });
  let action = "";
  try {
    const token = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return reply({ error: "Silakan masuk" }, 401);
    const { data: { user } } = await db.auth.getUser(token);
    if (!user) return reply({ error: "Silakan masuk" }, 401);
    const roles = must(await db.from("np_user_roles").select("role").eq("user_id", user.id).in("role", ["admin", "superadmin"]));
    const profile = must(await db.from("np_profiles").select("account_status").eq("id", user.id).maybeSingle());
    if (!roles.length || profile?.account_status !== "active") return reply({ error: "Bukan admin" }, 403);
    const b = await req.json(); action = b.action;
    let out: any = { ok: true };
    if (action === "stats") {
      const n = async (t: string, f: any = {}) => { const r = await db.from(t).select("*", { count: "exact", head: true }).match(f); must(r); return r.count; };
      out = { "Total game": await n("np_games"), "Game aktif": await n("np_games", { is_active: true }), "Produk aktif": await n("np_game_products", { is_active: true }),
        "Paket nominal": await n("np_game_packages"), "Supplier aktif": await n("np_suppliers", { is_active: true }),
        "SKU tersedia": await n("np_supplier_products", { supplier_status: "available" }), "Mapping SKU": await n("np_package_supplier_map"),
        "Harga jual aktif": await n("np_product_settings", { is_active: true }), "Katalog publik": await n("np_public_catalog") };
      out.last = must(await db.from("np_reconciliation_logs").select("status,details,created_at").eq("reconciliation_type", "melo_sync").order("created_at", { ascending: false }).limit(1))[0] ?? null;
    } else if (action === "list") {
      const from = Math.max(0, Math.trunc(Number(b.offset) || 0));
      if (b.table === "sku") {
        let q = db.from("np_supplier_products").select("id,supplier_sku,supplier_product_name,game_name_raw,supplier_cost,supplier_status,np_product_settings(selling_price,is_active),np_package_supplier_map(np_game_packages(name))").order("game_name_raw").order("id").range(from, from + 49);
        const s = String(b.q ?? "").replace(/[^\w ]/g, "");
        if (s) q = q.or(`supplier_product_name.ilike.%${s}%,game_name_raw.ilike.%${s}%,supplier_sku.ilike.%${s}%`);
        out = must(await q);
      } else {
        if (!COLS[b.table]) throw new Error("Tabel ditolak");
        let q = db.from(b.table).select("id," + COLS[b.table]).order("name").order("id").range(from, from + 199);
        if (b.q) q = q.ilike("name", `%${b.q}%`);
        out = must(await q);
      }
    } else if (action === "save") {
      if (!COLS[b.table]) throw new Error("Tabel ditolak");
      const row = Object.fromEntries(Object.entries(b.row).filter(([k]) => COLS[b.table].split(",").includes(k)));
      if (COLS[b.table].split(",").includes("slug") && !row.slug && row.name) row.slug = slug(String(row.name));
      if (b.id) must(await db.from(b.table).update(row).eq("id", b.id));
      else { if (b.table === "np_suppliers") throw new Error("Supplier dibuat lewat sinkronisasi"); must(await db.from(b.table).insert(row)); }
    } else if (action === "price") {
      const sp = must(await db.from("np_supplier_products").select("supplier_cost").eq("id", b.id).single());
      const price = b.price === "" ? null : Number(b.price);
      if (price !== null && !(Number.isFinite(price) && price >= 0)) throw new Error("Harga jual harus berupa angka, tanpa titik atau koma");
      if (b.active && !(price! > 0 && price! >= +sp.supplier_cost)) throw new Error("Harga jual harus di atas 0 dan tidak di bawah modal");
      must(await db.from("np_product_settings").upsert({ supplier_product_id: b.id, selling_price: price, is_active: !!b.active, updated_by: user.id }, { onConflict: "supplier_product_id" }));
    } else if (action === "import") await importSku(b.id);
    else if (action === "unmap") must(await db.from("np_package_supplier_map").delete().eq("supplier_product_id", b.id));
    else if (action === "map") {
      if (!b.package_id) throw new Error("Pilih nominal dulu");
      const old = must(await db.from("np_package_supplier_map").select("id").eq("supplier_product_id", b.id).limit(1))[0];
      must(old ? await db.from("np_package_supplier_map").update({ package_id: b.package_id }).eq("id", old.id)
        : await db.from("np_package_supplier_map").insert({ supplier_product_id: b.id, package_id: b.package_id }));
    } else if (action === "check") out = (await melo("/profile")).data;
    else if (action === "balance") {
      out = (await melo("/profile/balance")).data;
      must(await db.from("np_supplier_balance_snapshots").insert({ supplier_id: await supplier(), balance: out.h2h_balance }));
    } else if (action === "sync") {
      out = await sync();
      must(await db.from("np_reconciliation_logs").insert({ reconciliation_type: "melo_sync", status: "success", details: out }));
    } else throw new Error("Aksi tidak dikenal");
    if (!["stats", "list", "check"].includes(action))
      must(await db.from("np_admin_logs").insert({ admin_id: user.id, action, target_table: b.table ?? null, target_id: b.id ?? null, after_data: b.row ?? (action === "price" ? { selling_price: b.price, is_active: !!b.active } : action === "map" ? { package_id: b.package_id } : null) }));
    return reply(out);
  } catch (e) {
    const message = (e as Error).message;
    if (action === "sync") await db.from("np_reconciliation_logs").insert({ reconciliation_type: "melo_sync", status: "error", details: { message } });
    return reply({ error: message }, 400);
  }
});
