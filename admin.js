// ikon garis bergaya Lucide, ditanam langsung agar tidak memuat library tambahan
const ICONS = {
  home:'<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  game:'<rect x="2" y="6" width="20" height="12" rx="4"/><path d="M6 12h4M8 10v4M15 13h.01M18 11h.01"/>',
  truck:'<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2M15 18H9M19 18h2a1 1 0 0 0 1-1v-4l-3.5-4.35A1.7 1.7 0 0 0 17.2 8H14"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  tag:'<path d="M12 2H4a2 2 0 0 0-2 2v8l9.3 9.3a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/><circle cx="7.5" cy="7.5" r="1"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  menu:'<path d="M4 6h16M4 12h16M4 18h16"/>', x:'<path d="M18 6 6 18M6 6l12 12"/>', down:'<path d="m6 9 6 6 6-6"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  out:'<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>'
};
const icon = n => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
// [judul kelompok, ikon, [kunci halaman, label, keterangan]]
const MENU = [
  ['Beranda', 'home', [['stats', 'Beranda']]],
  ['Produk Jualan', 'tag', [['work', 'Produk Jualan']]],
  ['Katalog', 'game', [['np_games', 'Game & Produk'], ['classify', 'Kategori & Gambar'], ['public', 'Lihat Katalog Publik']]],
  ['Harga', 'tag', [['np_price_rules', 'Aturan Harga'], ['analysis', 'Analisis Kompetitor'], ['notif', 'Notifikasi Harga']]],
  ['Laporan', 'tag', [['purchases', 'Laporan Pembelian'], ['sales', 'Laporan Penjualan']]],
  ['Referal', 'user', [['referral', 'Referal']]],
  ['Produk Publik', 'game', [['pubprod', 'Produk Publik']]],
  ['Registrasi Host', 'user', [['hosts', 'Registrasi Host']]],
  ['Pengaturan', 'user', [['np_suppliers', 'Supplier'], ['melo', 'Koneksi Melo'], ['logs', 'Log Aktivitas'], ['account', 'Akun Admin']]]
];
// halaman yang tidak punya tombol menu sendiri: [judul, menu induk]
const SUBPAGES = { np_game_products: ['Varian', 'np_games'], np_game_packages: ['Nominal', 'np_games'], np_game_categories: ['Daftar Kategori', 'classify'],
  meta: ['Tinjau Kategori SKU', 'work'], sku: ['Daftar SKU Supplier', 'work'], price: ['Harga Jual', 'work'] };
const TABS = [[['np_games', 'Game'], ['np_game_products', 'Varian'], ['np_game_packages', 'Nominal']], [['classify', 'Atur per produk'], ['np_game_categories', 'Daftar kategori']]];
const TITLES = { ...Object.fromEntries(MENU.flatMap(g => g[2].map(([k, label]) => [k, label]))), ...Object.fromEntries(Object.entries(SUBPAGES).map(([k, v]) => [k, v[0]])) };
const badge = (tone, text) => `<span class="bd ${tone}">${text}</span>`; // g berhasil, y perlu perhatian, r gagal, n netral
const num = v => typeof v === 'number' ? v.toLocaleString('id-ID') : esc(v);
const guide = (title, text, actions = []) => `<div class="empty"><h3>${title}</h3><p>${text}</p>${actions.map(([t, k]) => `<button class="chip" data-go="${k}">${t}</button>`).join(' ')}</div>`;
// konfirmasi bergaya sama dengan modal lain
function ask(text) {
  return new Promise(done => {
    const d = document.createElement('dialog');
    d.innerHTML = `<form method="dialog"><h3>Konfirmasi</h3><p>${esc(text)}</p><div class="actions"><button class="chip" value="">Batal</button><button class="btn" value="ok">Lanjutkan</button></div></form>`;
    document.body.append(d); d.onclose = () => { setTimeout(() => d.remove(), 400); done(d.returnValue === 'ok'); }; d.showModal();
  });
}
const LABELS = { icon:'Ikon kategori', name:'Nama', slug:'Slug (kosongkan untuk otomatis)', category_id:'Kategori', publisher:'Publisher', logo_url:'URL logo', banner_url:'URL banner', description:'Deskripsi', sort_order:'Urutan', game_id:'Game', product_type:'Tipe produk', game_product_id:'Produk', nominal_value:'Nilai nominal', nominal_unit:'Satuan', display_order:'Urutan', package_id:'Nominal tujuan', selling_price:'Harga khusus (Rp, kosongkan untuk ikut aturan)', target:'Berlaku untuk', fixed_margin:'Margin tetap (Rp)', margin_percent:'Markup dari modal (%)', min_margin:'Untung minimal (Rp)' };
const SOURCE = { item:'harga khusus', item_rumus:'rumus item', package:'aturan nominal', product:'aturan produk', game:'aturan game', category:'aturan kategori', supplier:'aturan supplier', all:'aturan global' };
// cakupan aturan harga sebagai satu pilihan "jenis:id"
async function targets() {
  const lists = [['category','Kategori','np_game_categories'],['game','Game','np_games'],['product','Produk','np_game_products'],['package','Nominal','np_game_packages'],['supplier','Supplier','np_suppliers']];
  const games = new Map((await listAll('np_games')).map(g => [g.id, g.name]));
  const all = await Promise.all(lists.map(async ([k, label, t]) => (k === 'package' ? await options('package_id') : await listAll(t)).map(x => ({ id: `${k}:${x.id}`, name: `${label}: ${k === 'product' ? games.get(x.game_id) + ', ' : ''}${x.name}` }))));
  return [{ id: 'all:', name: 'Semua produk' }, ...all.flat()];
}
const FIELDS = { np_games:'name slug category_id publisher logo_url banner_url description sort_order is_active', np_game_categories:'name slug icon description sort_order is_active',
  np_game_products:'game_id name slug product_type sort_order is_active', np_game_packages:'game_product_id name nominal_value nominal_unit display_order is_active', np_suppliers:'name is_active', np_price_rules:'name target fixed_margin margin_percent min_margin is_active' };
const FK = { category_id:'np_game_categories', game_id:'np_games', game_product_id:'np_game_products', package_id:'np_game_packages' };
let tab = 'stats';

// cookie sesi HttpOnly dikirim otomatis oleh browser; JavaScript tidak bisa membacanya
async function call(action, extra = {}) {
  let res;
  try { res = await fetch('/api/np-admin', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...extra }) }); }
  catch { throw new Error('Server admin tidak bisa dihubungi. Periksa koneksi Anda.'); }
  const body = await res.json().catch(() => null);
  if (res.ok && body !== null) return body;
  throw Object.assign(new Error(body?.error || `Server admin belum siap (HTTP ${res.status}${body?.message ? ': ' + body.message : ''}). Periksa deploy.`), { status: res.status, needLogin: res.status === 401 && !!body?.error });
}
// ambil semua halaman; berhenti bila server tidak memberi baris baru
async function listAll(table) {
  const all = new Map();
  for (;;) {
    const rows = await call('list', { table, offset: all.size }), before = all.size;
    rows.forEach(r => all.set(r.id, r));
    if (rows.length < 200 || all.size === before) return [...all.values()];
  }
}
async function options(key) {
  const rows = await listAll(FK[key]);
  if (key !== 'package_id') return rows;
  // nama nominal sering sama antar game, jadi sertakan nama game
  const [prods, games] = await Promise.all([listAll('np_game_products'), listAll('np_games')]);
  const byId = list => new Map(list.map(x => [x.id, x])), p = byId(prods), g = byId(games);
  return rows.map(r => ({ id: r.id, name: `${g.get(p.get(r.game_product_id)?.game_id)?.name ?? '?'}: ${r.name}` }));
}
function toast(t, bad) { const d = document.createElement('div'); d.className = bad ? 'toast bad' : 'toast'; d.role = bad ? 'alert' : 'status'; d.textContent = t; document.body.append(d); setTimeout(() => d.remove(), 4000); }
async function run(fn, btn) { if (btn) btn.disabled = true; try { await fn(); } catch (e) { toast(e.message, true); if (e.status === 401 && $('#adm')) npAdmin(); } finally { if (btn) btn.disabled = false; } }

async function modal(title, fields, row, save) {
  const inputs = await Promise.all(fields.map(async k => {
    const v = row[k] ?? '', label = LABELS[k] ?? k;
    if (k === 'is_active') return `<label><input type="checkbox" name="${k}" ${row[k] ? 'checked' : ''}> Aktif</label>`;
    if (FK[k] || k === 'target') { const o = k === 'target' ? await targets() : await options(k); return `<label>${label}<select name="${k}"><option value="">Pilih</option>${o.map(x => `<option value="${x.id}" ${String(x.id) === String(v) ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>`; }
    if (k === 'icon') return `<label>${label}<select name="icon"><option value="">Otomatis dari slug</option>${Object.entries(CAT_ICONS).map(([id, [t]]) => `<option value="${id}" ${id === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
    if (k === 'description') return `<label>${label}<textarea name="${k}">${esc(v)}</textarea></label>`;
    if (k.endsWith('_url')) return `<label>${label}<input name="${k}" value="${esc(v)}" data-url></label><div class="preview">${media([v], null, 'Pratinjau')}</div>`;
    return `<label>${label}<input name="${k}" value="${esc(v)}"></label>`;
  }));
  const d = document.createElement('dialog');
  d.innerHTML = `<form method="dialog"><h3>${title}</h3>${inputs.join('')}<p><button class="btn" value="ok">Simpan</button> <button class="chip" value="">Batal</button></p></form>`;
  document.body.append(d); d.showModal();
  d.querySelectorAll('[data-url]').forEach(i => i.onchange = () => i.parentElement.nextElementSibling.innerHTML = media([i.value], null, 'Pratinjau'));
  d.onclose = () => { setTimeout(() => d.remove(), 400); if (d.returnValue !== 'ok') return;
    const out = {}; for (const k of fields) { const el = d.querySelector(`[name="${k}"]`); out[k] = el.type === 'checkbox' ? el.checked : (el.value.trim() === '' ? (k.includes('order') ? 0 : null) : el.value.trim()); }
    run(async () => { await save(out); toast('Tersimpan'); draw(); }); };
}

// sinkron bertahap; menunggu bila Melo membatasi request. Berhenti bila tab Melo ditinggalkan.
async function syncAll() {
  const box = $('#out'), show = t => box.innerHTML = `<div class="card" role="status">${t}</div>`;
  let cursor, started, count = 0, baru = 0, harga = 0, idle = 0;
  for (;;) {
    if (!box.isConnected) return null;
    const r = await call('sync', { cursor, started });
    cursor = r.next_cursor; started = r.started; count += r.diambil; baru += r.baru; harga += r.harga_berubah;
    if (r.done) return { ...r, baru, harga_berubah: harga };
    idle = r.diambil ? 0 : idle + 1;
    if (idle > 5) throw new Error('Melo terus membatasi request. Coba lagi beberapa menit lagi.');
    const progress = `${count}${r.total_melo ? ' dari ' + r.total_melo : ''} SKU tersimpan`;
    for (let s = r.wait ? r.wait + 2 : 0; s > 0 && box.isConnected; s--) {
      show(`${progress}. Menunggu batas Melo, ${s} detik. Tetap di halaman ini.`);
      await new Promise(ok => setTimeout(ok, 1000));
    }
    show(`${progress}. Melanjutkan…`);
  }
}

// ---- Kelola SKU: cocokkan, harga, aktifkan, publikasikan dalam satu tampilan ----
const W = { q:'', supplier:'', game:'', category:'', status:'', offset:0 };
// satu label status dan satu langkah berikutnya per SKU
function rowState(r) {
  if (!r.available) return ['n', 'Tidak tersedia', null];
  if (!r.package_id && r.confidence !== 'cocok') return ['y', 'Perlu dicek', ['map', 'Pilih produk']];
  if (r.package_id && (r.status === 'noprice' || r.status === 'below')) return ['y', r.status === 'below' ? 'Harga di bawah modal' : 'Belum ada harga', ['price', 'Atur harga']];
  if (r.status === 'published' && !r.reasons?.length) return ['g', 'Dijual', ['off', 'Nonaktifkan']];
  return ['n', 'Belum dijual', ['sell', 'Jual']];
}
function statusCell(r, i) {
  const [tone, text, next] = rowState(r);
  return `${badge(tone, text)}${next ? `<button class="chip mini" data-i="${i}" data-a="${next[0]}">${next[1]}</button>` : ''}`;
}
const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
// SKU yang kategorinya boleh disetujui sekaligus: status otomatis atau sudah disetujui. "Perlu ditinjau" tidak ikut.
async function trustedIds(rows) {
  const ok = new Set();
  for (const brand of new Set(rows.map(r => r.game))) for (const status of ['auto', 'approved'])
    for (let offset = 0, total = 1; offset < total; offset += 50) {
      const res = await call('meta_list', { brand, status, offset }); total = res.total;
      res.rows.forEach(x => ok.add(x.supplier_product_id));
    }
  return ok;
}
async function sellPlan(picked) {
  const trusted = await trustedIds(picked), ready = [], skipped = {};
  for (const r of picked) {
    const why = !r.available ? 'tidak tersedia' : rowState(r)[1] === 'Dijual' ? 'sudah dijual' : !r.package_id && r.confidence !== 'cocok' ? 'produk perlu dicek' : !trusted.has(r.supplier_product_id) ? 'kategori perlu ditinjau'
      : r.package_id && (r.status === 'noprice' || r.status === 'below') ? 'harga belum benar' : '';
    if (why) skipped[why] = (skipped[why] ?? 0) + 1; else ready.push(r);
  }
  return { ready, skipped };
}
// urutan wajib server: petakan, setujui kategori, aktifkan, publikasikan
async function sellRun(ready) {
  const ids = ready.map(r => r.supplier_product_id), fresh = ready.filter(r => !r.package_id);
  if (fresh.length) await call('approve', { all: false, items: fresh.map(r => ({ id: r.supplier_product_id, key: r.match_key })) });
  for (const part of chunks(ids, 50)) await call('meta_set', { ids: part, category: '' });
  await call('state', { all: false, mode: 'activate', ids });
  const res = await call('state', { all: false, mode: 'publish', ids });
  return { sold: res.berhasil, failed: ids.length - res.berhasil };
}
const reasonText = o => Object.entries(o).map(([k, n]) => `${n} ${k}`).join(', ');
async function sell(picked) {
  toast('Memeriksa SKU…');
  const { ready, skipped } = await sellPlan(picked), note = reasonText(skipped);
  if (!ready.length) throw new Error(`Tidak ada yang bisa dijual: ${note}`);
  if (!(await ask(`Jual ${ready.length} SKU? Produknya akan tampil di katalog publik.${note ? ` Dilewati: ${note}.` : ''}`))) return false;
  const { sold, failed } = await sellRun(ready);
  toast(`${sold} SKU dijual${failed ? `, ${failed} belum (cek harga jualnya)` : ''}${note ? `. Dilewati: ${note}` : ''}`);
  return true;
}
const FILTERS = [['Pemetaan', [['unmapped','Belum dipetakan'], ['mapped','Sudah dipetakan'], ['match','Saran cocok'], ['check','Saran perlu dicek']]],
  ['Harga', [['noprice','Harga belum diatur'], ['below','Di bawah modal']]],
  ['Publikasi', [['ready','Siap ditampilkan'], ['published','Sudah tampil di katalog']]],
  ['Ketersediaan', [['unavailable','Tidak tersedia']]]];

async function globalRule() {
  const old = (await listAll('np_price_rules')).find(r => r.applies_to === 'all' && r.is_active);
  modal('Aturan harga global (aturan yang lebih khusus dan harga per SKU tetap didahulukan)', ['margin_percent', 'fixed_margin', 'min_margin'], old ?? {},
    v => call('save', { table: 'np_price_rules', id: old?.id, row: { name: old?.name ?? 'Aturan global', target: 'all:', is_active: true, ...v } }));
}
// pilih nominal tujuan lewat pencarian di server
function mapDialog(r, done) {
  const d = document.createElement('dialog');
  d.innerHTML = `<h3>Petakan ${esc(r.supplier_sku)}</h3><p>${esc(r.game)}: ${esc(r.name)}</p><input type="search" aria-label="Cari nominal" placeholder="Game dan nominal, lalu Enter"><select size="8" aria-label="Nominal"></select><p><button class="btn">Simpan</button> <button class="chip">Batal</button></p>`;
  document.body.append(d); d.showModal(); d.onclose = () => setTimeout(() => d.remove(), 400);
  const q = d.querySelector('input'), list = d.querySelector('select'), [ok, cancel] = d.querySelectorAll('button');
  const find = () => run(async () => { list.innerHTML = (await call('package_search', { q: q.value })).map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('') || '<option value="">Tidak ada nominal yang cocok</option>'; });
  q.value = r.game; q.onkeydown = e => { if (e.key === 'Enter') find(); }; find();
  cancel.onclick = () => d.close();
  ok.onclick = () => run(async () => { if (!list.value) throw new Error('Pilih nominal dulu'); await call('map', { id: r.supplier_product_id, package_id: list.value }); d.close(); toast('Mapping disimpan'); await done(); }, ok);
}

async function analysisPage(box) {
  const rp = v => v == null ? '—' : (v < 0 ? '−Rp' : 'Rp') + num(Math.abs(+v));
  const when = v => v ? new Date(v).toLocaleString('id-ID') : '—';
  box.innerHTML = `<div class="actions"><input name="q" placeholder="Game atau produk"><select name="supplier"><option value="">Semua supplier</option></select>
    <select name="filter"><option value="">Semua produk</option><option value="review">Harga jual perlu ditinjau</option><option value="up">Modal terakhir naik</option><option value="down">Modal terakhir turun</option><option value="single">Belum ada pembanding</option></select></div>
    <div id="sup"></div><div id="list"></div><div class="actions"><button class="chip" id="prev">Sebelumnya</button><button class="chip" id="next">Berikutnya</button></div><div id="detail"></div>`;
  const $ = s => box.querySelector(s); let offset = 0, seq = 0, opened = 0, rows = [];
  const load = async () => {
    const mine = ++seq; $('#list').textContent = 'Memuat…';
    try {
      const r = await call('price_list', { ...Object.fromEntries([...box.querySelectorAll('[name=q],[name=supplier],[name=filter]')].map(e => [e.name, e.value.trim()])), offset });
      if (mine !== seq) return;
      rows = r.rows;
      const sel = $('[name=supplier]');
      if (sel.length === 1) r.suppliers.forEach(s => sel.add(new Option(s.name, s.name)));
      $('#sup').innerHTML = r.suppliers.map(s => `<p><small>${esc(s.name)}: ${num(s.found)} SKU, ${num(s.available)} tersedia, ${num(s.noprice)} tanpa harga. Sinkron terakhir ${when(s.synced)}.</small></p>`).join('') + '<p><small>24×7: belum terintegrasi.</small></p>';
      $('#prev').disabled = !offset; $('#next').disabled = offset + 30 >= r.total;
      $('#list').innerHTML = rows.map((x, i) => `<button class="chip" data-i="${i}" style="display:block;width:100%;text-align:left;margin:6px 0;border-radius:12px;height:auto">${esc(x.title)}<br><small>Modal ${rp(x.cost)}, jual ${rp(x.sell)}, ${x.suppliers} supplier berharga</small></button>`).join('') || 'Tidak ada produk terpetakan untuk filter ini.';
    } catch (e) { if (mine === seq) $('#list').textContent = 'Gagal memuat: ' + e.message; }
  };
  const open = async (x, note = '') => {
    const mine = ++opened, d = $('#detail'); d.textContent = 'Memuat…';
    try {
      const r = await call('price_detail', { package_id: x.package_id }); if (mine !== opened) return;
      d.innerHTML = `<h2>${esc(x.title)}</h2><p role="status" id="msg">${esc(note)}</p>
        <div style="overflow-x:auto"><table><tr><th>Supplier</th><th>SKU</th><th>Modal</th><th>Status</th><th>Sumber dan waktu</th></tr>
        ${r.offers.map(o => `<tr><td>${esc(o.supplier)}</td><td>${esc(o.sku || '—')}${o.name ? `<br><small>${esc(o.name)}</small>` : ''}</td><td>${o.cost == null ? 'Harga belum tersedia' : rp(o.cost)}</td><td>${o.available ? 'Tersedia' : 'Tidak tersedia'}</td><td>${esc(o.source)}<br><small>${when(o.updated_at)}</small></td></tr>`).join('')}</table></div>
        <p>Modal utama ${rp(x.cost)}. Termurah ${rp(x.lo)}, tertinggi ${rp(x.hi)}, selisih ${x.lo == null ? '—' : rp(x.hi - x.lo)}.<br>Harga jual saat ini ${rp(x.sell)}.</p>
        ${x.cost == null ? '<p>Belum ada SKU API yang dipetakan, jadi harga jual tidak bisa disimpan.</p>' : `<h3>Simulasi harga jual</h3>
        <div class="actions">${[10000, 20000, 30000].map(v => `<button class="chip" data-add="${v}">+${rp(v)}</button>`).join('')}${[5, 10].map(v => `<button class="chip" data-add="${Math.ceil(x.cost * v / 100)}">+${v}%</button>`).join('')}</div>
        <div class="actions"><input id="sell" type="number" placeholder="Harga jual"><input id="rpm" type="number" placeholder="Target margin Rp"><input id="pct" type="number" placeholder="Target margin %"></div>
        <p id="sim"></p><p><small>Ini simulasi dari modal supplier utama, bukan jaminan harga pasar.</small></p><button class="chip" id="save">Simpan harga jual</button>`}
        <h3>Tambah harga pembanding</h3><div class="actions"><input id="s_name" placeholder="Nama supplier"><input id="s_sku" placeholder="SKU (opsional)"><input id="s_cost" type="number" placeholder="Harga modal (boleh kosong)"><input id="s_src" placeholder="Sumber data"><label><input id="s_ok" type="checkbox" checked> Tersedia</label><label><input id="s_same" type="checkbox"> Game, nominal, wilayah, dan jenis sama</label><button class="chip" id="add">Simpan pembanding</button></div>
        <h3>Riwayat</h3>${r.history.map(h => `<p><small>${when(h.at)}, ${esc(h.label)}: ${rp(h.price)}</small></p>`).join('') || '<p>Belum ada riwayat.</p>'}`;
      const q = s => d.querySelector(s);
      const sim = v => { q('#sim').textContent = v > 0 ? `Jual ${rp(v)}, margin ${rp(v - x.cost)} (${((v - x.cost) / x.cost * 100).toFixed(2).replace('.', ',')}%)` : ''; };
      const set = v => { q('#sell').value = v; sim(v); };
      if (x.cost != null) {
        set(x.sell > 0 ? +x.sell : '');
        d.querySelectorAll('[data-add]').forEach(b => b.onclick = () => set(+x.cost + +b.dataset.add));
        q('#sell').oninput = e => sim(+e.target.value);
        q('#rpm').oninput = e => set(e.target.value === '' ? '' : +x.cost + Math.round(+e.target.value));
        q('#pct').oninput = e => set(e.target.value === '' ? '' : Math.ceil(x.cost * (100 + +e.target.value) / 100));
        q('#save').onclick = async () => {
          const v = +q('#sell').value;
          if (!(v > 0)) { q('#msg').textContent = 'Isi harga jual dulu.'; return; }
          try { await call('price', { id: x.supplier_product_id, price: String(v), active: x.is_active }); x.sell = v; await load(); await open(x, 'Harga jual disimpan.'); }
          catch (e) { q('#msg').textContent = e.message; }
        };
      }
      q('#add').onclick = async () => {
        if (!q('#s_same').checked) { q('#msg').textContent = 'Pastikan dan centang bahwa spesifikasinya sama.'; return; }
        try {
          await call('quote_add', { package_id: x.package_id, supplier_name: q('#s_name').value, sku: q('#s_sku').value, cost: q('#s_cost').value, source: q('#s_src').value, available: q('#s_ok').checked });
          await load(); await open(rows.find(y => y.package_id === x.package_id) || x, 'Pembanding disimpan.');
        } catch (e) { q('#msg').textContent = e.message; }
      };
      d.scrollIntoView();
    } catch (e) { if (mine === opened) d.textContent = 'Gagal memuat: ' + e.message; }
  };
  box.querySelectorAll('[name]').forEach(e => e.onchange = () => { offset = 0; load(); });
  $('#prev').onclick = () => { offset -= 30; load(); };
  $('#next').onclick = () => { offset += 30; load(); };
  $('#list').onclick = e => { const b = e.target.closest('[data-i]'); if (b) open(rows[b.dataset.i]); };
  await load();
}

async function notifPage(box) {
  const { suppliers } = await call('sku_filters');
  const rp = v => v == null ? '—' : (v < 0 ? '−Rp' : 'Rp') + num(Math.abs(+v));
  const STATUS = { safe: 'Margin aman', review: 'Margin perlu ditinjau', loss: 'Rugi: harga jual di bawah modal', noprice: 'Belum ada harga jual' };
  box.innerHTML = `<p id="sum"></p><div class="actions"><input name="q" placeholder="Produk atau SKU">
    <select name="type"><option value="">Naik dan turun</option><option value="up">Harga naik</option><option value="down">Harga turun</option></select>
    <select name="read"><option value="">Semua riwayat</option><option value="unread">Belum dibaca</option><option value="read">Sudah dibaca</option></select>
    <select name="supplier"><option value="">Semua supplier</option>${suppliers.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select>
    <button class="chip" id="allread">Tandai semua dibaca</button></div><p id="msg" role="status"></p><div id="list"></div>
    <div class="actions"><button class="chip" id="prev">Sebelumnya</button><button class="chip" id="next">Berikutnya</button></div>`;
  const $ = s => box.querySelector(s); let offset = 0, seq = 0, rows = [];
  const load = async () => {
    const mine = ++seq; $('#list').textContent = 'Memuat…';
    try {
      const r = await call('notif_list', { ...Object.fromEntries([...box.querySelectorAll('[name]')].map(e => [e.name, e.value.trim()])), offset });
      if (mine !== seq) return;
      rows = r.rows; const s = r.summary;
      $('#sum').textContent = `Total perubahan: ${s.total}. Naik: ${s.up}. Turun: ${s.down}. Belum dibaca: ${s.unread}. Produk margin rendah: ${s.review}.`;
      $('#prev').disabled = !offset; $('#next').disabled = offset + 30 >= r.total;
      $('#list').innerHTML = rows.map((x, i) => `<article data-i="${i}" style="border:1px solid var(--line);border-left:4px solid ${x.kind === 'up' ? '#d92d20' : '#079455'};border-radius:12px;background:var(--surface);padding:14px;margin:10px 0">
        <b style="color:${x.kind === 'up' ? '#b42318' : '#067647'}">${x.kind === 'up' ? 'Harga naik' : 'Harga turun'}</b> <small>${x.read_at ? 'Sudah dibaca' : 'Belum dibaca'}</small>
        <p><b>${esc(x.name)}</b><br><small>SKU ${esc(x.sku)}, ${esc(x.supplier)}, ${esc(new Date(x.created_at).toLocaleString('id-ID'))}</small></p>
        <p>Modal ${rp(x.old_cost)} menjadi <b>${rp(x.new_cost)}</b>, selisih ${x.diff > 0 ? '+' : ''}${rp(x.diff)} (${x.diff > 0 ? '+' : ''}${esc(String(x.pct).replace('.', ','))}%)</p>
        <details><summary>Detail dan harga jual</summary><p>Harga jual aktif: ${rp(x.sell)}<br>Margin sebelumnya: ${rp(x.margin_before)}<br>Margin sekarang: ${rp(x.margin_now)}<br>Batas minimum: ${rp(x.min_margin)}</p>
          <div class="actions"><input type="number" min="1" placeholder="Harga jual baru"><button class="chip" data-act="price">Simpan harga jual</button><button class="chip" data-act="history">Riwayat SKU ini</button></div></details>
        <p><b style="color:${x.margin_status === 'safe' ? '#067647' : '#b42318'}">${STATUS[x.margin_status]}</b></p>
        ${x.read_at ? '' : '<button class="chip" data-act="read">Tandai sudah ditinjau</button>'}</article>`).join('') || 'Belum ada perubahan harga untuk filter ini.';
    } catch (e) { if (mine === seq) $('#list').textContent = 'Gagal memuat: ' + e.message; }
  };
  const run = async (fn, ok) => { try { await fn(); await load(); $('#msg').textContent = ok; } catch (e) { $('#msg').textContent = e.message; } };
  box.querySelectorAll('[name]').forEach(e => e.onchange = () => { offset = 0; load(); });
  $('#prev').onclick = () => { offset -= 30; load(); };
  $('#next').onclick = () => { offset += 30; load(); };
  $('#allread').onclick = () => run(() => call('notif_read', { all: true }), 'Semua ditandai dibaca.');
  $('#list').onclick = e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const card = b.closest('article'), x = rows[card.dataset.i];
    if (b.dataset.act === 'history') { $('[name=q]').value = x.sku; $('[name=read]').value = ''; offset = 0; load(); }
    else if (b.dataset.act === 'read') run(() => call('notif_read', { id: x.id }), 'Ditandai sudah ditinjau.');
    else {
      const price = card.querySelector('input').value;
      if (!price) { $('#msg').textContent = 'Isi harga jual baru dulu.'; return; }
      run(() => call('price', { id: x.supplier_product_id, price, active: !!x.is_active }), `Harga jual ${x.sku} disimpan.`);
    }
  };
  await load();
}

async function metaPage(box) {
  const CATS = { game: 'Game', pulsa_data: 'Pulsa & Data', gift_card: 'Gift Card', ewallet: 'E-Wallet', pln: 'PLN', sosmed: 'Sosial Media', langganan: 'Langganan Digital', lainnya: 'Lainnya' };
  const opts = o => Object.entries(o).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  const { suppliers } = await call('sku_filters');
  box.innerHTML = `<div class="actions"><input name="q" placeholder="Cari nama / SKU"><input name="brand" placeholder="Brand (nama persis)">
    <select name="category"><option value="">Semua kategori</option>${opts(CATS)}</select>
    <select name="status"><option value="">Semua status</option>${opts({ review: 'Perlu ditinjau', auto: 'Otomatis', approved: 'Disetujui' })}</select>
    <select name="supplier"><option value="">Semua supplier</option>${suppliers.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select></div>
    <div class="actions"><label><input type="checkbox" id="all"> Pilih halaman ini</label><select id="to"><option value="">Kategori tetap</option>${opts(CATS)}</select>
    <button class="chip" id="ok">Setujui terpilih</button><span style="display:flex;flex-wrap:nowrap;align-items:center;gap:.5rem;white-space:nowrap"><button class="chip" id="prev" aria-label="Halaman sebelumnya">‹</button><span id="info"></span><button class="chip" id="next" aria-label="Halaman berikutnya">›</button></span></div><div id="list"></div>`;
  const $ = s => box.querySelector(s); let offset = 0, seq = 0;
  const load = async () => {
    const mine = ++seq, f = Object.fromEntries([...box.querySelectorAll('[name]')].map(e => [e.name, e.value.trim()]));
    $('#list').textContent = 'Memuat…'; $('#all').checked = false;
    try {
      const r = await call('meta_list', { ...f, offset }); if (mine !== seq) return;
      // setelah disetujui dengan filter status, halaman terakhir bisa kosong: mundur ke halaman yang ada
      if (offset && offset >= r.total) { offset = Math.max(0, Math.ceil(r.total / 50) - 1) * 50; return load(); }
      $('#info').textContent = `${r.total ? offset + 1 : 0}–${offset + r.rows.length} dari ${num(r.total)}`;
      $('#prev').disabled = !offset; $('#next').disabled = offset + 50 >= r.total;
      $('#list').innerHTML = r.rows.map(x => `<label style="display:flex;gap:.6rem;align-items:center;padding:.5rem 0">
        <input type="checkbox" value="${esc(x.supplier_product_id)}">
        ${x.thumbnail_url ? `<img src="${esc(x.thumbnail_url)}" width="40" height="40" loading="lazy" alt="">` : `<span style="width:40px">—</span>`}
        <span><b>${esc(x.name)}</b><br><small>${esc(x.brand)} · ${esc(x.sku)} · ${esc(x.supplier)} · Rp${num(+x.cost)} · ${CATS[x.category]} · ${x.status === 'review' ? 'perlu ditinjau' : x.status === 'auto' ? 'otomatis' : 'disetujui'}</small></span></label>`).join('') || 'Tidak ada SKU.';
    } catch (e) { if (mine === seq) $('#list').textContent = e.message; }
  };
  box.querySelectorAll('[name]').forEach(e => e.onchange = () => { offset = 0; load(); });
  $('#prev').onclick = () => { offset -= 50; load(); };
  $('#next').onclick = () => { offset += 50; load(); };
  $('#all').onchange = e => $('#list').querySelectorAll('input').forEach(i => i.checked = e.target.checked);
  $('#ok').onclick = async () => {
    try { await call('meta_set', { ids: [...$('#list').querySelectorAll('input:checked')].map(i => i.value), category: $('#to').value }); await load(); }
    catch (e) { $('#info').textContent = e.message; }
  };
  await load();
}

// "BIGO LIVE (US and EU)", "Bigo Live Gift Card", "Bigo Live" -> satu keluarga brand
const family = g => String(g).replace(/\(.*?\)/g, ' ').replace(/\b(gift card|douyin)\b/gi, ' ').replace(/\s+-\s.*$/, '').replace(/\s+/g, ' ').trim() || String(g);
function groupByBrand(rows) {
  const groups = new Map();
  rows.forEach((r, i) => {
    const name = family(r.game), key = name.toLowerCase(), g = groups.get(key) ?? { name, items: [] };
    if (g.name === g.name.toUpperCase() && name !== name.toUpperCase()) g.name = name;
    g.items.push({ r, i }); groups.set(key, g);
  });
  return [...groups.values()];
}
// nama yang diawali ketikan tampil lebih dulu, lalu yang mengandungnya
function matchGames(games, q) {
  const t = q.trim().toLowerCase(), head = [], rest = [];
  for (const g of games) { const n = g.toLowerCase(); if (n.startsWith(t)) head.push(g); else if (n.includes(t)) rest.push(g); }
  return head.concat(rest);
}

async function workspace(box) {
  const f = await call('sku_filters'); if (tab !== 'work' || !box.isConnected) return;
  const opts = (list, sel, all) => `<option value="">${all}</option>` + list.map(([v, t]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(t)}</option>`).join('');
  const $ = s => box.querySelector(s); // hanya elemen halaman ini, respons lama tidak menimpa halaman baru
  box.innerHTML = `<div class="stats" id="sum"></div>
    <div class="actions"><button class="chip" id="s1">Sinkron dari Melo</button><button class="chip" data-go="meta">Tinjau kategori SKU</button></div>
    <div id="out"></div>
    <form class="filters panel" id="flt"><input type="search" name="q" value="${esc(W.q)}" placeholder="Cari SKU, produk, atau game" aria-label="Cari SKU">
      <details><summary>Filter lain</summary><select name="status" aria-label="Status"><option value="">Semua status</option>${FILTERS.map(([g, list]) => `<optgroup label="${g}">${list.map(([v, t]) => `<option value="${v}" ${v === W.status ? 'selected' : ''}>${t}</option>`).join('')}</optgroup>`).join('')}</select>
      <select name="supplier" aria-label="Supplier">${opts(f.suppliers.map(s => [s.id, s.name]), W.supplier, 'Semua supplier')}</select>
      <div id="gbox"><input type="search" id="gq" value="${esc(W.game)}" placeholder="Semua game / operator (ketik untuk cari)" aria-label="Cari game atau operator" autocomplete="off" style="width:100%">
        <input type="hidden" name="game" value="${esc(W.game)}">
        <div id="glist" hidden style="max-height:260px;overflow-y:auto;margin-top:4px;border:1px solid var(--line);border-radius:12px;background:var(--surface)"></div></div>
      <select name="category" aria-label="Kategori supplier">${opts(f.categories.map(c => [c, c]), W.category, 'Semua kategori')}</select></details>
      <button class="btn">Cari</button></form>
    <div class="bulk panel"><label><input type="checkbox" id="all"> Semua hasil filter <small>pilih satu game, maks. 1.000</small></label>
      <div class="actions"><button class="chip" id="s3">Atur harga</button><button class="btn" data-b="sell">Jual</button><button class="chip" data-b="deactivate">Nonaktifkan</button></div></div>
    <div id="rows"></div><div class="pager"><button class="chip" id="prev">Sebelumnya</button><span id="pos"></span><button class="chip" id="next">Berikutnya</button></div>`;
  let rows = [], total = 0, seq = 0;
  const summary = async () => {
    const s = await call('sku_summary');
    $('#sum').innerHTML = [['unmapped','Belum dipetakan','y'],['mapped','Sudah dipetakan','g'],['noprice','Harga belum diatur','y'],['ready','Siap ditampilkan','y'],['published','Sudah tampil di katalog','g']]
      .map(([k, t, c]) => `<button class="stat ${s[k] ? c : 'n'}" data-s="${k}"><span>${t}</span><strong>${num(s[k])}</strong></button>`).join('') + `<p class="note">Dari ${num(s.available)} SKU tersedia (${num(s.total)} total)${s.below ? `, ${num(s.below)} di bawah modal` : ''}.</p>`;
    bindStatus($('#sum'));
  };
  const load = async () => {
    const mine = ++seq; $('#rows').innerHTML = '<div class="sk"></div>';
    let r;
    try { r = await call('workspace', W); }
    catch (e) { if (mine === seq) $('#rows').innerHTML = empty(esc(e.message)); throw e; }
    if (mine !== seq || !box.isConnected) return;
    if (!r.rows.length && W.offset) { W.offset = Math.max(0, W.offset - 50); return load(); }
    rows = r.rows; total = r.total;
    const filtered = W.q || W.supplier || W.game || W.category || W.status;
    $('#pos').textContent = total ? `${W.offset + 1}–${W.offset + rows.length} dari ${total.toLocaleString('id-ID')}` : '0 SKU';
    $('#prev').disabled = !W.offset; $('#next').disabled = W.offset + rows.length >= total;
    $('#rows').innerHTML = !rows.length ? (filtered ? guide('Tidak ada SKU yang cocok', 'Ubah kata pencarian atau filter.', [['Tampilkan semua SKU', 'work']]) : guide('Belum ada SKU supplier', 'Sinkronkan katalog dari Melo untuk mengisi daftar ini.', [['Buka sinkronisasi', 'melo']])) : `<div class="tbl work"><table><thead><tr><th><input type="checkbox" id="page" aria-label="Pilih semua di halaman ini"></th><th>Produk</th><th>Harga</th><th>Status</th></tr></thead>${groupByBrand(rows).map(g => `<tbody>
      <tr><td colspan="4" style="background:var(--soft)"><div style="display:flex;gap:10px;align-items:center">
        <input type="checkbox" data-grp aria-label="Pilih semua ${esc(g.name)} di halaman ini">
        <button type="button" data-fold aria-expanded="true" style="flex:1;min-height:44px;border:0;background:none;color:inherit;text-align:left"><b>▾ ${esc(g.name)}</b><br><small>${g.items.length} SKU di halaman ini</small></button></div></td></tr>${g.items.map(({ r, i }) => {
      const mapped = !!r.package_id, price = r.effective_price;
      return `<tr><td><input type="checkbox" data-c="${i}" aria-label="Pilih ${esc(r.supplier_sku)}"></td>
        <td data-l="Produk"><div class="prod"><span class="thumb" data-m="${esc(r.supplier_product_id)}">${media([], null)}</span><div><b>${esc(r.name)}</b><small>${esc(r.game)} · modal ${rp(r.supplier_cost)}</small>
          <details><summary>Detail</summary><small>Kode: ${esc(r.supplier_sku)} (${esc(r.supplier_name)})</small><small>Masuk ke: ${esc(r.package_label ?? (r.s_game ? `${r.s_game} / ${r.s_product} / ${r.s_nominal}` : '-'))}</small>${mapped ? '' : `<small>${esc(r.reason ?? '')}</small>`}${r.reasons?.length ? `<small>${esc(r.reasons.join(' · '))}</small>` : ''}
          <button class="chip mini" data-i="${i}" data-a="map">${mapped ? 'Ubah produk' : 'Pilih manual'}</button> <button class="chip mini" data-i="${i}" data-a="price">Ubah harga</button></details></div></div></td>
        <td data-l="Harga">${price == null ? '-' : rp(price)}<small>${r.margin == null ? 'belum diatur' : `untung ${rp(r.margin)}`}</small></td>
        <td data-l="Status">${statusCell(r, i)}</td></tr>`;
    }).join('')}</tbody>`).join('')}</table></div>`;
    showMedia($('#rows'), rows.map(r => r.supplier_product_id));
    if ($('#page')) $('#page').onchange = e => $('#rows').querySelectorAll('[data-c],[data-grp]').forEach(c => c.checked = e.target.checked);
    $('#rows').querySelectorAll('[data-grp]').forEach(h => h.onchange = () => h.closest('tbody').querySelectorAll('[data-c]').forEach(c => c.checked = h.checked));
    $('#rows').querySelectorAll('[data-fold]').forEach(b => b.onclick = () => {
      const open = b.getAttribute('aria-expanded') !== 'true', [head, ...items] = b.closest('tbody').rows;
      items.forEach(tr => tr.style.display = open ? '' : 'none'); b.setAttribute('aria-expanded', open);
      b.querySelector('b').textContent = b.querySelector('b').textContent.replace(/^./, open ? '▾' : '▸');
    });
    $('#rows').querySelectorAll('[data-a]').forEach(b => b.onclick = () => run(async () => {
      const r = rows[b.dataset.i];
      if (b.dataset.a === 'map') return mapDialog(r, refresh);
      if (b.dataset.a === 'sell') { if (await sell([r])) await refresh(); return; }
      if (b.dataset.a === 'off') { if (await ask(`Nonaktifkan ${r.name}? SKU hilang dari katalog.`)) { await call('state', { all: false, mode: 'deactivate', ids: [r.supplier_product_id] }); await refresh(); } return; }
      modal(`Harga ${esc(r.supplier_sku)}, modal ${rp(r.supplier_cost)}`, ['selling_price'], { selling_price: r.custom_price }, v => call('price', { id: r.supplier_product_id, price: v.selling_price ?? '', active: r.is_active }));
    }, b));
  };
  const refresh = () => Promise.all([summary(), load()]);
  const bindStatus = el => el.querySelectorAll('[data-s]').forEach(b => b.onclick = () => run(() => { W.status = b.dataset.s; W.offset = 0; $('#flt [name=status]').value = W.status; mark(); return load(); }));
  $('#s1').onclick = e => run(async () => {
    if (!(await ask('Sinkronkan katalog dari Melo? Harga jual dan mapping tidak diubah.'))) return;
    const r = await syncAll(); if (!r) return;
    $('#out').innerHTML = `<div class="card">${r.total} SKU disinkronkan, ${r.baru} baru, ${r.harga_berubah} modal berubah${r.lengkap ? '' : '. Katalog tidak utuh, ulangi sinkron'}.</div>`;
    await refresh();
  }, e.target);
  $('#s3').onclick = () => run(globalRule);
  const gq = $('#gq'), glist = $('#glist'), hidden = $('#flt [name=game]');
  const suggest = () => {
    // saat baru diketuk dan isinya masih pilihan lama, tampilkan seluruh daftar
    const found = matchGames(f.games, gq.value === hidden.value ? '' : gq.value), top = found.slice(0, 50);
    const item = (value, text) => `<button type="button" data-g="${esc(value)}" style="display:block;width:100%;min-height:44px;padding:8px 14px;border:0;border-bottom:1px solid var(--line);background:none;color:inherit;text-align:left">${esc(text)}</button>`;
    glist.innerHTML = item('', 'Semua game / operator') + top.map(g => item(g, g)).join('')
      + (!found.length ? '<small style="display:block;padding:10px 14px">Tidak ada game yang cocok</small>' : found.length > top.length ? `<small style="display:block;padding:10px 14px">${found.length - top.length} lainnya, ketik lebih banyak</small>` : '');
    glist.hidden = false;
  };
  const choose = value => { gq.value = hidden.value = value; glist.hidden = true; gq.blur(); $('#flt').requestSubmit(); };
  gq.onfocus = () => { gq.select(); suggest(); };
  gq.oninput = () => { if (!gq.value && hidden.value) return choose(''); suggest(); };
  gq.onblur = () => { glist.hidden = true; };
  gq.onkeydown = e => {
    if (e.key === 'Escape') glist.hidden = true;
    if (e.key !== 'Enter') return;
    e.preventDefault(); const first = gq.value.trim() ? matchGames(f.games, gq.value)[0] : '';
    if (first !== undefined) choose(first);
  };
  glist.onpointerdown = glist.onmousedown = e => e.preventDefault(); // kotak cari tetap fokus saat daftar digeser/diketuk
  glist.onclick = e => { const b = e.target.closest('[data-g]'); if (b) choose(b.dataset.g); };
  $('#flt').onsubmit = e => { e.preventDefault();
    const typed = gq.value.trim().toLowerCase(), exact = f.games.find(g => g.toLowerCase() === typed);
    if (typed && !exact) { gq.focus(); toast('Pilih game dari daftar yang muncul', true); return; }
    gq.value = hidden.value = exact ?? ''; glist.hidden = true; Object.assign(W, Object.fromEntries(new FormData(e.target)), { offset: 0 }); mark(); run(load); };
  box.querySelectorAll('#flt select').forEach(s => s.onchange = () => $('#flt').requestSubmit());
  $('#prev').onclick = () => { W.offset = Math.max(0, W.offset - 50); run(load); };
  $('#next').onclick = () => { W.offset += 50; run(load); };
  box.querySelectorAll('[data-b]').forEach(b => b.onclick = () => run(async () => {
    const act = b.dataset.b, all = $('#all').checked;
    let picked = [...$('#rows').querySelectorAll('[data-c]:checked')].map(c => rows[c.dataset.c]);
    if (all && !W.game) throw new Error('Pilih satu game di filter dulu');
    if (!all && !picked.length) throw new Error('Centang SKU dulu');
    if (all && act === 'sell') {
      picked = [];
      for (let offset = 0, max = 1; offset < max; offset += 50) {
        const r = await call('workspace', { ...W, offset }); picked.push(...r.rows); max = Math.min(r.total, 1000);
      }
    }
    if (act === 'sell') { if (await sell(picked)) { $('#all').checked = false; await refresh(); } return; }
    if (!(await ask(`Nonaktifkan ${all ? `semua hasil filter game ${W.game}` : `${picked.length} SKU yang dicentang`}? SKU hilang dari katalog.`))) return;
    const res = await call('state', { ...W, all, mode: 'deactivate', ids: picked.map(r => r.supplier_product_id) });
    toast(`${res.berhasil} SKU dinonaktifkan, ${res.dilewati} dilewati`); $('#all').checked = false; await refresh();
  }, b));
  await refresh();
}

// pencarian pintar: urutan kata bebas, singkatan (ml, ff), angka tanpa titik, salah ketik 1 huruf
function cocok(teks, cari) {
  const rapi = t => String(t).toLowerCase().replace(/(\d)[.,](?=\d{3})/g, '$1').match(/[a-z]+|\d+/g) || [];
  const kata = rapi(teks), singkat = kata.filter(k => !/\d/.test(k)).map(k => k[0]).join('');
  const mirip = (a, b) => {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
  };
  return rapi(cari).every(q => kata.join('').includes(q) || (q.length > 1 && singkat.includes(q)) || (q.length > 3 && !/\d/.test(q) && kata.some(k => mirip(q, k))));
}
const kolomCari = '<input type="search" data-cari placeholder="Cari: ml 86, free fire, diamond" aria-label="Cari produk" style="width:100%;padding:12px 14px;margin:12px 0;border:1px solid var(--line);border-radius:12px;font:inherit">';

async function reportPage(box, kind, to = new Date().toLocaleDateString('sv-SE'), from = new Date(Date.now() - 90 * 864e5).toLocaleDateString('sv-SE')) {
  const stock = kind === 'pubprod';
  let rows;
  try { rows = await call(stock ? 'public_products' : 'report', stock ? {} : { from, to }); }
  catch (e) { if (box.isConnected) box.innerHTML = `<p><strong>Laporan gagal dimuat:</strong> ${esc(e.message)}</p>`; throw e; }
  if (!box.isConnected) return;
  const rp = v => v == null ? '-' : 'Rp' + Number(v).toLocaleString('id-ID');
  const hasil = d => d == null ? 'Modal belum ada' : d > 0 ? `Untung ${rp(d)}` : d < 0 ? `Rugi ${rp(-d)}` : 'Impas';
  const list = rows.map(r => ({ ...r, diff: r.cost == null ? null : Number(r.price) - Number(r.cost) }));
  const sum = (a, f) => a.reduce((t, r) => t + Number(f(r)), 0);
  const known = list.filter(r => r.cost != null);
  const total = stock
    ? `${list.length} produk, ${known.filter(r => r.diff > 0).length} untung, ${known.filter(r => r.diff < 0).length} rugi`
    : kind === 'purchases'
      ? `${list.length} transaksi, total pembelian ${rp(sum(known, r => r.cost))}`
      : `${list.length} transaksi, total penjualan ${rp(sum(list, r => r.price))}, ${hasil(sum(known, r => r.diff))}`;
  const head = stock ? ['Game', 'Nominal', 'Harga jual', 'Harga beli', 'Hasil']
    : kind === 'purchases' ? ['Tanggal', 'Game', 'Nominal', 'Harga beli']
    : ['Tanggal', 'Game', 'Nominal', 'Harga jual', 'Harga beli', 'Hasil'];
  const cells = r => {
    const name = [esc(r.game ?? '-'), esc(r.nominal ?? '-')];
    const money = [rp(r.price), rp(r.cost), hasil(r.diff)];
    if (stock) return [...name, ...money];
    const date = new Date(r.created_at).toLocaleDateString('id-ID');
    return kind === 'purchases' ? [date, ...name, rp(r.cost)] : [date, ...name, ...money];
  };
  box.innerHTML = `${stock ? '' : `<label>Dari tanggal <input type="date" data-from value="${from}"></label> <label>Sampai tanggal <input type="date" data-to value="${to}"></label>`}
    <p><strong>${total}</strong></p>
    ${list.length > known.length ? `<p>${list.length - known.length} baris tanpa harga beli tidak ikut dihitung untung rugi.</p>` : ''}
    ${list.map(r => { const c = cells(r), skip = head.indexOf('Game');
      return `<div class="card" style="margin-top:12px;padding:14px"><strong>${c[skip]}</strong><br>${c[skip + 1]}${head.map((h, n) => n === skip || n === skip + 1 ? '' : `<div style="display:flex;justify-content:space-between;gap:12px;margin-top:6px"><span>${h}</span><b>${c[n]}</b></div>`).join('')}</div>`;
    }).join('') || `<p>Belum ada data${stock ? '' : ' pada rentang tanggal ini'}.</p>`}`;
  box.querySelector('p').insertAdjacentHTML('beforebegin', kolomCari + '<p data-hasil role="status"></p>');
  const kartu = [...box.querySelectorAll('.card')];
  box.querySelector('[data-cari]').oninput = e => {
    const q = e.target.value.trim();
    let n = 0;
    kartu.forEach(k => { k.hidden = !cocok(k.textContent.split('Harga')[0], q); if (!k.hidden) n++; });
    box.querySelector('[data-hasil]').textContent = q ? `${n} hasil ditemukan` : '';
  };
  const a = box.querySelector('[data-from]'), z = box.querySelector('[data-to]');
  if (a) a.onchange = z.onchange = () => a.value && z.value && run(() => reportPage(box, kind, z.value, a.value));
}

async function hostsPage(box) {
  const { hosts, ofc } = await call('host_list');
  box.innerHTML = `<form class="auth">
      <label>ID Host<input name="id" maxlength="40" required></label>
      <label>Nama Host<input name="name" maxlength="80" required></label>
      <label>Nama OFC<input name="ofc" list="ofc-list" maxlength="80" required></label>
      <label>Username akun OFC (opsional)<input name="akun" maxlength="20"></label>
      <datalist id="ofc-list">${ofc.map(o => `<option value="${esc(o.name)}">`).join('')}</datalist>
      <p><button class="btn">Simpan</button> <button type="button" class="chip" data-batal>Batal</button></p>
    </form>
    <div style="overflow-x:auto"><table><thead><tr><th>ID</th><th>Host</th><th>OFC</th><th></th></tr></thead><tbody>${
      hosts.map((h, i) => `<tr><td>${esc(h.id)}</td><td>${esc(h.name)}</td><td>${esc(h.np_ofc.name)}${h.np_ofc.username ? `<br><small>@${esc(h.np_ofc.username)}</small>` : ''}</td><td><button class="chip" data-edit="${i}">Ubah</button></td></tr>`).join('')
      || '<tr><td colspan="4">Belum ada host.</td></tr>'}</tbody></table></div>`;
  const form = box.querySelector('form');
  let edit = false;
  box.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
    const h = hosts[b.dataset.edit];
    edit = true;
    form.elements.id.value = h.id; form.elements.id.readOnly = true;
    form.elements.name.value = h.name; form.elements.ofc.value = h.np_ofc.name; form.elements.akun.value = h.np_ofc.username || '';
    form.scrollIntoView();
  });
  box.querySelector('[data-batal]').onclick = () => draw();
  form.onsubmit = e => {
    e.preventDefault();
    const host = Object.fromEntries(new FormData(form));
    run(async () => { await call('host_save', { host, edit }); toast('Host tersimpan'); draw(); }, e.submitter);
  };
}

async function draw() {
  const root = document.querySelector('#adm'); if (!root) return;
  const box = document.createElement('div'); box.className = 'page'; box.innerHTML = '<div class="sk"></div><div class="sk"></div>';
  root.replaceChildren(box);
  const mine = tab, $ = s => box.querySelector(s);
  const related = TABS.find(t => t.some(([k]) => k === tab));
  try {
    if (['purchases', 'sales', 'pubprod'].includes(tab)) return await reportPage(box, tab);
    if (tab === 'hosts') return await hostsPage(box);
    if (tab === 'referral') return await referralPage(box);
    if (tab === 'analysis') {
      await analysisPage(box);
    } else if (tab === 'notif') {
      await notifPage(box);
    } else if (tab === 'meta') {
      await metaPage(box);
    } else if (tab === 'work') {
      await workspace(box);
    } else if (tab === 'stats') {
      const { last, sku = null, ...s } = await call('stats'); if (!box.isConnected) return;
      // [kunci data, label, halaman tujuan, warna bila lebih dari nol]
      const card = ([v, label, go, tone]) => v === undefined ? '' : `<button class="stat ${v ? tone : 'n'}" data-go="${go}"><span>${label}</span><strong>${num(v)}</strong></button>`;
      const group = (title, list) => `<h3 class="group">${title}</h3><div class="stats">${list.map(card).join('')}</div>`;
      const next = !sku ? guide('Ringkasan SKU belum tersedia', 'Fungsi database alur SKU belum bisa dibaca. Pastikan migrasi 20261223040000 sudah dijalankan dan Edge Function sudah di-deploy.')
        : !sku.total ? guide('Belum ada SKU supplier', 'Sinkronkan katalog Melo untuk mulai.', [['Buka sinkronisasi', 'melo']])
        : sku.unmapped && !sku.mapped ? guide('Langkah berikutnya: petakan SKU', 'SKU supplier sudah masuk, tetapi belum dipetakan ke produk NOL PAY. Petakan SKU terlebih dahulu agar dapat diatur harga jual dan ditampilkan di katalog.', [['Petakan SKU', 'work:unmapped']])
        : sku.noprice ? guide('Ada SKU tanpa harga jual', `${num(sku.noprice)} SKU tersedia belum punya harga. Atur harga global atau harga per SKU.`, [['Atur harga', 'work:noprice']])
        : sku.ready ? guide('Ada SKU siap ditampilkan', `${num(sku.ready)} SKU sudah dipetakan dan punya harga valid, tetapi belum tampil di katalog.`, [['Aktifkan dan publikasikan', 'work:ready']]) : '';
      box.innerHTML = `${next}
        <div class="health">
          <div class="panel"><h3>Koneksi Melo H2H</h3><p id="conn">${badge('n', 'Belum dicek')}</p><button class="chip" id="chk">Cek koneksi</button></div>
          <div class="panel"><h3>Sinkronisasi terakhir</h3><p>${!last ? badge('n', 'Belum pernah') : badge(last.status === 'success' ? 'g' : 'r', last.status === 'success' ? 'Berhasil' : 'Gagal')} ${last ? new Date(last.created_at).toLocaleString('id-ID') : ''}</p>${last?.details?.message ? `<p>${esc(last.details.message)}</p>` : ''}<button class="chip" data-go="melo">Buka sinkronisasi</button></div>
        </div>
        ${group('SKU dan harga', [[sku?.total, 'Total SKU supplier', 'work', 'c'], [s['SKU tersedia'], 'SKU tersedia', 'work', 'c'], [s['SKU belum dipetakan'], 'Belum dipetakan', 'work:unmapped', 'y'], [s['SKU sudah dipetakan'], 'Sudah dipetakan', 'work:mapped', 'g'],
          [s['SKU belum punya harga'], 'Harga belum diatur', 'work:noprice', 'y'], [s['SKU siap dijual'], 'Siap ditampilkan', 'work:ready', 'y'], [s['SKU dipublikasikan'], 'SKU tampil di katalog', 'work:published', 'g'], [s['SKU di bawah modal'], 'Di bawah modal', 'work:below', 'r'],
          [s['Harga jual aktif'], 'Harga jual aktif', 'price', 'g'], [s['Mapping SKU'], 'Total pemetaan', 'work:mapped', 'c']])}
        ${group('Katalog', [[s['Produk tanpa kategori'], 'Belum diklasifikasikan', 'classify', 'y'], [s['Total game'], 'Total game', 'np_games', 'c'], [s['Game aktif'], 'Game aktif', 'np_games', 'g'], [s['Produk aktif'], 'Produk aktif', 'np_game_products', 'g'], [s['Paket nominal'], 'Paket nominal', 'np_game_packages', 'c'],
          [s['Katalog publik'], 'Nominal di katalog publik', 'public', 'g'], [s['Supplier aktif'], 'Supplier aktif', 'np_suppliers', 'g']])}`;
      $('#chk').onclick = e => run(async () => {
        try { const r = await call('check'); $('#conn').innerHTML = `${badge('g', 'Terhubung')} Tier ${esc(r.tier.name)}, saldo ${rp(r.h2h_balance)}, ${r.is_sandbox_mode ? 'Sandbox' : 'Production'}`; }
        catch (x) { $('#conn').innerHTML = `${badge('r', 'Gagal')} ${esc(x.message)}`; throw x; }
      }, e.target);
    } else if (tab === 'account') {
      box.innerHTML = `<form id="pw" class="panel narrow"><h3>Ganti kata sandi</h3>${pwField('current', 'Kata sandi lama', 'current-password')}${pwField('password', 'Kata sandi baru (minimal 12 karakter)', 'new-password')}${pwField('confirm', 'Ulangi kata sandi baru', 'new-password')}<p><button class="btn">Ganti kata sandi</button></p></form>`;
      $('#pw').onsubmit = e => { e.preventDefault(); const f = e.target, v = Object.fromEntries(new FormData(f)); run(async () => {
        if (v.password !== v.confirm) throw new Error('Ulangan kata sandi tidak sama');
        await call('password', { current: v.current, password: v.password }); f.reset(); toast('Kata sandi diganti. Sesi lain sudah dikeluarkan.'); }, e.submitter); };
    } else if (tab === 'public') {
      const [data, g, harga] = await Promise.all([publicRows(), listAll('np_games'), call('public_products').catch(e => { toast('Harga beli belum bisa dimuat: ' + e.message, true); return []; })]);
      if (!box.isConnected) return;
      const byId = new Map(g.map(x => [x.id, x]));
      const modal = new Map(harga.map(x => [x.package_id, x.cost]));
      const untung = (jual, beli) => beli == null ? '' : `<small>${jual - beli < 0 ? 'Rugi' : 'Untung'} ${rp(Math.abs(jual - beli))}</small>`;
      let shown = 0, tampil = data;
      box.innerHTML = `<p>${data.length} nominal dibaca halaman publik.</p>${kolomCari}<div class="grid products pub" id="pub"></div><p><button class="chip" id="pubmore">Muat lagi</button></p>`;
      const more = () => {
        $('#pub').insertAdjacentHTML('beforeend', tampil.slice(shown, shown += 40).map(r => { const game = byId.get(r.game_id);
          return `<div class="card">${media([r.image_url, game?.logo_url, game?.banner_url], null)}<strong>${esc(game?.name ?? '?')}</strong><small>${esc(r.package_name)}</small><small>Harga beli: ${modal.get(r.package_id) == null ? 'belum ada' : rp(modal.get(r.package_id))}</small><div class="price">Jual: ${rp(r.selling_price)}</div>${untung(r.selling_price, modal.get(r.package_id))}</div>`; }).join(''));
        $('#pubmore').hidden = shown >= tampil.length;
      };
      $('#pubmore').onclick = more; more();
      box.querySelector('[data-cari]').oninput = e => {
        tampil = data.filter(r => cocok(`${byId.get(r.game_id)?.name ?? ''} ${r.package_name}`, e.target.value));
        shown = 0; $('#pub').innerHTML = tampil.length ? '' : '<p>Produk tidak ditemukan.</p>'; more();
      };
      if (!data.length) { $('#pub').className = ''; $('#pub').innerHTML = guide('Katalog publik masih kosong', 'Nominal tampil setelah SKU dipetakan, punya harga valid, diaktifkan, dan dipublikasikan.', [['Buka Pemetaan Produk', 'work']]); }
    } else if (tab === 'classify') {
      await classify(box);
    } else if (tab === 'logs') {
      const { logs, audit } = await call('logs'); if (!box.isConnected) return;
      const when = t => new Date(t).toLocaleString('id-ID');
      box.innerHTML = `<h3 class="group">Sinkronisasi & koneksi supplier</h3>${logs.map(l => `<div class="card row"><span><b>${esc(l.reconciliation_type)}</b><br><small>${when(l.created_at)}${l.details?.message ? ' · ' + esc(l.details.message) : l.details?.total != null ? ` · ${num(l.details.total)} SKU` : ''}</small></span>${badge(l.status === 'success' ? 'g' : 'r', l.status === 'success' ? 'Berhasil' : 'Gagal')}</div>`).join('') || empty('Belum ada riwayat.')}
        <h3 class="group">Perubahan oleh admin</h3>${audit.map(a => `<div class="card row"><span><b>${esc(a.action)}</b> ${esc(a.target_table ?? '')}</span><small>${when(a.created_at)}</small></div>`).join('') || empty('Belum ada riwayat.')}`;
    } else if (tab === 'melo') {
      box.innerHTML = `<div class="panel"><h3>Melo H2H</h3><p>${badge('n', 'CATALOG_SYNC_ONLY')} Pengiriman order dikunci.</p><div class="actions"><button class="btn" data-m="check">Cek koneksi</button><button class="chip" data-m="sync">Sinkron katalog</button><button class="chip" data-m="balance">Sinkron saldo</button></div></div><div id="out"></div>`;
      box.querySelectorAll('[data-m]').forEach(b => b.onclick = () => run(async () => {
        const a = b.dataset.m; if (a === 'sync' && !(await ask('Sinkronkan katalog dari Melo?'))) return;
        $('#out').innerHTML = '<div class="card" role="status">Memproses, mohon tunggu…</div>';
        let r;
        try { r = a === 'sync' ? await syncAll() : await call(a); }
        catch (e) { $('#out').innerHTML = `<div class="card" role="alert">Gagal: ${esc(e.message)}</div>`; throw e; }
        if (!r) return;
        $('#out').innerHTML = `<div class="card">${a === 'check' ? `Terhubung. Tier ${esc(r.tier.name)}, saldo ${rp(r.h2h_balance)}, akun ${r.is_sandbox_mode ? 'Sandbox' : 'Production'}` : a === 'sync' ? `${r.total} SKU disinkronkan (${r.baru} baru, ${r.harga_berubah} harga modal berubah)${r.lengkap ? '' : '. Katalog dari Melo tidak utuh, sinkronkan ulang.'}` : `Saldo ${rp(r.h2h_balance)}`}</div>`;
      }, b));
    } else {
      box.innerHTML = `<div class="toolbar"><input id="aq" type="search" placeholder="Cari lalu Enter" aria-label="Cari">${tab === 'price' ? '<select id="ag" aria-label="Game atau operator"><option value="">Semua game / operator</option></select>' : ''}${FIELDS[tab] ? '<button class="btn" id="add">Tambah</button>' : ''}${tab === 'price' ? '<button class="chip" id="bulk">Aktivasi per game</button>' : ''}</div><div id="rows"></div><p><button class="chip" id="more" hidden>Muat lagi</button></p>`;
      const isSku = mine === 'sku' || mine === 'price', size = isSku ? 50 : 200;
      let rows = [];
      const load = async more => {
        const q = $('#aq')?.value, game = $('#ag')?.value ?? '', page = await call('list', { table: isSku ? 'sku' : mine, q, game, offset: more ? rows.length : 0 }); if (!box.isConnected || game !== ($('#ag')?.value ?? '')) return;
        rows = more ? rows.concat(page) : page;
        $('#more').hidden = page.length < size;
        $('#rows').innerHTML = rows.map((r, i) => {
          if (!isSku) return `<div class="card row">${mine === 'np_games' ? `<span class="thumb">${media([r.logo_url, r.banner_url], null)}</span>` : ''}<span class="item">${mine === 'np_game_categories' ? catIcon(r) : ''}<span>${esc(r.name)} ${r.is_active ? badge('g', 'Aktif') : badge('n', 'Nonaktif')}${mine === 'np_price_rules' ? `<br><small>${SOURCE[r.applies_to]}: ${r.margin_percent}% + ${rp(r.fixed_margin)}, minimal ${rp(r.min_margin)}</small>` : ''}</span></span><button class="chip" data-i="${i}" data-a="edit">Edit</button>${mine === 'np_suppliers' ? ` <button class="chip" data-i="${i}" data-a="supplier_delete">Hapus</button>` : ''}${mine === 'np_price_rules' ? ` <button class="chip" data-i="${i}" data-a="rule_delete" style="color:#b42318">Hapus</button>` : ''}</div>`;
          const cost = +r.supplier_cost, price = r.effective_price == null ? null : +r.effective_price;
          const synced = r.last_synced_at ? new Date(r.last_synced_at).toLocaleString('id-ID') : 'belum pernah';
          return `<div class="card row"><span>${esc(r.game_name_raw)}: ${esc(r.supplier_product_name)}<br><small>${esc(r.supplier_sku)}, ${esc(r.supplier_name)}${r.supplier_active ? '' : ' (supplier nonaktif)'}, ${esc(r.supplier_status)}, sinkron ${synced}<br>Modal ${rp(cost)}${price == null ? ', belum ada harga' : `, jual ${rp(price)} (${SOURCE[r.price_source]}), margin ${rp(price - cost)} (${r.margin_percent ?? 0}%)`}${price != null && price < cost ? ' <b>Peringatan: di bawah modal</b>' : ''}<br>${r.publishable && !r.reasons?.length ? 'Tampil di katalog' : `Tidak tampil${r.reasons?.length ? ` (${esc(r.reasons.join(', '))})` : ''}`}${r.is_active ? ', SKU aktif' : ', SKU nonaktif'}. ${r.package_id ? 'Dipetakan: ' + esc(r.package_name) : 'Belum dipetakan'}</small></span>
            <span>${mine === 'price' ? `<button class="chip" data-i="${i}" data-a="price">Atur harga</button>` : `<button class="chip" data-i="${i}" data-a="map">Petakan</button> <button class="chip" data-i="${i}" data-a="${r.package_id ? 'unmap' : 'import'}">${r.package_id ? 'Lepas' : 'Impor'}</button>`}</span></div>`;
        }).join('') || ($('#aq').value ? guide('Tidak ada hasil', 'Ubah kata pencarian lalu tekan Enter.') : guide(...(EMPTY[mine] ?? EMPTY.sku)));
        $('#rows').querySelectorAll('[data-a]').forEach(b => b.onclick = () => run(async () => {
          const r = rows[b.dataset.i], a = b.dataset.a;
          if (a === 'edit') return modal('Edit', FIELDS[mine].split(' '), mine === 'np_price_rules' ? { ...r, target: `${r.applies_to}:${r.target_id ?? ''}` } : r, row => call('save', { table: mine, id: r.id, row }));
          if (a === 'supplier_delete') {
            if (!await ask(`Hapus supplier "${r.name}"?`)) return;
            await call('supplier_delete', { id: r.id }); toast('Supplier dihapus'); await load(); return;
          }
          if (a === 'rule_delete') {
            if (!(await ask(`Hapus aturan "${r.name}"? SKU yang mengikuti aturan ini bisa berubah harga atau tidak punya harga jual.`))) return;
            await call('rule_delete', { id: r.id }); toast('Aturan dihapus'); await load(); return;
          }
          const id = r.supplier_product_id;
          if (a === 'price') return modal(`Modal ${rp(r.supplier_cost)}`, ['selling_price', 'is_active'], { selling_price: r.custom_price, is_active: r.is_active }, v => call('price', { id, price: v.selling_price ?? '', active: v.is_active }));
          if (a === 'map') return modal('Petakan ke nominal', ['package_id'], {}, v => call('map', { id, package_id: v.package_id }));
          if (a === 'unmap' && !(await ask('Lepas mapping ini?'))) return;
          await call(a, { id }); toast('Berhasil'); await load();
        }, b));
      };
      if ($('#bulk')) $('#bulk').onclick = () => run(() => modal('Aktivasi semua SKU satu game', ['game_id', 'is_active'], {}, async v => { const r = await call('bulk', { game_id: v.game_id, active: v.is_active }); toast(`${r.total} SKU diubah, ${r.dilewati} dilewati karena belum ada harga valid.`); }));
      if ($('#ag')) {
        $('#ag').onchange = () => run(() => load());
        call('sku_filters').then(f => { if (box.isConnected) f.games.forEach(g => $('#ag').add(new Option(g, g))); }).catch(e => toast(e.message));
      }
      $('#aq').onkeydown = e => { if (e.key === 'Enter') run(() => load()); };
      $('#more').onclick = e => run(() => load(true), e.target);
      if ($('#add')) $('#add').onclick = () => run(() => modal('Tambah', FIELDS[mine].split(' '), { is_active: false, target: 'all:' }, row => call('save', { table: mine, row })));
      await load();
    }
    if (related && box.isConnected) box.insertAdjacentHTML('afterbegin', `<div class="actions">${related.map(([k, label]) => `<button class="${k === mine ? 'btn' : 'chip'}" data-go="${k}">${label}</button>`).join('')}</div>`);
  } catch (e) {
    if (!box.isConnected) return;
    if (e.status === 401) return npAdmin();
    box.innerHTML = empty(`${badge('r', 'Gagal dimuat')}<p>${esc(e.message)}</p><button class="btn" id="again">Coba lagi</button>`);
    $('#again').onclick = draw;
  }
}

// gambar dari data mentah supplier; bila Edge Function belum diperbarui, placeholder tetap tampil
async function showMedia(root, ids) {
  if (!ids.length) return;
  let found; try { found = await call('media', { ids }); } catch { return; }
  root.querySelectorAll('[data-m]').forEach(el => { if (found[el.dataset.m]?.length) el.innerHTML = media(found[el.dataset.m], null, 'Gambar supplier'); });
}

// Kategori hanya berubah bila admin memilih lalu menyimpan. Saran dari supplier tidak diterapkan otomatis.
const C = { q: '', only: 'none' };
async function classify(box) {
  const cats = await listAll('np_game_categories');
  let games, hint = '';
  try { games = await call('classify'); }
  catch (e) {
    if (e.status === 401) throw e;
    games = await listAll('np_games'); hint = 'Saran dan gambar supplier muncul setelah Edge Function np-admin versi baru di-deploy.';
  }
  if (!box.isConnected) return;
  if (!cats.length) { box.innerHTML = guide('Buat kategori dulu', 'Belum ada kategori. Buat kategori sesuai layanan yang benar-benar disediakan supplier.', [['Buka Kategori', 'np_game_categories']]); return; }
  const norm = t => String(t ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const options = sel => `<option value="">Belum diklasifikasikan</option>${cats.map(c => `<option value="${esc(c.id)}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}${c.is_active ? '' : ' (nonaktif)'}</option>`).join('')}`;
  box.innerHTML = `${hint ? `<p class="panel">${hint}</p>` : ''}
    <div class="toolbar"><input id="cq" type="search" placeholder="Cari produk" aria-label="Cari produk" value="${esc(C.q)}">
      <select id="conly" aria-label="Tampilkan"><option value="none">Belum diklasifikasikan</option><option value="all">Semua produk</option></select></div>
    <div class="bulk panel"><label><input type="checkbox" id="call"> Pilih yang tampil</label><div class="actions"><select id="cbulk" aria-label="Kategori untuk pilihan">${options()}</select><button class="btn" id="capply">Terapkan</button></div></div>
    <div class="classify" id="clist"></div><p><button class="chip" id="cmore">Muat lagi</button></p>`;
  const $ = s => box.querySelector(s);
  let list = [], shown = 0;
  const card = g => {
    const suggested = cats.find(c => (g.supplier_categories ?? []).some(s => norm(s) === norm(c.name)));
    return `<div class="card" data-g="${esc(g.id)}"><div class="prod"><span class="thumb">${media([g.logo_url, g.banner_url, ...(g.images ?? [])], null)}</span>
      <div><label><input type="checkbox" data-pick> <b>${esc(g.name)}</b></label>${g.supplier_categories?.length ? `<small>Kategori supplier: ${esc(g.supplier_categories.join(', '))}</small>` : ''}<div>${g.is_active ? badge('g', 'Aktif') : badge('n', 'Belum tampil')}</div></div></div>
      ${g.images?.length ? `<label>Gambar supplier (ketuk untuk dipakai)</label><div class="pickimg">${g.images.map(u => `<button type="button" data-img="${esc(u)}" class="${u === g.logo_url ? 'on' : ''}" aria-label="Pakai gambar ini">${media([u], null)}</button>`).join('')}</div>` : ''}
      <select data-cat aria-label="Kategori ${esc(g.name)}">${options(g.category_id)}</select>
      ${suggested && suggested.id !== g.category_id ? `<button class="chip mini" data-suggest="${esc(suggested.id)}">Saran: ${esc(suggested.name)}. Pakai</button>` : ''}</div>`;
  };
  const more = () => { $('#clist').insertAdjacentHTML('beforeend', list.slice(shown, shown += 30).map(card).join('')); $('#cmore').hidden = shown >= list.length; };
  const filter = () => {
    C.q = $('#cq').value; C.only = $('#conly').value; shown = 0; $('#clist').innerHTML = ''; $('#call').checked = false;
    list = games.filter(g => (C.only === 'all' || !g.category_id) && g.name.toLowerCase().includes(C.q.trim().toLowerCase())).sort((a, b) => a.name.localeCompare(b.name, 'id'));
    more();
    if (!list.length) $('#clist').innerHTML = empty(games.length ? 'Tidak ada produk pada filter ini.' : 'Belum ada produk. Setujui pemetaan SKU dulu.');
  };
  const saveGame = async (id, row) => { await call('save', { table: 'np_games', id, row }); Object.assign(games.find(g => g.id === id), row); cache = null; };
  $('#conly').value = C.only; $('#conly').onchange = filter; $('#cq').oninput = filter; $('#cmore').onclick = more;
  $('#call').onchange = e => box.querySelectorAll('[data-pick]').forEach(c => c.checked = e.target.checked);
  $('#clist').onchange = e => { if (!e.target.matches('[data-cat]')) return; const id = e.target.closest('[data-g]').dataset.g;
    run(async () => { await saveGame(id, { category_id: e.target.value || null }); toast('Kategori disimpan'); }, e.target); };
  $('#clist').onclick = e => {
    const b = e.target.closest('[data-img],[data-suggest]'); if (!b) return;
    const el = b.closest('[data-g]'), id = el.dataset.g;
    run(async () => {
      await saveGame(id, b.dataset.img ? { logo_url: b.dataset.img } : { category_id: b.dataset.suggest });
      el.outerHTML = card(games.find(g => g.id === id)); toast('Tersimpan');
    }, b);
  };
  $('#capply').onclick = e => run(async () => {
    const ids = [...box.querySelectorAll('[data-pick]:checked')].map(c => c.closest('[data-g]').dataset.g), category_id = $('#cbulk').value;
    if (!ids.length || !category_id) throw new Error('Centang produk dan pilih kategorinya dulu');
    if (!(await ask(`Masukkan ${ids.length} produk ke kategori ini?`))) return;
    try { for (const id of ids) await saveGame(id, { category_id }); toast(`${ids.length} produk disimpan`); }
    finally { filter(); }
  }, e.target);
  filter();
}

const EMPTY = {
  np_games: ['Belum ada game', 'Game dibuat (nonaktif) saat Anda menyetujui mapping di Kelola SKU, atau tambahkan lewat tombol Tambah.', [['Buka Kelola SKU', 'work']]],
  np_game_categories: ['Belum ada kategori', 'Sinkron supplier tidak membuat kategori. Tambahkan lewat tombol Tambah, lalu isi produknya di menu Klasifikasi.', [['Buka Klasifikasi', 'classify']]],
  np_game_products: ['Belum ada produk', 'Produk dibuat saat mapping disetujui, atau tambahkan lewat tombol Tambah.', [['Buka Kelola SKU', 'work']]],
  np_game_packages: ['Belum ada paket nominal', 'Paket dibuat saat mapping disetujui, atau tambahkan lewat tombol Tambah.', [['Buka Kelola SKU', 'work']]],
  np_price_rules: ['Belum ada aturan harga', 'Tanpa aturan atau harga khusus, SKU belum punya harga jual.'],
  np_suppliers: ['Belum ada supplier', 'Supplier terdaftar otomatis saat sinkronisasi pertama.', [['Buka sinkronisasi', 'melo']]],
  sku: ['Belum ada SKU supplier', 'Sinkronkan katalog dari Melo untuk mengisi daftar ini.', [['Buka sinkronisasi', 'melo']]]
};

const onAdmin = () => location.hash.split('/')[1] === 'admin';
const pwField = (name, label, autocomplete) => `<label>${label}<input name="${name}" type="password" autocomplete="${autocomplete}" maxlength="128" required></label>`;
function loginForm() {
  view.innerHTML = `<form id="login" class="auth"><div class="logo"><img src="brand/logo.svg" alt="NOL PAY" width="134" height="40"></div><h2>Masuk admin</h2><label>Email admin<input name="email" type="email" autocomplete="username" required></label>${pwField('password', 'Kata sandi admin', 'current-password')}<p><button class="btn">Masuk</button></p></form>`;
  $('#login').onsubmit = e => { e.preventDefault(); const body = Object.fromEntries(new FormData(e.target)); run(async () => { await call('login', body); if (onAdmin()) await npAdmin(); }, e.submitter); };
}
function setupForm() {
  view.innerHTML = `<form id="setup" class="auth"><h2>Buat akun admin pertama</h2><p>Hanya untuk pemilik. Email diambil dari pengaturan server.</p>${pwField('token', 'Kunci setup', 'off')}${pwField('password', 'Kata sandi baru (minimal 12 karakter)', 'new-password')}${pwField('confirm', 'Ulangi kata sandi', 'new-password')}<p><button class="btn">Buat akun</button></p></form>`;
  $('#setup input[name=token]').maxLength = 512;
  $('#setup').onsubmit = e => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); run(async () => {
    if (v.password !== v.confirm) throw new Error('Ulangan kata sandi tidak sama');
    await call('setup', { token: v.token, password: v.password }); toast('Akun dibuat. Silakan masuk.'); location.hash = '#/admin'; }, e.submitter); };
}
async function logout() {
  try { await call('logout'); } catch (e) { if (e.status !== 401) return toast('Gagal keluar, sesi masih aktif. Coba lagi.', true); }
  tab = 'stats'; if (onAdmin()) npAdmin();
}

let visit = 0;
// halaman "work:ready" berarti Kelola SKU dengan filter status "ready"
async function referralPage(box) {
  const now = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 7); // bulan berjalan WIB
  const nama = m => new Date(m + '-15').toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  box.innerHTML = `<div class="panel"><label>Bulan<input type="month" id="ref-month" value="${now}" max="${now}"></label></div><div id="ref-out"></div>`;
  const input = box.querySelector('#ref-month'), out = box.querySelector('#ref-out');
  let turn = 0;
  const load = async () => {
    const mine = ++turn, month = input.value || now;
    out.innerHTML = '<div class="sk" role="status" aria-label="Memuat"></div>';
    let r;
    try { r = await call('referrals', { month }); }
    catch (e) { if (mine === turn) out.innerHTML = empty(esc(e.message)); throw e; }
    if (mine !== turn) return;
    const sum = k => r.rows.reduce((t, x) => t + Number(x[k]), 0);
    const line = (a, b) => `<div class="row"><span>${a}</span><b>${b}</b></div>`;
    out.innerHTML = `<div class="panel">${line('Komisi ' + nama(month), rp(sum('komisi')))}${line('Teman baru bulan ini', sum('baru'))}${line('Total teman diajak', sum('total'))}
        <small>Komisi ${Math.round(r.rate * 100)}% dari keuntungan pesanan sukses.</small></div>
      ${r.rows.map(x => `<details class="panel"><summary>${esc(x.username)}: ${rp(x.komisi)} (${x.total} teman)</summary>
        <p>WhatsApp: ${esc(x.whatsapp)}</p>
        ${x.daftar.map(t => line(`${esc(t.username)}<br><small>daftar ${nama(t.bulan)}, ${t.transaksi} transaksi</small>`, rp(t.komisi))).join('')}</details>`).join('') || empty('Belum ada referal.')}
      <div class="panel"><h3>Riwayat per bulan</h3>${r.history.map(h => line(`${nama(h.bulan)}<br><small>${h.daftar} teman baru</small>`, rp(h.komisi))).join('') || '<p>Belum ada data.</p>'}</div>`;
  };
  input.onchange = () => run(load);
  await load();
}
function go(key) {
  const [page, status = ''] = key.split(':');
  tab = page; if (page === 'work') Object.assign(W, { q: '', supplier: '', game: '', category: '', status, offset: 0 });
  mark(); draw(); scrollTo(0, 0);
}
function mark() {
  const key = SUBPAGES[tab]?.[1] ?? tab;
  document.querySelectorAll('.menu [data-go]').forEach(b => {
    const on = b.dataset.go === key; b.classList.toggle('on', on);
    if (on) { b.setAttribute('aria-current', 'page'); const group = b.closest('details'); if (group) group.open = true; } else b.removeAttribute('aria-current');
  });
  const title = document.querySelector('#title'); if (title) title.textContent = TITLES[tab];
}
const theme = () => document.body.classList.toggle('is-admin', onAdmin());
addEventListener('hashchange', theme);
// admin.js dimuat setelah elemen <body> ada
theme();

window.npAdmin = async () => {
  const mine = ++visit, stale = () => mine !== visit || !onAdmin();
  document.querySelectorAll('dialog').forEach(d => d.remove());
  if (location.hash === '#/admin/setup') return setupForm();
  view.innerHTML = '<div class="sk" style="margin-top:32px" role="status" aria-label="Memeriksa akses"></div>';
  // server yang memutuskan; frontend hanya menampilkan hasilnya
  let me;
  try { me = await call('session'); }
  catch (e) {
    if (stale()) return;
    if (e.needLogin) return loginForm();
    view.innerHTML = empty(`<h3>Admin belum bisa dibuka</h3><p>${esc(e.message)}</p><button class="btn" id="again">Coba lagi</button>`);
    $('#again').onclick = () => npAdmin();
    return;
  }
  if (stale()) return;
  localStorage.setItem(SEEN, Date.now());
  view.innerHTML = `<div class="nx">
    <div class="scrim"></div>
    <aside class="side" id="side" aria-label="Menu admin">
      <div class="brand"><span class="logo"><img src="brand/logo.svg" alt="NOL PAY" width="134" height="40"></span><button class="iconbtn close" aria-label="Tutup menu">${icon('x')}</button></div>
      <div class="menu" role="navigation">${MENU.map(([title, ic, items]) => items.length === 1 ? `<div class="sub"><button data-go="${items[0][0]}">${icon(ic)} ${title}</button></div>` : `<details name="adm-menu"><summary>${icon(ic)}<span>${title}</span>${icon('down')}</summary><div class="sub">${items.map(([k, label, hint]) => `<button data-go="${k}">${label}${hint ? `<small>${hint}</small>` : ''}</button>`).join('')}</div></details>`).join('')}</div>
      <div class="me"><small>${esc(me.email)}</small><div class="actions"><button class="chip" id="out-btn">${icon('out')} Keluar</button><a class="chip" href="#/">Lihat situs</a></div></div>
    </aside>
    <div class="main">
      <div class="top"><button class="iconbtn open" aria-label="Buka menu" aria-controls="side" aria-expanded="false">${icon('menu')}</button><h1 id="title"></h1>
        <span class="mode" data-tip="Order pelanggan tidak diproses">Mode katalog</span><a class="chip" href="#/">Lihat situs</a></div>
      <section id="adm"></section>
    </div></div>`;
  const shell = view.querySelector('.nx'), opener = shell.querySelector('.open');
  const drawer = open => { shell.classList.toggle('open-menu', open); opener.setAttribute('aria-expanded', open); (open ? shell.querySelector('.close') : opener).focus(); };
  opener.onclick = () => drawer(true);
  shell.querySelector('.close').onclick = shell.querySelector('.scrim').onclick = () => drawer(false);
  shell.onkeydown = e => { if (e.key === 'Escape' && shell.classList.contains('open-menu')) drawer(false); };
  call('notif_list').then(r => { const el = shell.querySelector('[data-go="notif"]'); if (el && r.summary.unread) el.append(` (${r.summary.unread})`); }).catch(() => {});
  shell.onclick = e => { const g = e.target.closest('[data-go]'); if (!g) return; if (shell.classList.contains('open-menu')) drawer(false); go(g.dataset.go); };
  $('#out-btn').onclick = logout;
  mark(); draw();
};

// keluar otomatis setelah 30 menit tanpa aktivitas (berlaku untuk semua tab)
const SEEN = 'np_admin_seen', IDLE_MS = 30 * 60 * 1000;
let lastPing = Date.now();
const idle = () => { const t = Number(localStorage.getItem(SEEN)); return t > 0 && Date.now() - t >= IDLE_MS; };
async function checkIdle() {
  if (!idle()) return;
  localStorage.removeItem(SEEN);
  await logout();
  toast('Keluar otomatis karena 30 menit tidak ada aktivitas.');
}
['pointerdown', 'pointermove', 'keydown', 'scroll', 'touchstart'].forEach(ev => addEventListener(ev, () => {
  if (!document.querySelector('#adm') || idle()) return;
  localStorage.setItem(SEEN, Date.now());
  // beri tahu server bahwa admin masih aktif, paling sering tiap 5 menit
  if (Date.now() - lastPing > 5 * 60 * 1000) { lastPing = Date.now(); call('session').catch(() => {}); }
}, { capture: true, passive: true }));
setInterval(checkIdle, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkIdle(); });
