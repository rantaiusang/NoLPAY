const TABS = { stats:'Dashboard', work:'Kelola SKU', np_games:'Game', np_game_categories:'Kategori', np_game_products:'Produk', np_game_packages:'Paket', np_price_rules:'Aturan harga', melo:'Melo', np_suppliers:'Supplier', sku:'SKU & mapping', price:'Harga jual', public:'Katalog publik', account:'Akun' };
const LABELS = { name:'Nama', slug:'Slug (kosongkan untuk otomatis)', category_id:'Kategori', publisher:'Publisher', logo_url:'URL logo', banner_url:'URL banner', description:'Deskripsi', sort_order:'Urutan', game_id:'Game', product_type:'Tipe produk', game_product_id:'Produk', nominal_value:'Nilai nominal', nominal_unit:'Satuan', display_order:'Urutan', package_id:'Nominal tujuan', selling_price:'Harga khusus (Rp, kosongkan untuk ikut aturan)', target:'Berlaku untuk', fixed_margin:'Margin tetap (Rp)', margin_percent:'Markup dari modal (%)', min_margin:'Untung minimal (Rp)' };
const SOURCE = { item:'harga khusus', item_rumus:'rumus item', package:'aturan nominal', product:'aturan produk', game:'aturan game', category:'aturan kategori', supplier:'aturan supplier', all:'aturan global' };
// cakupan aturan harga sebagai satu pilihan "jenis:id"
async function targets() {
  const lists = [['category','Kategori','np_game_categories'],['game','Game','np_games'],['product','Produk','np_game_products'],['package','Nominal','np_game_packages'],['supplier','Supplier','np_suppliers']];
  const games = new Map((await listAll('np_games')).map(g => [g.id, g.name]));
  const all = await Promise.all(lists.map(async ([k, label, t]) => (k === 'package' ? await options('package_id') : await listAll(t)).map(x => ({ id: `${k}:${x.id}`, name: `${label}: ${k === 'product' ? games.get(x.game_id) + ', ' : ''}${x.name}` }))));
  return [{ id: 'all:', name: 'Semua produk' }, ...all.flat()];
}
const FIELDS = { np_games:'name slug category_id publisher logo_url banner_url description sort_order is_active', np_game_categories:'name slug sort_order is_active',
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
function toast(t) { const d = document.createElement('div'); d.className = 'toast'; d.role = 'status'; d.textContent = t; document.body.append(d); setTimeout(() => d.remove(), 4000); }
async function run(fn, btn) { if (btn) btn.disabled = true; try { await fn(); } catch (e) { toast(e.message); if (e.status === 401 && $('#adm')) npAdmin(); } finally { if (btn) btn.disabled = false; } }

async function modal(title, fields, row, save) {
  const inputs = await Promise.all(fields.map(async k => {
    const v = row[k] ?? '', label = LABELS[k] ?? k;
    if (k === 'is_active') return `<label><input type="checkbox" name="${k}" ${row[k] ? 'checked' : ''}> Aktif</label>`;
    if (FK[k] || k === 'target') { const o = k === 'target' ? await targets() : await options(k); return `<label>${label}<select name="${k}"><option value="">Pilih</option>${o.map(x => `<option value="${x.id}" ${String(x.id) === String(v) ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>`; }
    return `<label>${label}<input name="${k}" value="${esc(v)}"></label>`;
  }));
  const d = document.createElement('dialog');
  d.innerHTML = `<form method="dialog"><h3>${title}</h3>${inputs.join('')}<p><button class="btn" value="ok">Simpan</button> <button class="chip" value="">Batal</button></p></form>`;
  document.body.append(d); d.showModal();
  d.onclose = () => { d.remove(); if (d.returnValue !== 'ok') return;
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
const STATUS = { unmapped:'Belum dipetakan', noprice:'Belum punya harga', below:'Di bawah modal', ready:'Belum aktif', active:'Aktif, belum dipublikasikan', published:'Dipublikasikan', unavailable:'Tidak tersedia' };
const FILTERS = { '':'Semua status', unmapped:'Belum dipetakan', match:'Saran cocok', check:'Saran perlu dicek', mapped:'Sudah dipetakan', noprice:'Belum punya harga', below:'Di bawah modal', ready:'Siap dijual', published:'Dipublikasikan', unavailable:'Tidak tersedia' };

async function globalRule() {
  const old = (await listAll('np_price_rules')).find(r => r.applies_to === 'all' && r.is_active);
  modal('Aturan harga global (aturan yang lebih khusus dan harga per SKU tetap didahulukan)', ['margin_percent', 'fixed_margin', 'min_margin'], old ?? {},
    v => call('save', { table: 'np_price_rules', id: old?.id, row: { name: old?.name ?? 'Aturan global', target: 'all:', is_active: true, ...v } }));
}
// pilih nominal tujuan lewat pencarian di server
function mapDialog(r, done) {
  const d = document.createElement('dialog');
  d.innerHTML = `<h3>Petakan ${esc(r.supplier_sku)}</h3><p>${esc(r.game)}: ${esc(r.name)}</p><input type="search" aria-label="Cari nominal" placeholder="Game dan nominal, lalu Enter"><select size="8" aria-label="Nominal"></select><p><button class="btn">Simpan</button> <button class="chip">Batal</button></p>`;
  document.body.append(d); d.showModal(); d.onclose = () => d.remove();
  const q = d.querySelector('input'), list = d.querySelector('select'), [ok, cancel] = d.querySelectorAll('button');
  const find = () => run(async () => { list.innerHTML = (await call('package_search', { q: q.value })).map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('') || '<option value="">Tidak ada nominal yang cocok</option>'; });
  q.value = r.game; q.onkeydown = e => e.key === 'Enter' && find(); find();
  cancel.onclick = () => d.close();
  ok.onclick = () => run(async () => { if (!list.value) throw new Error('Pilih nominal dulu'); await call('map', { id: r.supplier_product_id, package_id: list.value }); d.close(); toast('Mapping disimpan'); await done(); }, ok);
}

async function workspace(box) {
  const f = await call('sku_filters'); if (tab !== 'work' || !box.isConnected) return;
  const opts = (list, sel, all) => `<option value="">${all}</option>` + list.map(([v, t]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(t)}</option>`).join('');
  box.innerHTML = `<div class="grid" id="sum"></div>
    <div class="chips" aria-label="Tahapan"><button class="chip" id="s1">1. Impor SKU</button><button class="chip" data-s="unmapped">2. Cocokkan</button><button class="chip" id="s3">3. Harga global</button><button class="chip" data-s="ready">4. Aktifkan</button><button class="chip" data-s="ready">5. Publikasikan</button></div>
    <div id="out"></div>
    <form class="filters" id="flt"><input type="search" name="q" value="${esc(W.q)}" placeholder="Cari SKU, produk, atau game" aria-label="Cari SKU">
      <select name="supplier" aria-label="Supplier">${opts(f.suppliers.map(s => [s.id, s.name]), W.supplier, 'Semua supplier')}</select>
      <select name="game" aria-label="Game">${opts(f.games.map(g => [g, g]), W.game, 'Semua game')}</select>
      <select name="category" aria-label="Kategori supplier">${opts(f.categories.map(c => [c, c]), W.category, 'Semua kategori')}</select>
      <select name="status" aria-label="Status">${opts(Object.entries(FILTERS).slice(1), W.status, 'Semua status')}</select>
      <button class="btn">Cari</button></form>
    <div class="row"><label><input type="checkbox" id="all"> Semua hasil filter (pilih satu game, maks. 1000)</label>
      <span><button class="chip" data-b="approve">Setujui mapping</button> <button class="chip" data-b="activate">Aktifkan</button> <button class="chip" data-b="publish">Publikasikan</button> <button class="chip" data-b="deactivate">Nonaktifkan</button></span></div>
    <div id="rows"></div><div class="row"><button class="chip" id="prev">Sebelumnya</button><span id="pos"></span><button class="chip" id="next">Berikutnya</button></div>`;
  let rows = [], total = 0, seq = 0;
  const summary = async () => {
    const s = await call('sku_summary');
    $('#sum').innerHTML = [['unmapped','Belum dipetakan'],['mapped','Sudah dipetakan'],['noprice','Belum punya harga'],['ready','Siap dijual'],['published','Dipublikasikan']]
      .map(([k, t]) => `<button class="card" data-s="${k}"><p>${t}</p><h3>${Number(s[k]).toLocaleString('id-ID')}</h3></button>`).join('') + `<p>Dari ${Number(s.available).toLocaleString('id-ID')} SKU tersedia (${Number(s.total).toLocaleString('id-ID')} total)${s.below ? `, ${s.below} di bawah modal` : ''}.</p>`;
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
    $('#pos').textContent = total ? `${W.offset + 1}–${W.offset + rows.length} dari ${total.toLocaleString('id-ID')}` : '0 SKU';
    $('#prev').disabled = !W.offset; $('#next').disabled = W.offset + rows.length >= total;
    $('#rows').innerHTML = !rows.length ? empty('Tidak ada SKU untuk filter ini.') : `<div class="tbl"><table><thead><tr><th><input type="checkbox" id="page" aria-label="Pilih semua di halaman ini"></th><th>SKU supplier</th><th>Mapping</th><th>Modal</th><th>Harga jual</th><th>Margin</th><th>Status</th></tr></thead><tbody>${rows.map((r, i) => {
      const mapped = !!r.package_id, price = r.effective_price;
      return `<tr><td><input type="checkbox" data-c="${i}" aria-label="Pilih ${esc(r.supplier_sku)}"></td>
        <td>${esc(r.name)}<small>${esc(r.game)} · ${esc(r.supplier_sku)} · ${esc(r.supplier_name)}</small></td>
        <td>${mapped ? esc(r.package_label) : r.confidence ? `<b class="${r.confidence === 'cocok' ? 'ok' : 'warn'}">${r.confidence === 'cocok' ? 'Saran cocok' : 'Perlu dicek'}</b> ${esc(r.package_label ?? `${r.s_game} / ${r.s_product} / ${r.s_nominal}`)}<small>${esc(r.reason)}${r.variants > 1 ? ` · ${r.variants} SKU senama` : ''}</small>` : '-'}
          <button class="chip mini" data-i="${i}" data-a="map">${mapped ? 'Ubah' : 'Pilih manual'}</button></td>
        <td>${rp(r.supplier_cost)}</td>
        <td>${price == null ? '-' : rp(price)}<small>${price == null ? 'belum ada' : esc(SOURCE[r.price_source] ?? '')}</small><button class="chip mini" data-i="${i}" data-a="price">Atur</button></td>
        <td>${r.margin == null ? '-' : `${rp(r.margin)}<small>${r.margin_percent ?? 0}%</small>`}</td>
        <td><span class="${r.status === 'published' ? 'ok' : r.status === 'below' ? 'warn' : ''}">${STATUS[r.status]}</span></td></tr>`;
    }).join('')}</tbody></table></div>`;
    if ($('#page')) $('#page').onchange = e => $('#rows').querySelectorAll('[data-c]').forEach(c => c.checked = e.target.checked);
    $('#rows').querySelectorAll('[data-a]').forEach(b => b.onclick = () => run(async () => {
      const r = rows[b.dataset.i];
      if (b.dataset.a === 'map') return mapDialog(r, refresh);
      modal(`Harga ${esc(r.supplier_sku)}, modal ${rp(r.supplier_cost)}`, ['selling_price'], { selling_price: r.custom_price }, v => call('price', { id: r.supplier_product_id, price: v.selling_price ?? '', active: r.is_active }));
    }, b));
  };
  const refresh = () => Promise.all([summary(), load()]);
  const bindStatus = el => el.querySelectorAll('[data-s]').forEach(b => b.onclick = () => run(() => { W.status = b.dataset.s; W.offset = 0; $('#flt [name=status]').value = W.status; return load(); }));
  bindStatus(box.querySelector('.chips'));
  $('#s1').onclick = e => run(async () => {
    if (!confirm('Sinkronkan katalog dari Melo? Harga jual dan mapping tidak diubah.')) return;
    const r = await syncAll(); if (!r) return;
    $('#out').innerHTML = `<div class="card">${r.total} SKU disinkronkan, ${r.baru} baru, ${r.harga_berubah} modal berubah${r.lengkap ? '' : '. Katalog tidak utuh, ulangi sinkron'}.</div>`;
    await refresh();
  }, e.target);
  $('#s3').onclick = () => run(globalRule);
  $('#flt').onsubmit = e => { e.preventDefault(); Object.assign(W, Object.fromEntries(new FormData(e.target)), { offset: 0 }); run(load); };
  box.querySelectorAll('#flt select').forEach(s => s.onchange = () => $('#flt').requestSubmit());
  $('#prev').onclick = () => { W.offset = Math.max(0, W.offset - 50); run(load); };
  $('#next').onclick = () => { W.offset += 50; run(load); };
  box.querySelectorAll('[data-b]').forEach(b => b.onclick = () => run(async () => {
    const act = b.dataset.b, all = $('#all').checked;
    let picked = [...$('#rows').querySelectorAll('[data-c]:checked')].map(c => rows[c.dataset.c]);
    if (act === 'approve' && !all) picked = picked.filter(r => !r.package_id && r.confidence);
    if (all && !W.game) throw new Error('Pilih satu game di filter dulu');
    if (!all && !picked.length) throw new Error(act === 'approve' ? 'Centang SKU yang punya saran mapping' : 'Centang SKU dulu');
    const scope = all ? `semua hasil filter game ${W.game}` : `${picked.length} SKU yang dicentang`;
    const unsure = picked.filter(r => r.confidence === 'cek').length;
    const ask = { approve: `Setujui saran mapping untuk ${scope}?${all ? ' Hanya saran "cocok" yang disimpan.' : unsure ? ` PERHATIAN: ${unsure} di antaranya berstatus perlu dicek.` : ''}`,
      activate: `Aktifkan ${scope}? Yang belum dipetakan atau belum punya harga valid dilewati.`,
      publish: `Publikasikan ${scope}? Game, produk, dan nominal terkait akan tampil di katalog publik. Hanya SKU aktif yang diproses.`,
      deactivate: `Nonaktifkan ${scope}? SKU hilang dari katalog.` }[act];
    if (!confirm(ask)) return;
    const body = act === 'approve' ? { ...W, all, items: picked.map(r => ({ id: r.supplier_product_id, key: r.match_key })) } : { ...W, all, mode: act, ids: picked.map(r => r.supplier_product_id) };
    const res = await call(act === 'approve' ? 'approve' : 'state', body);
    toast(`${res.berhasil} SKU diproses, ${res.dilewati} dilewati`); $('#all').checked = false; await refresh();
  }, b));
  await refresh();
}

async function draw() {
  const box = $('#adm'); if (!box) return;
  const mine = tab; box.innerHTML = '<div class="sk"></div>';
  try {
    if (tab === 'work') {
      await workspace(box);
    } else if (tab === 'stats') {
      const { last, ...s } = await call('stats'); if (mine !== tab) return;
      box.innerHTML = `<div class="grid">${Object.entries(s).map(([k, v]) => `<div class="card"><p>${k}</p><h2>${v}</h2></div>`).join('')}</div><p>${last ? `Sinkron terakhir: ${new Date(last.created_at).toLocaleString('id-ID')} (${last.status}) ${esc(last.details?.message || '')}` : 'Belum pernah sinkron.'}</p>`;
    } else if (tab === 'account') {
      box.innerHTML = `<form id="pw" class="card"><h3>Ganti kata sandi</h3>${pwField('current', 'Kata sandi lama', 'current-password')}${pwField('password', 'Kata sandi baru (minimal 12 karakter)', 'new-password')}${pwField('confirm', 'Ulangi kata sandi baru', 'new-password')}<p><button class="btn">Ganti kata sandi</button></p></form>`;
      $('#pw').onsubmit = e => { e.preventDefault(); const f = e.target, v = Object.fromEntries(new FormData(f)); run(async () => {
        if (v.password !== v.confirm) throw new Error('Ulangan kata sandi tidak sama');
        await call('password', { current: v.current, password: v.password }); f.reset(); toast('Kata sandi diganti. Sesi lain sudah dikeluarkan.'); }, e.submitter); };
    } else if (tab === 'public') {
      const [data, g] = await Promise.all([publicRows(), listAll('np_games')]);
      if (mine !== tab) return;
      const names = new Map(g.map(x => [x.id, x.name]));
      let shown = 0;
      box.innerHTML = `<p>${data.length} nominal dibaca halaman publik.</p><div id="pub"></div><p><button class="chip" id="pubmore">Muat lagi</button></p>`;
      const more = () => {
        $('#pub').insertAdjacentHTML('beforeend', data.slice(shown, shown += 50).map(r => `<div class="card row"><span>${esc(names.get(r.game_id) ?? '?')}: ${esc(r.package_name)}</span><span class="price">${rp(r.selling_price)}</span></div>`).join(''));
        $('#pubmore').hidden = shown >= data.length;
      };
      $('#pubmore').onclick = more; more();
      if (!data.length) $('#pub').innerHTML = empty('Katalog publik masih kosong. Buka Kelola SKU untuk mapping, harga, aktivasi, dan publikasi.');
    } else if (tab === 'melo') {
      box.innerHTML = `<p>Mode: CATALOG_SYNC_ONLY. Pengiriman order dikunci.</p><p><button class="btn" data-m="check">Cek koneksi</button> <button class="btn" data-m="sync">Sinkron katalog</button> <button class="btn" data-m="balance">Sinkron saldo</button></p><div id="out"></div>`;
      box.querySelectorAll('[data-m]').forEach(b => b.onclick = () => run(async () => {
        const a = b.dataset.m; if (a === 'sync' && !confirm('Sinkronkan katalog dari Melo?')) return;
        $('#out').innerHTML = '<div class="card" role="status">Memproses, mohon tunggu…</div>';
        let r;
        try { r = a === 'sync' ? await syncAll() : await call(a); }
        catch (e) { $('#out').innerHTML = `<div class="card" role="alert">Gagal: ${esc(e.message)}</div>`; throw e; }
        if (!r) return;
        $('#out').innerHTML = `<div class="card">${a === 'check' ? `Terhubung. Tier ${esc(r.tier.name)}, saldo ${rp(r.h2h_balance)}, akun ${r.is_sandbox_mode ? 'Sandbox' : 'Production'}` : a === 'sync' ? `${r.total} SKU disinkronkan (${r.baru} baru, ${r.harga_berubah} harga modal berubah)${r.lengkap ? '' : '. Katalog dari Melo tidak utuh, sinkronkan ulang.'}` : `Saldo ${rp(r.h2h_balance)}`}</div>`;
      }, b));
    } else {
      box.innerHTML = `<input id="aq" type="search" placeholder="Cari lalu Enter" aria-label="Cari">${FIELDS[tab] && tab !== 'np_suppliers' ? '<p><button class="btn" id="add">Tambah</button></p>' : ''}${tab === 'price' ? '<p><button class="chip" id="bulk">Aktivasi per game</button></p>' : ''}<div id="rows"></div><p><button class="chip" id="more" hidden>Muat lagi</button></p>`;
      const isSku = mine === 'sku' || mine === 'price', size = isSku ? 50 : 200;
      let rows = [];
      const load = async more => {
        const q = $('#aq')?.value, page = await call('list', { table: isSku ? 'sku' : mine, q, offset: more ? rows.length : 0 }); if (mine !== tab) return;
        rows = more ? rows.concat(page) : page;
        $('#more').hidden = page.length < size;
        $('#rows').innerHTML = rows.map((r, i) => {
          if (!isSku) return `<div class="card row"><span>${esc(r.name)} ${r.is_active ? '' : '<small>(nonaktif)</small>'}${mine === 'np_price_rules' ? `<br><small>${SOURCE[r.applies_to]}: ${r.margin_percent}% + ${rp(r.fixed_margin)}, minimal ${rp(r.min_margin)}</small>` : ''}</span><button class="chip" data-i="${i}" data-a="edit">Edit</button></div>`;
          const cost = +r.supplier_cost, price = r.effective_price == null ? null : +r.effective_price;
          const synced = r.last_synced_at ? new Date(r.last_synced_at).toLocaleString('id-ID') : 'belum pernah';
          return `<div class="card row"><span>${esc(r.game_name_raw)}: ${esc(r.supplier_product_name)}<br><small>${esc(r.supplier_sku)}, ${esc(r.supplier_name)}${r.supplier_active ? '' : ' (supplier nonaktif)'}, ${esc(r.supplier_status)}, sinkron ${synced}<br>Modal ${rp(cost)}${price == null ? ', belum ada harga' : `, jual ${rp(price)} (${SOURCE[r.price_source]}), margin ${rp(price - cost)} (${r.margin_percent ?? 0}%)`}${price != null && price < cost ? ' <b>Peringatan: di bawah modal</b>' : ''}<br>${r.publishable ? 'Tampil di katalog' : 'Tidak tampil'}${r.is_active ? ', SKU aktif' : ', SKU nonaktif'}. ${r.package_id ? 'Dipetakan: ' + esc(r.package_name) : 'Belum dipetakan'}</small></span>
            <span>${mine === 'price' ? `<button class="chip" data-i="${i}" data-a="price">Atur harga</button>` : `<button class="chip" data-i="${i}" data-a="map">Petakan</button> <button class="chip" data-i="${i}" data-a="${r.package_id ? 'unmap' : 'import'}">${r.package_id ? 'Lepas' : 'Impor'}</button>`}</span></div>`;
        }).join('') || empty('Belum ada data.');
        $('#rows').querySelectorAll('[data-a]').forEach(b => b.onclick = () => run(async () => {
          const r = rows[b.dataset.i], a = b.dataset.a;
          if (a === 'edit') return modal('Edit', FIELDS[mine].split(' '), mine === 'np_price_rules' ? { ...r, target: `${r.applies_to}:${r.target_id ?? ''}` } : r, row => call('save', { table: mine, id: r.id, row }));
          const id = r.supplier_product_id;
          if (a === 'price') return modal(`Modal ${rp(r.supplier_cost)}`, ['selling_price', 'is_active'], { selling_price: r.custom_price, is_active: r.is_active }, v => call('price', { id, price: v.selling_price ?? '', active: v.is_active }));
          if (a === 'map') return modal('Petakan ke nominal', ['package_id'], {}, v => call('map', { id, package_id: v.package_id }));
          if (a === 'unmap' && !confirm('Lepas mapping ini?')) return;
          await call(a, { id }); toast('Berhasil'); await load();
        }, b));
      };
      if ($('#bulk')) $('#bulk').onclick = () => run(() => modal('Aktivasi semua SKU satu game', ['game_id', 'is_active'], {}, async v => { const r = await call('bulk', { game_id: v.game_id, active: v.is_active }); alert(`${r.total} SKU diubah, ${r.dilewati} dilewati karena belum ada harga valid.`); }));
      $('#aq').onkeydown = e => e.key === 'Enter' && run(() => load());
      $('#more').onclick = e => run(() => load(true), e.target);
      if ($('#add')) $('#add').onclick = () => run(() => modal('Tambah', FIELDS[mine].split(' '), { is_active: false, target: 'all:' }, row => call('save', { table: mine, row })));
      await load();
    }
  } catch (e) {
    if (mine !== tab) return;
    if (e.status === 401) return npAdmin();
    box.innerHTML = empty(`${esc(e.message)}<br><button class="btn" id="again">Coba lagi</button>`);
    $('#again').onclick = draw;
  }
}

const onAdmin = () => location.hash.split('/')[1] === 'admin';
const pwField = (name, label, autocomplete) => `<label>${label}<input name="${name}" type="password" autocomplete="${autocomplete}" maxlength="128" required></label>`;
function loginForm() {
  view.innerHTML = `<form id="login" class="glass"><h2>Masuk admin</h2><label>Email admin<input name="email" type="email" autocomplete="username" required></label>${pwField('password', 'Kata sandi admin', 'current-password')}<p><button class="btn">Masuk</button></p></form>`;
  $('#login').onsubmit = e => { e.preventDefault(); const body = Object.fromEntries(new FormData(e.target)); run(async () => { await call('login', body); if (onAdmin()) await npAdmin(); }, e.submitter); };
}
function setupForm() {
  view.innerHTML = `<form id="setup" class="glass"><h2>Buat akun admin pertama</h2><p>Hanya untuk pemilik. Email diambil dari pengaturan server.</p>${pwField('token', 'Kunci setup', 'off')}${pwField('password', 'Kata sandi baru (minimal 12 karakter)', 'new-password')}${pwField('confirm', 'Ulangi kata sandi', 'new-password')}<p><button class="btn">Buat akun</button></p></form>`;
  $('#setup input[name=token]').maxLength = 512;
  $('#setup').onsubmit = e => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); run(async () => {
    if (v.password !== v.confirm) throw new Error('Ulangan kata sandi tidak sama');
    await call('setup', { token: v.token, password: v.password }); toast('Akun dibuat. Silakan masuk.'); location.hash = '#/admin'; }, e.submitter); };
}
async function logout() {
  try { await call('logout'); } catch (e) { if (e.status !== 401) return toast('Gagal keluar, sesi masih aktif. Coba lagi.'); }
  tab = 'stats'; if (onAdmin()) npAdmin();
}

let visit = 0;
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
  view.innerHTML = `<h2>Control Center</h2><p>${esc(me.email)}</p><div class="adm"><aside class="chips" aria-label="Menu admin">${Object.entries(TABS).map(([k, v]) => `<button class="chip ${k === tab ? 'on' : ''}" data-t="${k}">${v}</button>`).join('')}<button class="chip" id="out-btn">Keluar</button></aside><section id="adm"></section></div>`;
  view.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; view.querySelectorAll('[data-t]').forEach(x => x.classList.toggle('on', x === b)); draw(); });
  $('#out-btn').onclick = logout;
  draw();
};
