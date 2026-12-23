const TABS = { stats:'Ringkasan', np_games:'Game', np_game_categories:'Kategori', np_game_products:'Produk', np_game_packages:'Nominal', sku:'SKU & harga', np_suppliers:'Supplier', melo:'Melo' };
const FIELDS = { np_games:'name slug category_id publisher logo_url banner_url description sort_order is_active', np_game_categories:'name slug sort_order is_active',
  np_game_products:'game_id name slug product_type sort_order is_active', np_game_packages:'game_product_id name nominal_value nominal_unit display_order is_active', np_suppliers:'name is_active' };
const FK = { category_id:'np_game_categories', game_id:'np_games', game_product_id:'np_game_products', package_id:'np_game_packages' };
let tab = 'stats';

async function call(action, extra = {}) {
  const { data, error } = await db.functions.invoke('np-admin', { body: { action, ...extra } });
  if (!error) return data;
  const body = await error.context?.json?.().catch(() => null);
  throw new Error(body?.error || error.message);
}
function toast(t) { const d = document.createElement('div'); d.className = 'toast'; d.role = 'status'; d.textContent = t; document.body.append(d); setTimeout(() => d.remove(), 4000); }
async function run(fn, btn) { if (btn) btn.disabled = true; try { await fn(); } catch (e) { toast(e.message); } finally { if (btn) btn.disabled = false; } }

async function modal(title, fields, row, save) {
  const inputs = await Promise.all(fields.map(async k => {
    const v = row[k] ?? '';
    if (k === 'is_active') return `<label><input type="checkbox" name="${k}" ${row[k] ? 'checked' : ''}> Aktif</label>`;
    if (FK[k]) { const o = await call('list', { table: FK[k] }); return `<label>${k}<select name="${k}"><option value="">Pilih</option>${o.map(x => `<option value="${x.id}" ${x.id === v ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>`; }
    return `<label>${k}<input name="${k}" value="${esc(v)}"></label>`;
  }));
  const d = document.createElement('dialog');
  d.innerHTML = `<form method="dialog"><h3>${title}</h3>${inputs.join('')}<p><button class="btn" value="ok">Simpan</button> <button class="chip" value="">Batal</button></p></form>`;
  document.body.append(d); d.showModal();
  d.onclose = () => { d.remove(); if (d.returnValue !== 'ok') return;
    const out = {}; for (const k of fields) { const el = d.querySelector(`[name="${k}"]`); out[k] = el.type === 'checkbox' ? el.checked : (el.value.trim() === '' ? (k.includes('order') ? 0 : null) : el.value.trim()); }
    run(async () => { await save(out); toast('Tersimpan'); draw(); }); };
}

async function draw() {
  const box = $('#adm'); if (!box) return;
  const mine = tab; box.innerHTML = '<div class="sk"></div>';
  try {
    if (tab === 'stats') {
      const { last, ...s } = await call('stats'); if (mine !== tab) return;
      box.innerHTML = `<div class="grid">${Object.entries(s).map(([k, v]) => `<div class="card"><p>${k}</p><h2>${v}</h2></div>`).join('')}</div><p>${last ? `Sinkron terakhir: ${new Date(last.created_at).toLocaleString('id-ID')} (${last.status}) ${esc(last.details.message || '')}` : 'Belum pernah sinkron.'}</p>`;
    } else if (tab === 'melo') {
      box.innerHTML = `<p>Mode: CATALOG_SYNC_ONLY. Pengiriman order dikunci.</p><p><button class="btn" data-m="check">Cek koneksi</button> <button class="btn" data-m="sync">Sinkron katalog</button> <button class="btn" data-m="balance">Sinkron saldo</button></p><div id="out"></div>`;
      box.querySelectorAll('[data-m]').forEach(b => b.onclick = () => run(async () => {
        const a = b.dataset.m; if (a === 'sync' && !confirm('Sinkronkan katalog dari Melo?')) return;
        const r = await call(a);
        $('#out').innerHTML = `<div class="card">${a === 'check' ? `Terhubung. Tier ${esc(r.tier.name)}, saldo ${rp(r.h2h_balance)}, akun ${r.is_sandbox_mode ? 'Sandbox' : 'Production'}` : a === 'sync' ? `${r.total} SKU disinkronkan` : `Saldo ${rp(r.h2h_balance)}`}</div>`;
      }, b));
    } else {
      box.innerHTML = `<input id="aq" type="search" placeholder="Cari lalu Enter" aria-label="Cari">${tab !== 'sku' && tab !== 'np_suppliers' ? '<p><button class="btn" id="add">Tambah</button></p>' : ''}<div id="rows"></div>`;
      const load = async () => {
        const rows = await call('list', { table: mine, q: $('#aq')?.value }); if (mine !== tab) return;
        $('#rows').innerHTML = rows.map((r, i) => {
          if (mine !== 'sku') return `<div class="card row"><span>${esc(r.name)} ${r.is_active ? '' : '<small>(nonaktif)</small>'}</span><button class="chip" data-i="${i}" data-a="edit">Edit</button></div>`;
          const s = [r.np_product_settings].flat()[0], m = [r.np_package_supplier_map].flat()[0], cost = +r.supplier_cost, margin = s?.selling_price != null ? s.selling_price - cost : null;
          return `<div class="card row"><span>${esc(r.game_name_raw)}: ${esc(r.supplier_product_name)}<br><small>${esc(r.supplier_sku)}, ${esc(r.supplier_status)}. Modal ${rp(cost)}${margin == null ? '' : `, jual ${rp(s.selling_price)}, margin ${rp(margin)} (${cost ? (margin / cost * 100).toFixed(1) : 0}%)`}${s?.is_active ? ', aktif' : ''}<br>${m ? 'Dipetakan: ' + esc(m.np_game_packages.name) : 'Belum dipetakan'}</small></span>
            <span><button class="chip" data-i="${i}" data-a="price">Harga</button> <button class="chip" data-i="${i}" data-a="map">Petakan</button> <button class="chip" data-i="${i}" data-a="${m ? 'unmap' : 'import'}">${m ? 'Lepas' : 'Impor'}</button></span></div>`;
        }).join('') || empty('Belum ada data.');
        $('#rows').querySelectorAll('[data-a]').forEach(b => b.onclick = () => run(async () => {
          const r = rows[b.dataset.i], a = b.dataset.a;
          if (a === 'edit') return modal('Edit', FIELDS[mine].split(' '), r, row => call('save', { table: mine, id: r.id, row }));
          if (a === 'price') { const s = [r.np_product_settings].flat()[0] || {}; return modal(`Modal ${rp(r.supplier_cost)}`, ['selling_price', 'is_active'], s, v => call('price', { id: r.id, price: v.selling_price ?? '', active: v.is_active })); }
          if (a === 'map') return modal('Petakan ke nominal', ['package_id'], {}, v => call('map', { id: r.id, package_id: v.package_id }));
          if (a === 'unmap' && !confirm('Lepas mapping ini?')) return;
          await call(a, { id: r.id }); toast('Berhasil'); await load();
        }, b));
      };
      $('#aq').onkeydown = e => e.key === 'Enter' && run(load);
      if ($('#add')) $('#add').onclick = () => run(() => modal('Tambah', FIELDS[mine].split(' '), { is_active: false }, row => call('save', { table: mine, row })));
      await load();
    }
  } catch (e) { if (mine === tab) box.innerHTML = empty(esc(e.message)); }
}

window.npAdmin = async () => {
  if (!db) return view.innerHTML = empty('Supabase belum dikonfigurasi.');
  const { data: { session } } = await db.auth.getSession();
  if (!session) {
    view.innerHTML = `<form id="login" class="glass"><h2>Masuk admin</h2><label>Email<input name="email" type="email" required></label><label>Kata sandi<input name="password" type="password" required></label><p><button class="btn">Masuk</button></p></form>`;
    $('#login').onsubmit = e => { e.preventDefault(); run(async () => { const { error } = await db.auth.signInWithPassword(Object.fromEntries(new FormData(e.target))); if (error) throw error; npAdmin(); }, e.submitter); };
    return;
  }
  view.innerHTML = `<h2>Control Center</h2><div class="adm"><aside class="chips">${Object.entries(TABS).map(([k, v]) => `<button class="chip ${k === tab ? 'on' : ''}" data-t="${k}">${v}</button>`).join('')}<button class="chip" id="out-btn">Keluar</button></aside><section id="adm"></section></div>`;
  view.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; view.querySelectorAll('[data-t]').forEach(x => x.classList.toggle('on', x === b)); draw(); });
  $('#out-btn').onclick = async () => { await db.auth.signOut(); npAdmin(); };
  draw();
};
