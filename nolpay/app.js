const $ = s => document.querySelector(s);
const view = $('#view'), cfg = window.NP_CONFIG || {};
const db = cfg.url && cfg.anonKey && window.supabase ? supabase.createClient(cfg.url, cfg.anonKey) : null;
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const rp = n => new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(n);
const empty = t => `<div class="empty">${t}</div>`;
let cache;

async function load() {
  if (cache) return cache;
  if (!db) throw new Error('Supabase belum dikonfigurasi. Isi config.js.');
  const res = await Promise.all([
    db.from('np_game_categories').select('id,name').eq('is_active',true).order('sort_order'),
    db.from('np_games').select('id,category_id,name,slug,publisher,logo_url,description').eq('is_active',true).order('sort_order'),
    db.from('np_public_catalog').select('package_id,package_name,game_id,selling_price,priority').gt('selling_price',0).order('priority')
  ]);
  const bad = res.find(r => r.error); if (bad) throw bad.error;
  const [cats, games, rows] = res.map(r => r.data);
  const seen = new Set(); // satu paket bisa punya lebih dari satu supplier
  const packs = rows.filter(r => !seen.has(r.package_id) && seen.add(r.package_id));
  return cache = { cats, games, packs };
}

function cards(games, packs) {
  if (!games.length) return empty('Belum ada game yang cocok.');
  return `<div class="grid">${games.map(g => {
    const prices = packs.filter(p => p.game_id === g.id).map(p => +p.selling_price);
    return `<a class="card" href="#/game/${encodeURIComponent(g.slug)}">${g.logo_url ? `<img loading="lazy" alt="" src="${esc(g.logo_url)}">` : `<i>${esc(g.name[0])}</i>`}
      <h3>${esc(g.name)}</h3>${prices.length ? `<span class="price">Mulai ${rp(Math.min(...prices))}</span>` : '<p>Belum tersedia</p>'}</a>`;
  }).join('')}</div>`;
}

function home({ games, packs }) {
  const ready = games.filter(g => packs.some(p => p.game_id === g.id)).slice(0, 8);
  view.innerHTML = `<section class="hero"><div><h1>Your Game. Your Power. Your NOL PAY.</h1>
    <p>Top up game favorit dengan pengalaman digital yang cepat, praktis, dan nyaman.</p>
    <a class="btn" href="#/katalog">Mulai top up</a></div>
    <ol class="steps"><li>Pilih game dan nominal</li><li>Isi ID pemain</li><li>Bayar lewat Duitku</li><li>Supplier memproses pesanan</li><li>Cek hasilnya di riwayat</li></ol></section>
    <h2>Siap di-top up</h2>${ready.length ? cards(ready, packs) : empty('Produk sedang disiapkan. Silakan kembali lagi.')}`;
}

function catalog({ cats, games, packs }) {
  view.innerHTML = `<h2>Katalog game</h2><input id="q" type="search" placeholder="Cari game" aria-label="Cari game">
    <div class="chips">${[{id:'',name:'Semua'}, ...cats].map((c,i) => `<button class="chip ${i?'':'on'}" data-id="${esc(c.id)}">${esc(c.name)}</button>`).join('')}</div><div id="list"></div>`;
  let cat = '';
  const draw = () => $('#list').innerHTML = cards(games.filter(g => (!cat || g.category_id === cat) && g.name.toLowerCase().includes($('#q').value.trim().toLowerCase())), packs);
  $('#q').oninput = draw;
  view.querySelectorAll('.chip').forEach(b => b.onclick = () => {
    cat = b.dataset.id;
    view.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x === b));
    draw();
  });
  draw();
}

async function detail({ games, packs }, slug, stale) {
  const g = games.find(x => x.slug === slug);
  if (!g) return view.innerHTML = empty('Game tidak ditemukan. <a href="#/katalog">Kembali ke katalog</a>');
  const { data: fields, error } = await db.from('np_game_fields').select('field_key,label,placeholder,field_type,is_required').eq('game_id', g.id).order('sort_order');
  if (error) throw error;
  if (stale()) return;
  const list = packs.filter(p => p.game_id === g.id);
  view.innerHTML = `<h2>${esc(g.name)}</h2><p>${esc(g.publisher)}</p><p>${esc(g.description)}</p>
    <h2>Data akun</h2>${fields.map(f => `<label for="f-${esc(f.field_key)}">${esc(f.label)}</label><input id="f-${esc(f.field_key)}" type="text" ${f.field_type==='number'?'inputmode="numeric"':''} placeholder="${esc(f.placeholder)}" ${f.is_required?'required':''}>`).join('') || empty('Kolom ID belum diatur.')}
    <h2>Pilih nominal</h2>${list.length ? `<div class="grid">${list.map(p => `<button class="card" aria-pressed="false" data-p="${esc(p.package_id)}">${esc(p.package_name)}<br><span class="price">${rp(p.selling_price)}</span></button>`).join('')}</div>` : empty('Belum ada nominal yang tersedia.')}
    <h2>Ringkasan</h2><p id="sum">Belum ada nominal dipilih.</p><button class="btn" disabled>Checkout belum dibuka</button>`;
  view.querySelectorAll('[data-p]').forEach(b => b.onclick = () => {
    view.querySelectorAll('[data-p]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    const p = list.find(x => x.package_id === b.dataset.p);
    $('#sum').textContent = `${p.package_name}: ${rp(p.selling_price)} (belum termasuk biaya pembayaran)`;
  });
}

let turn = 0;
async function route() {
  const mine = ++turn, stale = () => mine !== turn;
  const [, page = '', slug] = location.hash.split('/');
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.hash === `#/${page === 'game' ? 'katalog' : page}`));
  view.style.animation = 'none'; view.offsetHeight; view.style.animation = '';
  scrollTo(0, 0);
  if (page === 'bantuan') return view.innerHTML = `<h2>Bantuan</h2><h3>Di mana menemukan ID pemain?</h3><p>Biasanya di halaman profil dalam game.</p><h3>Apakah NOL PAY meminta password game?</h3><p>Tidak. Jangan berikan password kepada siapa pun.</p>`;
  view.innerHTML = '<div class="grid" style="margin-top:32px"><div class="sk"></div><div class="sk"></div></div>';
  try {
    const data = await load(); if (stale()) return;
    if (page === 'katalog') catalog(data);
    else if (page === 'game') await detail(data, decodeURIComponent(slug || ''), stale);
    else home(data);
  } catch (e) {
    if (stale()) return;
    console.error(e);
    view.innerHTML = empty(`Data belum bisa dimuat. ${db ? 'Periksa koneksi Anda.' : esc(e.message)}<br><br><button class="btn" id="retry">Coba lagi</button>`);
    $('#retry').onclick = route;
  }
}
addEventListener('hashchange', route);
route();
