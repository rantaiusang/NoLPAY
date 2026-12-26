import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { changePassword, guardRequest, HttpError, login, logout, requireAdmin, setup } from "./auth.ts";
import { melo, supplierId, syncCatalog } from "./melo.ts";
import { attachReasons } from "./reasons.ts";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const COLS: Record<string,string> = {
  np_games: "name,slug,category_id,publisher,logo_url,banner_url,description,is_active,sort_order",
  np_game_categories: "name,slug,sort_order,is_active",
  np_game_products: "game_id,name,slug,product_type,is_active,sort_order",
  np_game_packages: "game_product_id,name,nominal_value,nominal_unit,display_order,is_active",
  np_suppliers: "name,is_active",
  np_price_rules: "name,applies_to,target_id,fixed_margin,margin_percent,min_margin,is_active",
};
// kolom tambahan dari migrasi 20261224000000; fungsi tetap jalan bila migrasi belum dijalankan
const EXTRA: Record<string,string[]> = { np_game_categories: ["icon", "description"] };
const columns = async (db: any, table: string) => {
  const base = COLS[table], extra = EXTRA[table];
  if (!extra) return base;
  const r = await db.from(table).select(extra.join(",")).limit(1);
  if (!r.error) return base + "," + extra.join(",");
  if (r.error.code === "42703" || r.error.code === "PGRST204") return base;
  throw new Error(r.error.message);
};
// URL gambar yang benar-benar ada di data mentah supplier; tidak diubah
function imagesOf(value: any, key = "", depth = 0, out: string[] = []): string[] {
  if (typeof value === "string") { if (/image|img|logo|icon|thumb|banner|picture|cover/i.test(key) && /^https?:\/\//i.test(value)) out.push(value); }
  else if (value && typeof value === "object" && depth < 3)
    for (const [k, v] of Object.entries(value)) if (k !== "form") imagesOf(v, Array.isArray(value) ? key : `${key}.${k}`, depth + 1, out);
  return out;
}
const must = (r: any) => { if (r.error) throw new Error(r.error.message); return r.data; };
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || crypto.randomUUID().slice(0, 8);

// "game:<uuid>" atau "all:" dari form menjadi applies_to + target_id, lalu validasi angkanya
function priceRule(row: any, target: string) {
  const [scope, id] = target.split(":");
  if (!["all", "category", "game", "product", "package", "supplier"].includes(scope) || (scope !== "all" && !id)) throw new Error("Pilih cakupan aturan");
  if (!row.name) throw new Error("Nama aturan wajib diisi");
  row.applies_to = scope; row.target_id = scope === "all" ? null : id;
  for (const k of ["fixed_margin", "margin_percent", "min_margin"]) {
    row[k] = Number(row[k] ?? 0);
    if (!(Number.isFinite(row[k]) && row[k] >= 0)) throw new Error("Margin harus angka 0 atau lebih");
  }
  if (!row.fixed_margin && !row.margin_percent && !row.min_margin) throw new Error("Isi minimal satu margin");
}
// panggil fungsi database alur SKU (migrasi 20261223040000)
const rpc = async (name: string, args: Record<string, unknown> = {}) => {
  const r = await db.rpc(name, args);
  if (r.error?.code === "PGRST202") throw new Error("Fungsi database belum ada. Jalankan migrasi 20261223040000_np_sku_workflow.sql.");
  return must(r);
};
const filters = (b: any, status?: string) => ({ p_q: String(b.q ?? "").slice(0, 100), p_supplier: b.supplier || null,
  p_game: String(b.game ?? ""), p_category: String(b.category ?? ""), p_status: status ?? String(b.status ?? "") });
// aksi massal: daftar yang dicentang admin, atau semua hasil filter dalam SATU game (maks. 1000)
async function bulkRows(b: any, status: string) {
  if (!b.game) throw new Error("Pilih satu game dulu untuk memproses semua hasil filter");
  return (await rpc("np_sku_workspace", { ...filters(b, status), p_limit: 1000, p_offset: 0 })).rows;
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
  const reply = (b: unknown, status = 200, headers: Record<string,string> = {}) =>
    Response.json(b, { status, headers: { "Cache-Control": "no-store", ...headers } });
  let action = "";
  const started = new Date();
  const logMelo = async (type: string, status: string, details: Record<string, unknown>) => {
    const r = await db.from("np_reconciliation_logs").insert({ reconciliation_type: type, status,
      details: { ...details, started_at: started.toISOString(), finished_at: new Date().toISOString() } });
    if (r.error) console.error("Gagal mencatat log Melo:", r.error.message);
  };
  try {
    guardRequest(req);
    const b = await req.json(); action = b.action;
    if (action === "setup" || action === "login") {
      const r: any = await (action === "setup" ? setup : login)(db, req, b);
      return reply(r.body, 200, r.headers);
    }
    const { account, sessionId } = await requireAdmin(db, req);
    if (action === "session") return reply({ email: account.email });
    if (action === "logout" || action === "password") {
      const r = action === "logout" ? await logout(db, sessionId) : await changePassword(db, req, account, b);
      return reply(r.body, 200, r.headers);
    }
    let out: any = { ok: true };
    if (action === "stats") {
      const n = async (t: string, f: any = {}) => { const r = await db.from(t).select("*", { count: "exact", head: true }).match(f); must(r); return r.count; };
      const noCat = db.from("np_games").select("*", { count: "exact", head: true }).is("category_id", null)
        .then((r: any) => { must(r); return r.count; });
      const jobs: [string, PromiseLike<any>][] = [
        ["Total game", n("np_games")], ["Game aktif", n("np_games", { is_active: true })],
        ["Produk aktif", n("np_game_products", { is_active: true })], ["Paket nominal", n("np_game_packages")],
        ["Supplier aktif", n("np_suppliers", { is_active: true })],
        ["SKU tersedia", n("np_supplier_products", { supplier_status: "available" })],
        ["Mapping SKU", n("np_package_supplier_map")], ["Produk tanpa kategori", noCat],
        ["Harga jual aktif", n("np_product_settings", { is_active: true })], ["Katalog publik", n("np_public_catalog")],
      ];
      out = Object.fromEntries(await Promise.all(jobs.map(async ([k, p]) => [k, await p])));
      try {
        const s = await rpc("np_sku_summary");
        Object.assign(out, { "SKU belum dipetakan": s.unmapped, "SKU sudah dipetakan": s.mapped, "SKU belum punya harga": s.noprice,
          "SKU siap dijual": s.ready, "SKU dipublikasikan": s.published, "SKU di bawah modal": s.below, "Katalog publik": s.catalog });
      } catch (e) { console.error(e); out["Ringkasan SKU"] = "migrasi belum dijalankan"; }
      out.last = must(await db.from("np_reconciliation_logs").select("status,details,created_at").eq("reconciliation_type", "melo_sync").order("created_at", { ascending: false }).limit(1))[0] ?? null;
    } else if (action === "media") {
      const ids = Array.isArray(b.ids) ? b.ids.slice(0, 200) : [];
      const rows = ids.length ? must(await db.from("np_supplier_products").select("id,raw_data").in("id", ids)) : [];
      out = Object.fromEntries(rows.map((r: any) => [r.id, [...new Set(imagesOf(r.raw_data))].slice(0, 4)]));
    } else if (action === "classify") {
      // baca bertahap: game beserta kategori dan gambar dari SKU supplier yang sudah dipetakan
      const all = async (table: string, cols: string) => {
        const rows: any[] = [];
        for (;;) {
          const page = must(await db.from(table).select(cols).order("id").range(rows.length, rows.length + 999));
          if (!page.length) return rows;
          rows.push(...page);
        }
      };
      const [games, prods, packs, maps, sps] = [await all("np_games", "id,name,category_id,logo_url,banner_url,is_active"),
        await all("np_game_products", "id,game_id"), await all("np_game_packages", "id,game_product_id"),
        await all("np_package_supplier_map", "id,package_id,supplier_product_id"), await all("np_supplier_products", "id,raw_data")];
      const gameOfProd = new Map(prods.map((p) => [p.id, p.game_id])), gameOfPack = new Map(packs.map((p) => [p.id, gameOfProd.get(p.game_product_id)]));
      const raw = new Map(sps.map((s) => [s.id, s.raw_data])), info = new Map<string, { c: Set<string>; i: Set<string> }>();
      for (const m of maps) {
        const g = gameOfPack.get(m.package_id), r = raw.get(m.supplier_product_id);
        if (!g || !r) continue;
        const x = info.get(g) ?? { c: new Set<string>(), i: new Set<string>() }; info.set(g, x);
        if (r.category_name) x.c.add(String(r.category_name));
        imagesOf(r).forEach((u) => x.i.add(u));
      }
      out = games.map((g) => ({ ...g, supplier_categories: [...(info.get(g.id)?.c ?? [])].slice(0, 3), images: [...(info.get(g.id)?.i ?? [])].slice(0, 6) }));
    } else if (action === "logs") {
      out = { logs: must(await db.from("np_reconciliation_logs").select("reconciliation_type,status,details,created_at").order("created_at", { ascending: false }).limit(30)),
        audit: must(await db.from("np_admin_audit").select("action,target_table,created_at").order("created_at", { ascending: false }).limit(30)) };
    } else if (action === "sku_summary") {
      out = await rpc("np_sku_summary");
    } else if (action === "sku_filters") {
      out = await rpc("np_sku_filters");
    } else if (action === "notif_list") {
      out = await rpc("np_notif_list", { p_type: String(b.type ?? ""), p_read: String(b.read ?? ""), p_supplier: b.supplier || null,
        p_q: String(b.q ?? "").slice(0, 100), p_offset: Math.max(0, Math.trunc(Number(b.offset) || 0)) });
    } else if (action === "notif_read") {
      const q = db.from("np_admin_notifications").update({ read_at: new Date().toISOString(), read_by: account.id }).is("read_at", null);
      if (b.all !== true && !Number.isInteger(b.id)) throw new Error("Notifikasi tidak valid");
      must(await (b.all === true ? q : q.eq("id", b.id)));
    } else if (action === "price_list") {
      out = await rpc("np_price_list", { p_q: String(b.q ?? "").slice(0, 100), p_supplier: String(b.supplier ?? ""), p_filter: String(b.filter ?? ""),
        p_offset: Math.max(0, Math.trunc(Number(b.offset) || 0)) });
    } else if (action === "price_detail") {
      out = await rpc("np_price_detail", { p_package: b.package_id });
    } else if (action === "quote_add") {
      const cost = b.cost === "" || b.cost == null ? null : Number(b.cost);
      if (cost !== null && !(Number.isSafeInteger(cost) && cost > 0)) throw new Error("Harga modal harus Rupiah bulat di atas 0, atau kosong");
      const row = { package_id: b.package_id, supplier_name: String(b.supplier_name ?? "").trim().slice(0, 60), sku: String(b.sku ?? "").slice(0, 80) || null,
        cost, available: b.available !== false, source: String(b.source ?? "").trim().slice(0, 200), created_by: account.id };
      if (!row.supplier_name || !row.source) throw new Error("Isi nama supplier dan sumber data");
      must(await db.from("np_manual_quotes").insert(row));
      b.row = row;
    } else if (action === "meta_list") {
      out = await rpc("np_sku_meta_list", { p_q: String(b.q ?? "").slice(0, 100), p_category: String(b.category ?? ""), p_status: String(b.status ?? ""),
        p_brand: String(b.brand ?? "").slice(0, 100), p_supplier: b.supplier || null, p_offset: Math.max(0, Math.trunc(Number(b.offset) || 0)) });
    } else if (action === "meta_set") {
      const ids = Array.isArray(b.ids) ? b.ids.slice(0, 50) : [];
      if (!ids.length) throw new Error("Centang SKU dulu");
      must(await db.from("np_sku_meta").update({ status: "approved", updated_at: new Date().toISOString(), ...(b.category ? { category: b.category } : {}) }).in("supplier_product_id", ids));
      b.row = { ids, category: b.category || null };
    } else if (action === "workspace") {
      out = await rpc("np_sku_workspace", { ...filters(b), p_limit: 50, p_offset: Math.max(0, Math.trunc(Number(b.offset) || 0)) });
      out.rows = await attachReasons(db, out.rows);
    } else if (action === "referrals") {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(b.month)) throw new Error("Bulan tidak valid");
      const r = await db.rpc("np_referral_report", { p_month: b.month });
      if (r.error?.code === "PGRST202") throw new Error("Jalankan migrasi 20261226010000_np_referral_komisi.sql dulu.");
      out = must(r);
    } else if (action === "package_search") {
      out = await rpc("np_package_search", { p_q: String(b.q ?? "").slice(0, 100) });
    } else if (action === "report" || action === "public_products") {
      let from = "", to = "";
      if (action === "report") {
        const day = /^\d{4}-\d{2}-\d{2}$/;
        if (!day.test(b.from) || !day.test(b.to) || b.from > b.to) throw new Error("Rentang tanggal tidak valid");
        from = `${b.from}T00:00:00+07:00`;
        to = `${b.to}T23:59:59.999999+07:00`;
      }
      const all: any[] = [];
      for (;;) {
        const q = action === "report"
          ? db.from("np_admin_laporan").select("*").gte("created_at", from).lte("created_at", to).order("created_at", { ascending: false }).order("id")
          : db.from("np_admin_produk").select("*").order("game").order("price").order("package_id");
        const rows = must(await q.range(all.length, all.length + 999));
        all.push(...rows);
        if (rows.length < 1000) break;
      }
      out = all;
    } else if (action === "supplier_delete") {
      const s = must(await db.from("np_suppliers").select("name,code").eq("id", b.id).single());
      if (String(s.code).toLowerCase().startsWith("melo")) throw new Error("Supplier Melo dipakai untuk sinkronisasi. Nonaktifkan saja.");
      const used = await db.from("np_supplier_products").select("id", { count: "exact", head: true }).eq("supplier_id", b.id);
      must(used);
      if (used.count) throw new Error("Supplier masih punya SKU. Nonaktifkan saja.");
      const r = await db.from("np_suppliers").delete().eq("id", b.id);
      if (r.error?.code === "23503") throw new Error("Supplier masih dipakai data lain. Nonaktifkan saja.");
      must(r);
      b.table = "np_suppliers"; b.row = s;
    } else if (action === "host_list") {
      out = {
        hosts: must(await db.from("np_hosts").select("id,name,np_ofc(name)").order("name")),
        ofc: must(await db.from("np_ofc").select("name").order("name")),
      };
    } else if (action === "host_save") {
      const id = String(b.host?.id ?? "").trim().toLowerCase();
      const name = String(b.host?.name ?? "").trim();
      const ofc = String(b.host?.ofc ?? "").trim();
      if (!id || !name || !ofc) throw new Error("ID, nama host, dan OFC wajib diisi");
      const o = must(await db.from("np_ofc").upsert({ name: ofc }, { onConflict: "name" }).select("id").single());
      const row = { id, name, ofc_id: o.id };
      const r = b.edit ? await db.from("np_hosts").update(row).eq("id", id) : await db.from("np_hosts").insert(row);
      if (r.error?.code === "23505") throw new Error("ID host sudah terdaftar");
      must(r);
      b.table = "np_hosts"; b.row = row;
    } else if (action === "approve") {
      const items = b.all ? (await bulkRows(b, "match")).map((r: any) => ({ id: r.supplier_product_id, key: r.match_key })) : b.items;
      if (!Array.isArray(items) || !items.length) throw new Error("Tidak ada SKU yang bisa disetujui");
      out = await rpc("np_sku_approve", { p_items: items });
      b.row = { ...out, ids: items.map((x: any) => x.id) };
    } else if (action === "state") {
      const ids = b.all ? (await bulkRows(b, b.mode === "publish" ? "active" : b.mode === "activate" ? "inactive" : "on")).map((r: any) => r.supplier_product_id) : b.ids;
      if (!Array.isArray(ids) || !ids.length) throw new Error("Tidak ada SKU yang bisa diproses");
      out = await rpc("np_sku_set_state", { p_ids: ids, p_mode: b.mode });
      b.row = { mode: b.mode, ...out, ids };
    } else if (action === "list") {
      const from = Math.max(0, Math.trunc(Number(b.offset) || 0));
      if (b.table === "sku") {
        let q = db.from("np_sku_pricing").select("*").order("game_name_raw").order("supplier_product_id").range(from, from + 49);
        const s = String(b.q ?? "").trim().replace(/[^\w .-]+/g, "%"); // karakter seperti / ( ) menjadi wildcard, bukan dibuang
        if (b.game) q = q.eq("game_name_raw", String(b.game)); // nama persis: Bigo Live tidak tercampur varian lain
        if (s) q = q.or(`supplier_product_name.ilike.%${s}%,game_name_raw.ilike.%${s}%,supplier_sku.ilike.%${s}%`);
        out = await attachReasons(db, must(await q));
      } else {
        if (!COLS[b.table]) throw new Error("Tabel ditolak");
        let q = db.from(b.table).select("id," + await columns(db, b.table)).order("name").order("id").range(from, from + 199);
        if (b.q) q = q.ilike("name", `%${b.q}%`);
        out = must(await q);
      }
    } else if (action === "save") {
      if (!COLS[b.table]) throw new Error("Tabel ditolak");
      const cols = (await columns(db, b.table)).split(",");
      if ((EXTRA[b.table] ?? []).some((k) => !cols.includes(k) && b.row[k])) throw new Error("Kolom ikon/deskripsi belum ada. Jalankan migrasi 20261224000000 atau kosongkan isiannya.");
      const row = Object.fromEntries(Object.entries(b.row).filter(([k]) => cols.includes(k)));
      if (COLS[b.table].split(",").includes("slug") && !row.slug && row.name) row.slug = slug(String(row.name));
      if (b.table === "np_price_rules") priceRule(row, String(b.row.target ?? ""));
      if (b.id) must(await db.from(b.table).update(row).eq("id", b.id));
      else { if (b.table === "np_suppliers") { if (!row.name) throw new Error("Nama supplier wajib diisi"); row.code = "manual-" + slug(String(row.name)); row.api_base_url = ""; } must(await db.from(b.table).insert(row)); }
    } else if (action === "price") {
      const sp = must(await db.from("np_supplier_products").select("supplier_cost").eq("id", b.id).single());
      const price = b.price === "" ? null : Number(b.price); // kosong = ikut aturan harga
      if (price !== null && !(Number.isFinite(price) && price > 0)) throw new Error("Harga jual harus berupa angka di atas 0, tanpa titik atau koma");
      if (b.active && price !== null && price < +sp.supplier_cost) throw new Error("Harga jual tidak boleh di bawah modal");
      const settings = (active: boolean) => db.from("np_product_settings").upsert({ supplier_product_id: b.id, selling_price: price, is_active: active }, { onConflict: "supplier_product_id" });
      must(await settings(!!b.active));
      if (b.active) {
        const rows = must(await db.from("np_sku_pricing").select("effective_price,supplier_cost").eq("supplier_product_id", b.id));
        if (!rows.some((r: any) => +r.effective_price > 0 && +r.effective_price >= +r.supplier_cost)) {
          must(await settings(false));
          throw new Error("Belum ada harga valid. Isi harga khusus atau buat aturan harga.");
        }
      }
    } else if (action === "bulk") {
      if (!b.game_id) throw new Error("Pilih game dulu");
      const ids = new Set<string>(); let skipped = 0;
      for (let i = 0;; i += 1000) {
        const rows = must(await db.from("np_sku_pricing").select("supplier_product_id,effective_price,supplier_cost").eq("game_id", b.game_id).order("supplier_product_id").range(i, i + 999));
        for (const r of rows) if (!b.active || (+r.effective_price > 0 && +r.effective_price >= +r.supplier_cost)) ids.add(r.supplier_product_id); else skipped++;
        if (rows.length < 1000) break;
      }
      const list = [...ids].map((id) => ({ supplier_product_id: id, is_active: !!b.active })); // harga khusus tidak disentuh
      for (let i = 0; i < list.length; i += 500) must(await db.from("np_product_settings").upsert(list.slice(i, i + 500), { onConflict: "supplier_product_id" }));
      out = { total: list.length, dilewati: skipped };
    } else if (action === "rule_delete") {
      const gone = must(await db.from("np_price_rules").delete().eq("id", b.id).select());
      if (!gone.length) throw new Error("Aturan tidak ditemukan");
      b.table = "np_price_rules"; b.row = gone[0]; // isi aturan disimpan di log audit
    } else if (action === "import") await importSku(b.id);
    else if (action === "unmap") must(await db.from("np_package_supplier_map").delete().eq("supplier_product_id", b.id));
    else if (action === "map") {
      if (!b.package_id) throw new Error("Pilih nominal dulu");
      const old = must(await db.from("np_package_supplier_map").select("id").eq("supplier_product_id", b.id).limit(1))[0];
      must(old ? await db.from("np_package_supplier_map").update({ package_id: b.package_id }).eq("id", old.id)
        : await db.from("np_package_supplier_map").insert({ supplier_product_id: b.id, package_id: b.package_id }));
    } else if (action === "check") {
      const p = (await melo("/profile")).data; // email dan webhook akun tidak diteruskan ke browser
      out = { tier: { name: p.tier?.name }, h2h_balance: p.h2h_balance, is_sandbox_mode: p.is_sandbox_mode };
    } else if (action === "balance") {
      const d = (await melo("/profile/balance")).data;
      out = { h2h_balance: d.h2h_balance, is_sandbox_mode: d.is_sandbox_mode };
      must(await db.from("np_supplier_balance_snapshots").insert({ supplier_id: await supplierId(db), balance: d.h2h_balance }));
    } else if (action === "sync") {
      out = await syncCatalog(db, b);
      if (out.done) await logMelo("melo_sync", "success", { total: out.total, lengkap: out.lengkap });
    } else throw new Error("Aksi tidak dikenal");
    if (!["stats", "report", "public_products", "host_list", "list", "check", "sku_summary", "sku_filters", "workspace", "meta_list", "price_list", "price_detail", "notif_list", "notif_read", "package_search", "referrals", "media", "classify", "logs"].includes(action) && out.done !== false)
      must(await db.from("np_admin_audit").insert({ admin_id: account.id, action, target_table: b.table ?? null, target_id: b.id ?? null, after_data: b.row ?? (action === "price" ? { selling_price: b.price, is_active: !!b.active } : action === "map" ? { package_id: b.package_id } : action === "bulk" ? { game_id: b.game_id, active: !!b.active } : null) }));
    return reply(out);
  } catch (e) {
    const message = (e as Error).message;
    if (["check", "balance", "sync"].includes(action) && !(e instanceof HttpError))
      await logMelo(action === "sync" ? "melo_sync" : "melo_" + action, "error", { message });
    return e instanceof HttpError ? reply({ error: message }, e.status, e.headers) : reply({ error: message }, 400);
  }
});
