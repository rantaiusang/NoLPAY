const $ = s => document.querySelector(s);
const view = $('#view'), cfg = window.NP_CONFIG || {};
const db = cfg.url && cfg.anonKey && window.supabase ? supabase.createClient(cfg.url, cfg.anonKey) : null;
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const rp = n => new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(n);
const empty = t => `<div class="empty">${t}</div>`;
const retry = t => empty(`<h3>${t}</h3><p>Daftar ini terisi otomatis setelah produk diaktifkan.</p><button class="btn" data-retry>Coba lagi</button>`);
const art = `<svg class="art" viewBox="0 0 320 220" aria-hidden="true"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#2ee6d6"/><stop offset="1" stop-color="#3d7bff"/></linearGradient></defs><path fill="url(#g)" d="M85 55h150c42 0 62 45 68 92 6 45-32 62-58 30l-22-27H97l-22 27c-26 32-64 15-58-30 6-47 26-92 68-92Z"/><path stroke="#07101f" stroke-width="12" stroke-linecap="round" d="M82 92v36M64 110h36"/><g fill="#07101f"><circle cx="230" cy="96" r="9"/><circle cx="252" cy="118" r="9"/></g><path fill="#eef4fb" d="m160 8 14 20-14 20-14-20Z"/></svg>`;
let cache;
const pick = { q: '', cat: '' };

// Supabase membatasi jumlah baris per permintaan, jadi katalog diambil bertahap.
// Satu nominal bisa punya beberapa SKU supplier: ambil prioritas terkecil, lalu harga termurah.
async function publicRows() {
  const all = [];
  for (;;) {
    const { data, error } = await db.from('np_public_catalog').select('package_id,package_name,game_id,selling_price,priority,image_url')
      .gt('selling_price', 0).order('package_id').order('priority').order('selling_price').range(all.length, all.length + 999);
    if (error) throw error;
    if (!data.length) break;
    all.push(...data);
  }
  const seen = new Set();
  return all.filter(r => !seen.has(r.package_id) && seen.add(r.package_id)).sort((a, b) => a.priority - b.priority || a.selling_price - b.selling_price);
}

async function load() {
  if (cache) return cache;
  if (!db) throw new Error('Supabase belum dikonfigurasi. Isi config.js.');
  const [packs, ...res] = await Promise.all([
    publicRows(),
    db.from('np_game_categories').select('id,name').eq('is_active',true).order('sort_order'),
    db.from('np_games').select('id,category_id,name,slug,publisher,logo_url,banner_url,description').eq('is_active',true).order('sort_order')
  ]);
  const bad = res.find(r => r.error); if (bad) throw bad.error;
  const [cats, games] = res.map(r => r.data);
  return cache = { cats, games, packs };
}

function cards(games, packs) {
  if (!games.length) return retry('Belum ada game yang bisa ditampilkan');
  return `<div class="grid">${games.map(g => {
    const prices = packs.filter(p => p.game_id === g.id).map(p => +p.selling_price);
    return `<a class="card" href="#/game/${encodeURIComponent(g.slug)}">${g.logo_url || g.banner_url ? `<img loading="lazy" alt="" src="${esc(g.logo_url || g.banner_url)}">` : `<i>${esc(g.name[0])}</i>`}
      <h3>${esc(g.name)}</h3>${prices.length ? `<span class="price">Mulai ${rp(Math.min(...prices))}</span>` : '<p>Belum tersedia</p>'}</a>`;
  }).join('')}</div>`;
}

function home({ cats, games, packs }) {
  view.innerHTML = `<section class="hero glass"><div><h1>Your Game. Your Power. Your NOL PAY.</h1>
    <p>Top up game favorit dengan pengalaman digital yang cepat, praktis, dan nyaman.</p>
    <form id="find"><input type="search" placeholder="Cari game" aria-label="Cari game"><button class="btn">Cari</button></form></div>${art}</section>
    ${cats.length ? `<h2>Kategori</h2><div class="chips">${cats.map(c => `<a class="chip" href="#/katalog" data-cat="${esc(c.id)}">${esc(c.name)}</a>`).join('')}</div>` : ''}
    <h2>Game pilihan</h2>${cards(games.slice(0, 8), packs)}
    <aside class="promo"><h3>Promo NOL PAY</h3><p>Penawaran resmi akan diumumkan di sini.</p></aside>
    <h2>Kenapa NOL PAY</h2><div class="perks">${[['Harga jelas','Nominal dan harga terlihat sebelum Anda melanjutkan.'],['Tanpa password game','Cukup ID pemain, akun Anda tetap milik Anda.'],['Status terpisah','Pembayaran dan pengiriman top up dicatat sendiri-sendiri.']].map(([t,d]) => `<div class="card"><h3>${t}</h3><p>${d}</p></div>`).join('')}</div>
    <h2>Cara top up</h2><ol class="steps"><li>Pilih game</li><li>Pilih nominal dan isi ID pemain</li><li>Tinjau pesanan</li><li>Bayar</li><li>Pantau status</li></ol>
    <a class="btn" href="#/katalog">Lihat katalog</a>`;
  $('#find').onsubmit = e => { e.preventDefault(); pick.q = e.target[0].value; location.hash = '#/katalog'; };
  view.querySelectorAll('[data-cat]').forEach(x => x.onclick = () => pick.cat = x.dataset.cat);
}

function catalog({ cats, games, packs }) {
  view.innerHTML = `<h2>Katalog game</h2><input id="q" type="search" placeholder="Cari game" aria-label="Cari game">
    <div class="chips">${[{id:'',name:'Semua'}, ...cats].map((c,i) => `<button class="chip ${i?'':'on'}" data-id="${esc(c.id)}">${esc(c.name)}</button>`).join('')}</div><div id="list"></div>`;
  let cat = pick.cat;
  $('#q').value = pick.q;
  view.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x.dataset.id === cat));
  pick.q = pick.cat = '';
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
    <h2>Ringkasan</h2><p id="sum">Belum ada nominal dipilih.</p><button class="btn" id="review">Tinjau pesanan</button><div id="check" role="status"></div>`;
  let chosen;
  $('#review').onclick = () => {
    const bad = [...view.querySelectorAll('input')].find(i => !i.checkValidity() || (i.required && !i.value.trim()));
    if (bad) { bad.focus(); return $('#check').innerHTML = empty('Lengkapi data akun dulu.'); }
    if (!chosen) return $('#check').innerHTML = empty('Pilih nominal dulu.');
    $('#check').innerHTML = `<div class="card"><h3>${esc(g.name)}</h3><p>${[...view.querySelectorAll('input')].map(i => `${esc(i.labels[0].textContent)}: ${esc(i.value)}`).join('<br>')}</p><p class="price">${esc(chosen.package_name)}, ${rp(chosen.selling_price)}</p><p>Pembayaran belum aktif. Belum ada pesanan yang dibuat.</p></div>`;
  };
  view.querySelectorAll('[data-p]').forEach(b => b.onclick = () => {
    view.querySelectorAll('[data-p]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    const p = chosen = list.find(x => x.package_id === b.dataset.p);
    $('#check').innerHTML = '';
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
  if (page === 'admin') return window.npAdmin ? window.npAdmin() : view.innerHTML = empty('Halaman admin gagal dimuat. Muat ulang halaman ini.');
  if (page === 'bantuan') return view.innerHTML = `<h2>Pusat bantuan</h2><details class="card"><summary>Bagaimana cara top up?</summary><p>Pilih game, pilih nominal, isi ID pemain, lalu tinjau pesanan. Pembayaran belum dibuka.</p></details><details class="card"><summary>Di mana menemukan ID pemain?</summary><p>Umumnya di halaman profil dalam game. Salin persis, termasuk Server ID jika diminta.</p></details><details class="card"><summary>Apakah akun saya aman?</summary><p>NOL PAY tidak meminta password atau kode OTP game. Jangan berikan kepada siapa pun.</p></details><details class="card"><summary>Apa arti status pesanan?</summary><p>Pembayaran diterima belum berarti top up selesai. Pesanan selesai hanya jika supplier menyatakan berhasil.</p></details><details class="card"><summary>Bagaimana menghubungi bantuan?</summary><p>Tiket bantuan akan tersedia setelah fitur akun dibuka.</p></details>`;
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
view.addEventListener('click', e => { if (e.target.closest('[data-retry]')) { cache = null; route(); } });
addEventListener('hashchange', route);
route();
