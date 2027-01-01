const $ = s => document.querySelector(s);
const view = $('#view'), cfg = window.NP_CONFIG || {};
const db = cfg.url && cfg.anonKey && window.supabase ? supabase.createClient(cfg.url, cfg.anonKey) : null;
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const rp = n => new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(n);
// nama nominal apa adanya dari katalog, hanya kata "Diamond(s)" yang dimiringkan
const packName = n => esc(n);
// ringkasan nominal di kartu: jumlah yang didapat beserta harganya, termurah dulu
const empty = t => `<div class="empty">${t}</div>`;
const retry = t => empty(`<h3>${t}</h3><p>Daftar ini terisi otomatis setelah produk dipublikasikan.</p><button class="btn" data-retry>Coba lagi</button>`);

// ikon kategori; admin memilih salah satu kunci ini
const CAT_ICONS = {
  game: ['Game', '<rect x="2" y="6" width="20" height="12" rx="4"/><path d="M6 12h4M8 10v4M15 13h.01M18 11h.01"/>'],
  gift: ['Gift card', '<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M3 12h18M12 8v13M12 8C9 8 7 7 7 5.500S9 3 12 8c3-5 5-4 5-2.500S15 8 12 8"/>'],
  social: ['Sosial media', '<path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5Z"/><path d="M9 11h.01M13 11h.01M17 11h.01"/>'],
  wallet: ['E-wallet', '<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M16 13h.01M3 10h18M6 6l10-3v3"/>'],
  phone: ['Pulsa & data', '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>'],
  bolt: ['Listrik / PLN', '<path d="M13 2 4 14h7l-1 8 9-12h-7Z"/>'],
  repeat: ['Langganan', '<path d="M17 2l4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3"/>'],
  box: ['Lainnya', '<path d="m12 2 9 5v10l-9 5-9-5V7Z"/><path d="m3 7 9 5 9-5M12 12v10"/>']
};
// hanya ikon bila kolom ikon kosong. Tidak dipakai untuk menentukan kategori produk.
const iconKey = c => CAT_ICONS[c?.icon] ? c.icon : [[/game/, 'game'], [/gift|voucher/, 'gift'], [/sosial|social/, 'social'], [/wallet|dompet/, 'wallet'], [/pulsa|data/, 'phone'], [/pln|listrik/, 'bolt'], [/langganan|subscri|stream/, 'repeat']].find(([re]) => re.test(c?.slug ?? ''))?.[1] ?? 'box';
const catIcon = c => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${CAT_ICONS[iconKey(c)][1]}</svg>`;

// gambar asli dipakai apa adanya; bila gagal dimuat dicoba kandidat berikutnya, lalu placeholder kategori
const imgUrl = u => typeof u === 'string' && /^(https?:\/\/|\/)/i.test(u.trim()) ? u.trim() : '';
function media(urls, cat, alt = '') {
  const list = [...new Set(urls.map(imgUrl).filter(Boolean))];
  return `<span class="media">${catIcon(cat)}${list.length ? `<img loading="lazy" decoding="async" src="${esc(list[0])}" alt="${esc(alt)}" data-next="${esc(JSON.stringify(list.slice(1)))}">` : ''}</span>`;
}
document.addEventListener('error', e => {
  const img = e.target; if (!img.matches?.('.media img')) return;
  const next = JSON.parse(img.dataset.next || '[]');
  img.parentElement.classList.remove('ok');
  if (!next.length) return img.remove();
  img.dataset.next = JSON.stringify(next.slice(1)); img.src = next[0];
}, true);
document.addEventListener('load', e => { if (e.target.matches?.('.media img')) e.target.parentElement.classList.add('ok'); }, true);
let cache;
const pick = { q: '' };

// Supabase membatasi jumlah baris per permintaan, jadi katalog diambil bertahap.
// Satu nominal bisa punya beberapa SKU supplier: ambil prioritas terkecil, lalu harga termurah.
// ambil halaman pertama, sisanya diambil bersamaan supaya cepat
async function fetchAll(query) {
  const first = await query().range(0, 999);
  if (first.error) throw first.error;
  const size = first.data.length;
  if (!size || size >= first.count) return first.data;
  const rest = await Promise.all(Array.from({ length: Math.ceil(first.count / size) - 1 },
    (_, i) => query().range((i + 1) * size, (i + 2) * size - 1)));
  const bad = rest.find(r => r.error); if (bad) throw bad.error;
  return first.data.concat(...rest.map(r => r.data));
}

async function publicRows() {
  const [all, thumbList] = await Promise.all([
    fetchAll(() => db.from('np_public_catalog').select('package_id,package_name,game_id,selling_price,priority,image_url', { count: 'exact' })
      .gt('selling_price', 0).order('package_id').order('priority').order('selling_price')),
    // thumbnail brand; bila view belum dimigrasi, katalog tetap tampil
    fetchAll(() => db.from('np_public_thumbnails').select('package_id,thumbnail_url', { count: 'exact' }).order('package_id')).catch(() => [])
  ]);
  const thumbs = new Map(thumbList.map(t => [t.package_id, t.thumbnail_url]));
  all.forEach(r => r.image_url ||= thumbs.get(r.package_id));
  const seen = new Set();
  return all.filter(r => !seen.has(r.package_id) && seen.add(r.package_id)).sort((a, b) => a.priority - b.priority || a.selling_price - b.selling_price);
}

async function load() {
  if (cache) return cache;
  if (!db) throw new Error('Supabase belum dikonfigurasi. Isi config.js.');
  const [packs, ...res] = await Promise.all([
    publicRows(),
    // select('*') agar ikon & deskripsi ikut terbaca bila kolomnya sudah ada
    db.from('np_game_categories').select('*').eq('is_active',true).order('sort_order'),
    db.from('np_games').select('id,category_id,name,slug,publisher,logo_url,banner_url,description').eq('is_active',true).order('sort_order')
  ]);
  const bad = res.find(r => r.error); if (bad) throw bad.error;
  const [allCats, allGames] = res.map(r => r.data);
  const byGame = new Map();
  packs.forEach(p => byGame.has(p.game_id) ? byGame.get(p.game_id).push(p) : byGame.set(p.game_id, [p]));
  const catById = new Map(allCats.map(c => [c.id, c]));
  // layak tampil: punya harga jual aktif, dan kategorinya (bila sudah diisi) aktif.
  // Produk tanpa kategori hanya muncul di "Semua", tidak dimasukkan ke kategori mana pun.
  const games = allGames.filter(g => byGame.has(g.id) && (!g.category_id || catById.has(g.category_id))).map(g => ({
    ...g, cat: catById.get(g.category_id), packs: byGame.get(g.id), min: Math.min(...byGame.get(g.id).map(p => +p.selling_price)) }));
  const cats = allCats.map(c => ({ ...c, total: games.filter(g => g.category_id === c.id).length })).filter(c => c.total);
  return cache = { cats, games };
}

const gameImages = g => [g.logo_url, ...g.packs.map(p => p.image_url), g.banner_url];
const catHref = c => `#/katalog/${encodeURIComponent(c.slug || c.id)}`;

function cards(games) {
  if (!games.length) return retry('Belum ada produk yang bisa ditampilkan');
  return `<div class="grid products">${games.map(g => `<a class="card product" href="#/produk/${encodeURIComponent(g.slug)}">
      ${media(gameImages(g), g.cat, g.name)}
      <strong>${esc(g.name)}</strong></a>`).join('')}</div>`;
}


// Pencarian pintar: paham singkatan (ml, ff), salah ketik, tanpa spasi, dan urutan kata bebas.
// Tambah sebutan lain di sini: [pola nama produk, 'sebutan1 sebutan2']
const ALIASES = [
  [/mobile ?legends?/, 'ml mlbb mobel'], [/free ?fire/, 'ff epep'], [/pubg/, 'pubgm uc'],
  [/genshin/, 'gi'], [/call of duty/, 'cod codm'], [/honor of kings/, 'hok'],
  [/valorant/, 'valo vp'], [/roblox/, 'robux'], [/higgs|domino/, 'chip domino'],
  [/telkomsel/, 'tsel simpati'], [/indosat/, 'im3 isat']
];
// kata yang tidak membantu pencarian
const SKIP = new Set(['top', 'up', 'topup', 'beli', 'isi', 'voucher', 'game']);
const words = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// jumlah salah ketik: huruf salah, kurang, lebih, atau tertukar
function typos(a, b) {
  const d = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    d[i] = [i];
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}
const near = (t, list) => {
  if (t.length < 4 || /\d/.test(t)) return false;
  const max = t.length < 8 ? 1 : 2;
  return list.some(w => w[0] === t[0] && (typos(t, w) <= max || typos(t, w.slice(0, t.length)) <= max));
};

function find(games, text) {
  const all = words(text);
  if (!all.length) return [...games];
  const useful = all.filter(t => !SKIP.has(t)), q = useful.length ? useful : all, joined = q.join('');
  const score = g => {
    const name = words(g.name), flat = name.join('');
    if (flat.startsWith(joined)) return 0;
    const info = [...name, ...words(g.publisher), ...words(g.cat?.name)];
    const alias = ALIASES.filter(([re]) => re.test(name.join(' '))).flatMap(([, a]) => a.split(' '));
    if (name.length > 1) alias.push(name.map(w => w[0]).join(''));
    if (alias.includes(joined)) return 1;
    if (flat.includes(joined) && joined.length > 2) return 2;
    let packs;
    const one = t => {
      if (name.some(w => w.startsWith(t)) || alias.includes(t)) return 1;
      if (info.some(w => w.startsWith(t)) || (t.length > 2 && flat.includes(t))) return 2;
      packs ??= g.packs.flatMap(p => words(p.package_name));
      if (t.length > 1 && packs.some(w => w.startsWith(t))) return 3;
      return near(t, info) ? 4 : near(t, packs) ? 5 : 9;
    };
    const s = Math.max(...q.map(one));
    // salah ketik pada nama yang ditulis tanpa spasi, misalnya "mobilelegnd"
    return s < 9 ? s : near(joined, [flat]) ? 4 : 9;
  };
  return games.map(g => [score(g), g]).filter(x => x[0] < 9)
    .sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name, 'id')).map(x => x[1]);
}

// saran produk muncul langsung saat mengetik
function suggest(form) {
  const input = form.querySelector('input'), box = document.createElement('div');
  box.className = 'suggest'; box.hidden = true; form.append(box);
  input.autocomplete = 'off';
  const draw = async () => {
    if (!input.value.trim()) return box.hidden = true;
    let data;
    try { data = await load(); } catch { return box.hidden = true; }
    if (!input.value.trim()) return box.hidden = true;
    const list = find(data.games, input.value).slice(0, 6);
    box.innerHTML = list.length
      ? list.map(g => `<a href="#/produk/${encodeURIComponent(g.slug)}">${media(gameImages(g), g.cat)}<span>${esc(g.name)}</span></a>`).join('')
      : '<p>Tidak ada produk yang cocok.</p>';
    box.hidden = false;
  };
  input.addEventListener('input', draw);
  input.addEventListener('focus', draw);
  form.addEventListener('focusout', e => { if (!form.contains(e.relatedTarget)) box.hidden = true; });
  form.addEventListener('keydown', e => { if (e.key === 'Escape') box.hidden = true; });
  box.addEventListener('mousedown', e => e.preventDefault());
  box.addEventListener('click', () => { box.hidden = true; input.value = ''; input.blur(); });
  form.addEventListener('submit', () => box.hidden = true);
}

// 3 slide gambar: banner produk bila ada, kalau tidak logonya
function slider(games) {
  const list = games.filter(g => gameImages(g).some(imgUrl)).slice(0, 3);
  if (!list.length) return '';
  return `<section class="slider" aria-label="Sorotan produk"><div class="slides">${list.map(g =>
    `<a class="slide" href="#/produk/${encodeURIComponent(g.slug)}">${media([g.banner_url, ...gameImages(g)], g.cat, g.name)}<strong>${esc(g.name)}</strong></a>`).join('')}</div>
    <div class="dots">${list.map((g, i) => `<button type="button" aria-label="Slide ${i + 1}"${i ? '' : ' class="on"'}></button>`).join('')}</div></section>`;
}

function runSlider() {
  const track = view.querySelector('.slides'); if (!track) return;
  const dots = [...view.querySelectorAll('.dots button')];
  const at = () => Math.round(track.scrollLeft / track.clientWidth);
  const go = i => track.scrollTo({ left: i * track.clientWidth, behavior: 'smooth' });
  let touched = 0;
  dots.forEach((d, i) => d.onclick = () => { touched = Date.now(); go(i); });
  track.onpointerdown = () => touched = Date.now();
  track.onscroll = () => dots.forEach((d, i) => d.classList.toggle('on', i === at()));
  const timer = setInterval(() => {
    if (!track.isConnected) return clearInterval(timer);
    if (Date.now() - touched > 8000 && !matchMedia('(prefers-reduced-motion: reduce)').matches) go((at() + 1) % dots.length);
  }, 4000);
}

// placeholder pencarian diketik seperti orang mengetik; berhenti saat kolom dipakai
function typing(input) {
  const text = 'Cari produk favoritmu';
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let i = 0, step = 1;
  const tick = () => {
    if (!input.isConnected) return;
    if (document.activeElement === input || input.value) { input.placeholder = text; i = 0; step = 1; return setTimeout(tick, 600); }
    i += step;
    input.placeholder = text.slice(0, i) + '|';
    let wait = step > 0 ? 70 + Math.random() * 80 : 35;
    if (i >= text.length) { step = -1; wait = 1600; }
    else if (i <= 0) { step = 1; wait = 400; }
    setTimeout(tick, wait);
  };
  tick();
}

// salinan ringan daftar produk beranda (tanpa harga) agar kunjungan berikutnya langsung tampil
const HOME_KEY = 'np_home';
const savedHome = () => { try { return JSON.parse(localStorage.getItem(HOME_KEY)) || null; } catch { return null; } };
function saveHome(games) {
  const light = utamaDulu(games).slice(0, 8).map(({ name, slug, logo_url, banner_url, cat, packs }) => ({ name, slug, logo_url, banner_url, cat,
    packs: packs.filter(p => p.image_url).slice(0, 1).map(p => ({ image_url: p.image_url })) }));
  try { localStorage.setItem(HOME_KEY, JSON.stringify(light)); } catch {}
}

const skeleton = n => `<div class="grid products loading" role="status" aria-label="Memuat">${'<div class="sk"></div>'.repeat(n)}</div>`;

// Sapaan beranda per waktu. Tambah/ubah kalimat di sini (usahakan maks. ±42 karakter agar muat di HP).
const SAPAAN = {
  tengahMalam: [ // 23.00 - 03.59
    'Belum tidur nih, Juragan? 👀',
    'Lah begadang lagi, Juragan? 😄',
    'Masih melek aja nih 🦉',
    'Satu match lagi, abis itu tidur ya 😴',
    'Sepi gini enak buat mabar 🎮',
    'Jangan kemaleman ya, Juragan ✌️',
  ],
  subuh: [ // 04.00 - 05.59
    'Udah bangun aja, Juragan? 😳',
    'Pagi buta udah mampir nih 😄',
    'Tumben bangun cepet 👀',
    'Melek dulu, baru top up 😆',
    'Masih adem nih, santai dulu ga sih 🍃',
    'Moga rezekinya lancar jaya ya 🤲',
  ],
  pagi: [ // 06.00 - 10.59
    'Good Pagi, Juragan! Udah sarapan? 🍳',
    'Ngopi dulu ga sih? ☕',
    'Gas, semangat hari ini 💪',
    'Tidurnya enak ga semalem? 😊',
    'Pagi-pagi udah mau mabar nih? 😏',
    'Moga hari ini hoki ya 🍀',
  ],
  siang: [ // 11.00 - 14.59
    'Udah makan belum, Juragan? 🍛',
    'Cuaca panas banget ga sih? 🥵',
    'Rehat bentar lah, Juragan 😌',
    'Es teh dulu biar adem 🧋',
    'Ngantuk ya? Mabar aja yuk 🎮',
    'Abis makan, enaknya santai 😎',
  ],
  sore: [ // 15.00 - 17.59
    'Sore, Juragan! Capek ga? ☺️',
    'Udah kelar belum kerjaannya? 👀',
    'Udah pulang nih? Santai dulu 🛵',
    'Sore gini enaknya ngapain ya? 🤔',
    'Ngemil sambil mabar yuk 🍟',
    'Gimana tadi, aman? 👌',
  ],
  malam: [ // 18.00 - 22.59
    'Met malem, Juragan! Mabar ga? 🤩',
    'Udah makan belum nih? 🍜',
    'Squad udah nungguin tuh 🔥',
    'Rebahan sambil push rank yuk 🛋️',
    'Gimana hari ini, aman? 😊',
    'Santai dulu, liat-liat aja juga boleh 🛒',
  ],
};

// bergiliran: semua kalimat tampil dulu sebelum ada yang terulang
function pilihSapaan(jam) {
  const slot = jam < 4 || jam >= 23 ? 'tengahMalam' : jam < 6 ? 'subuh' : jam < 11 ? 'pagi'
    : jam < 15 ? 'siang' : jam < 18 ? 'sore' : 'malam';
  const daftar = SAPAAN[slot], key = 'np_sapaan_' + slot;
  let i = Math.floor(Math.random() * daftar.length);
  try {
    const lama = localStorage.getItem(key);
    if (lama !== null) i = (Number(lama) + 1) % daftar.length;
    localStorage.setItem(key, i);
  } catch {}
  return daftar[i];
}

// kerangka beranda tampil langsung, tanpa menunggu data
function homeShell() {
  view.innerHTML = `<section class="hero"><h1 class="glow-title"><span>Mudah dicari</span><span>Harga transparan</span><span>Praktis digunakan</span></h1>
    <form class="herosearch" id="hero-search" role="search"><input type="search" name="q" placeholder="Cari produk favoritmu..." aria-label="Cari produk"><button class="btn">Cari</button></form></section>
    <div id="home-data">${skeleton(4)}</div>`;
  $('#hero-search').onsubmit = search;
  const jam = new Date().getHours();
  const sapaan = pilihSapaan(jam);
  document.querySelector('#sapaan')?.remove();
  const waktu = new Date().toTimeString().slice(0, 5);
  $('#hero-search').insertAdjacentHTML('beforebegin', `<div id="sapaan" role="status" aria-label="${sapaan}" style="display:flex;align-items:flex-end;justify-content:center;gap:6px;margin:0 auto 16px;text-align:left">
    <span style="position:relative;display:grid;white-space:nowrap;font-size:clamp(11px,3.4vw,15px);padding:10px 14px;border-radius:18px;background:#fff;color:#111;border:1px solid #e3e9ec;box-shadow:0 5px 0 #d5dee3,0 12px 24px rgba(7,26,34,.28);font-weight:500;line-height:1.5">
      <span aria-hidden="true" style="position:absolute;left:-7px;top:8px;width:14px;height:12px;background:#fff;clip-path:polygon(0 0,100% 0,100% 100%)"></span><span aria-hidden="true" style="grid-area:1/1;visibility:hidden">${sapaan}</span><span aria-hidden="true" style="grid-area:1/1" data-isi></span></span>
    <small aria-hidden="true" style="flex:none;font-size:11px;opacity:.7">${waktu}</small></div>`);
  const bubble = $('#sapaan'), isi = bubble.querySelector('[data-isi]'), huruf = Array.from(sapaan);
  let n = 0;
  const ketik = setInterval(() => {
    isi.textContent = huruf.slice(0, ++n).join('');
    if (n >= huruf.length) clearInterval(ketik);
  }, 50);
  const tutup = () => { clearInterval(ketik); clearTimeout(habis); removeEventListener('hashchange', tutup); bubble.remove(); };
  const habis = setTimeout(tutup, 10000);
  addEventListener('hashchange', tutup);
  suggest($('#hero-search'));
  typing($('#hero-search input'));
  const old = savedHome();
  if (old?.length) homeData(old);
}

// Produk utama di beranda (hanya tampilan). Ubah urutan atau tambah nama di sini.
const UTAMA = [/bigo/i, /roblox/i, /pubg/i];
function utamaDulu(games) {
  const atas = UTAMA.map(re => games.find(g => re.test(g.name))).filter(Boolean);
  return [...atas, ...games.filter(g => !atas.includes(g))];
}

function homeData(games) {
  games = utamaDulu(games);
  $('#home-data').innerHTML = `${slider(games)}
    <div class="head"><h2>Produk pilihan</h2><a href="#/katalog">Lihat semua</a></div>${cards(games.slice(0, 4))}`;
  runSlider();
}

const tenang = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// ganti isi daftar; kartu yang sama dipakai lagi lalu digeser dari posisi lama ke posisi baru
function geser(box, html) {
  const lama = new Map([...box.querySelectorAll('.product')].map(el => [el.getAttribute('href'), { el, r: el.getBoundingClientRect() }]));
  box.innerHTML = html;
  box.querySelectorAll('.product').forEach(baru => {
    const dulu = lama.get(baru.getAttribute('href'));
    const el = dulu ? dulu.el : baru;
    if (dulu) baru.replaceWith(el);
    if (tenang() || !el.animate || !lama.size) return;
    el.getAnimations().forEach(a => a.cancel());
    const r = el.getBoundingClientRect();
    const dari = dulu ? `translate(${dulu.r.left - r.left}px, ${dulu.r.top - r.top}px)` : 'translateY(40px)';
    el.animate([{ transform: dari, opacity: dulu ? 1 : 0 }, { transform: 'none', opacity: 1 }],
      { duration: 380, easing: 'cubic-bezier(.22,1,.36,1)' });
  });
}

function catalog({ cats, games }, slug) {
  const cat = cats.find(c => (c.slug || c.id) === slug);
  view.innerHTML = `<h1 class="title">${cat ? esc(cat.name) : 'Katalog produk'}</h1>${cat?.description ? `<p>${esc(cat.description)}</p>` : ''}
    <div class="filterbar"><input id="q" type="search" placeholder="Cari produk" aria-label="Cari produk di katalog">
      <select id="sort" aria-label="Urutkan"><option value="">Urutan unggulan</option><option value="price">Harga termurah</option><option value="name">Nama A–Z</option></select></div>
    ${cats.length ? `<div class="chips"><a class="chip ${cat ? '' : 'on'}" href="#/katalog">Semua</a>${cats.map(c => `<a class="chip ${c === cat ? 'on' : ''}" href="${catHref(c)}">${esc(c.name)}</a>`).join('')}</div>` : ''}
    <p id="count" class="count" role="status"></p><div id="list"></div>`;
  $('#q').value = pick.q; pick.q = '';
  const draw = () => {
    const q = $('#q').value.trim().toLowerCase(), by = $('#sort').value;
    const list = find(games.filter(g => !cat || g.category_id === cat.id), q);
    if (by) list.sort(by === 'price' ? (a, b) => a.min - b.min : (a, b) => a.name.localeCompare(b.name, 'id'));
    $('#count').textContent = `${list.length} produk`;
    geser($('#list'), !list.length && games.length ? empty('Tidak ada produk yang cocok dengan pencarian ini.') : cards(list));
  };
  // saat mengetik, halaman naik agar hasil langsung terlihat di atas keyboard
  const naik = () => {
    const isi = $('#q').value.trim();
    $('#list').style.minHeight = isi ? '100vh' : '';
    if (!isi) return;
    const jarak = $('#q').getBoundingClientRect().top - document.querySelector('.site').offsetHeight - 8;
    if (jarak > 4) scrollBy({ top: jarak, behavior: tenang() ? 'auto' : 'smooth' });
  };
  $('#q').oninput = () => { draw(); naik(); }; $('#sort').onchange = draw;
  draw();
}

// nama varian (np_game_products) hanya untuk pengelompokan; bila tidak terbaca, nominal tetap tampil tanpa kelompok
async function variants(gameId) {
  try {
    const p = await db.from('np_game_products').select('id,name').eq('game_id', gameId).order('sort_order');
    if (p.error || !p.data?.length) return null;
    const k = await db.from('np_game_packages').select('id,game_product_id').in('game_product_id', p.data.map(x => x.id));
    if (k.error || !k.data?.length) return null;
    return { names: p.data, of: new Map(k.data.map(x => [x.id, x.game_product_id])) };
  } catch { return null; }
}

// data tujuan dan varian nominal per game: diambil sekali lalu disimpan, kunjungan berikutnya langsung tampil
const metaCache = new Map();
function productMeta(g) {
  if (!metaCache.has(g.id)) {
    const p = Promise.all([
      db.from('np_game_fields').select('field_key,label,placeholder,field_type,is_required').eq('game_id', g.id).order('sort_order'),
      variants(g.id)
    ]).then(([{ data, error }, v]) => { if (error) throw error; return { fields: data, v }; });
    metaCache.set(g.id, p);
    p.catch(() => metaCache.delete(g.id));
  }
  return metaCache.get(g.id);
}

async function detail({ games }, slug, stale) {
  const g = games.find(x => x.slug === slug);
  if (!g) return view.innerHTML = empty('Produk tidak ditemukan. <a href="#/katalog">Kembali ke katalog</a>');
  // semua produk: beri titik ribuan pada nominal (100000 -> 100.000)
  const label = n => packName(String(n).replace(/\d{4,}/g, d => d.replace(/\B(?=(\d{3})+$)/g, '.')));
  const list = [...g.packs].sort((a, b) => a.selling_price - b.selling_price);
  // tampilan: VIP diganti SVIP (grup). Paket VIP tampil sebagai jumlah diamond, levelnya jadi penanda.
  const svip = s => String(s ?? '').replace(/(?<![A-Za-z])VIP(?![A-Za-z])/gi, 'SVIP');
  // penanda khusus pada nama nominal (VIP, Promo, dll)
  const MARK = /\b(vip|promo|best ?seller|populer|hot|hemat|baru)\b/i;
  // nominal VIP/SVIP: yang tampil hanya jumlah diamond. Angka diambil dari nama (kata VIP dan levelnya dibuang),
  // jadi format "- 100000", "100,000", "(100000)" sama-sama terbaca. Produk baru tidak perlu ubah kode.
  const vipOf = name => {
    const lv = String(name ?? '').match(/(?<![A-Za-z])S?VIP\s*(\d+)?/i);
    if (!lv) return null;
    let level = lv[1] || null, amount = null;
    if (level && level.length >= 4) { amount = level; level = null; }
    const rest = String(name).replace(/(?<![A-Za-z])S?VIP\s*(\d+)?/i, ' ');
    const digits = amount ?? rest.match(/\d[\d.,]*\d|\d/)?.[0];
    return { level, amount: digits ? digits.replace(/\D/g, '').replace(/\B(?=(\d{3})+$)/g, '.') : null };
  };
  const shown = p => {
    // kata "Package" tidak ditampilkan; nominal VIP tampil sebagai jumlah diamond
    const name = String(p.package_name ?? '').replace(/\bpackages?\b/gi, '').replace(/\s{2,}/g, ' ').trim();
    const vip = vipOf(name);
    return vip?.amount ? esc(`${vip.amount} Diamonds`) : label(svip(name));
  };
  const tile = p => {
    const name = String(p.package_name ?? ''), vip = vipOf(name), mark = name.match(MARK);
    const flag = vip ? (vip.level ? `SVIP ${vip.level}` : 'SVIP') : mark?.[1];
    return `<button class="card pack" aria-pressed="false" data-p="${esc(p.package_id)}"><span>${shown(p)}</span><b>${rp(p.selling_price)}</b>${flag ? `<em class="pack-flag">${esc(flag)}</em>` : ''}</button>`;
  };
  // grup nominal dari varian; grup VIP/SVIP di paling atas (diurut angka), grup lain tetap urutan katalog
  const groupsOf = v => {
    const groups = v ? v.names.map(n => [n.name, list.filter(p => v.of.get(p.package_id) === n.id)]).filter(x => x[1].length) : [];
    const rest = list.filter(p => !groups.some(x => x[1].includes(p)));
    if (rest.length) groups.push([groups.length ? 'Lainnya' : '', rest]);
    const isVip = s => /(?<![A-Za-z])S?VIP(?![A-Za-z])/i.test(s);
    groups.sort((a, b) => isVip(b[0]) - isVip(a[0]) || (isVip(a[0]) ? a[0].localeCompare(b[0], 'id', { numeric: true }) : 0));
    return groups;
  };
  const groupsHtml = groups => groups.map(([name, packs], gi) => `<section class="pack-group${name ? ' named' : ''}" style="--i:${gi}"${name ? ` aria-label="${esc(svip(name))}"` : ''}><div class="grid packs">${packs.map(tile).join('')}</div>${name ? `<span class="variant-tag">${esc(svip(name))}</span>` : ''}</section>`).join('');

  // halaman tampil langsung; nominal dan data tujuan menyusul saat datanya datang
  view.innerHTML = `<nav class="crumbs" aria-label="Jejak"><a href="#/katalog">Katalog</a>${g.cat ? `<span>/</span><a href="${catHref(g.cat)}">${esc(g.cat.name)}</a>` : ''}<span>/</span><span>${esc(g.name)}</span></nav>
    <div class="detail">
      <aside class="card summary"><div id="pic">${media(gameImages(g), g.cat, g.name)}</div>
        <div class="glowbox"><h1 class="title">${esc(g.name)}</h1>${g.publisher ? `<p>${esc(g.publisher)}</p>` : ''}
        <div class="tags">${g.cat ? `<small class="tag">${esc(g.cat.name)}</small>` : ''}<span class="stock">Tersedia</span></div></div>
        <div class="glowbox"><h3 class="desc-title">Top up ${esc(g.name)}, tanpa ribet</h3><p class="desc">${esc(g.description || 'Pilih nominal yang pas, isi data tujuan, lalu cek lagi pesananmu sebelum lanjut.')}</p><ul class="points"><li>Harga terlihat jelas di tiap nominal</li><li>Pilih nominal sesuai kebutuhan</li><li>Ringkasan bisa dicek dulu</li></ul></div></aside>
      <div>
        <h2>Pilih nominal</h2><div class="pack-panel" id="packs">${skeleton(4)}</div>
        <style>#order,#order::backdrop{transition:none}.pack{touch-action:manipulation}</style>
        <dialog id="order" aria-labelledby="order-title" style="width:min(92vw,440px);max-height:88vh;overflow:auto;box-sizing:border-box;padding:18px;border:1px solid var(--line);border-radius:18px;background:var(--surface);color:var(--text);box-shadow:0 20px 50px rgba(0,0,0,.35)">
          <div id="order-head"><span class="grip" aria-hidden="true"></span><h2 id="order-title" style="margin:0">Data tujuan</h2><button type="button" id="order-x" aria-label="Tutup dan ganti nominal" style="flex:none;width:38px;height:38px;border-radius:50%;border:1px solid var(--line);background:transparent;color:inherit;font-size:24px;line-height:1;cursor:pointer">×</button></div>
          <div class="card total"><p id="sum">Belum ada nominal dipilih.</p></div>
          <div id="fields">${skeleton(2)}</div>
          <p style="margin:28px 0 14px"><button class="btn" id="review" style="width:100%">Cek ringkasan</button></p><div id="check" role="status"></div>
        </dialog>
      </div></div>`;

  let chosen = null, ready = false;
  const inputs = () => [...view.querySelectorAll('[data-field]')];
  $('#review').onclick = () => {
    if (!ready) return $('#check').innerHTML = empty('Data tujuan masih dimuat, tunggu sebentar.');
    const bad = inputs().find(i => !i.checkValidity() || (i.required && !i.value.trim()));
    if (bad) { bad.focus(); return $('#check').innerHTML = empty('Lengkapi data tujuan dulu.'); }
    if (!chosen) return $('#check').innerHTML = empty('Pilih nominal dulu.');
    $('#check').innerHTML = `<div class="card"><h3>${esc(g.name)}</h3><p>${inputs().map(i => `${esc(i.labels[0].textContent)}: ${esc(i.value)}`).join('<br>')}</p><p class="price">${shown(chosen)}, ${rp(chosen.selling_price)}</p><p>Pembayaran belum aktif. Belum ada pesanan yang dibuat.</p></div>`;
  };

  let meta;
  try { meta = await productMeta(g); }
  catch (err) {
    console.error(err);
    if (stale()) return;
    $('#packs').innerHTML = empty('Nominal belum bisa dimuat. <button class="btn" data-retry>Coba lagi</button>');
    return $('#fields').innerHTML = '';
  }
  if (stale()) return;

  $('#packs').innerHTML = groupsHtml(groupsOf(meta.v));
  $('#packs').onclick = e => {
    const b = e.target.closest('[data-p]'); if (!b) return;
    $('#packs').querySelectorAll('[data-p]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    const p = chosen = list.find(x => x.package_id === b.dataset.p);
    $('#check').innerHTML = '';
    $('#sum').innerHTML = `<span class="sum-name">${shown(p)}</span>: ${rp(p.selling_price)}`;
    // gambar mengikuti varian bila supplier memberi gambar untuk nominal ini
    $('#pic').innerHTML = media([p.image_url, ...gameImages(g)], g.cat, g.name);
    if (!$('#order').open) $('#order').showModal();
  };
  $('#order-x').onclick = () => $('#order').close();
  // geser otomatis: kolom aktif naik ke atas, Enter pindah ke kolom berikutnya, hasil ringkasan langsung terlihat
  $('#order').addEventListener('focusin', e => {
    if (e.target.matches('[data-field]')) setTimeout(() => e.target.scrollIntoView({ behavior: 'smooth', block: 'center' }), 250);
  });
  // selesai mengetik (jeda 0,8 detik): geser ke kolom berikutnya atau tombol, tanpa memindahkan kursor
  let jeda;
  $('#order').addEventListener('input', e => {
    if (!e.target.matches('[data-field]')) return;
    clearTimeout(jeda);
    jeda = setTimeout(() => {
      if (!e.target.value.trim() || document.activeElement !== e.target) return;
      const list = inputs(), next = list[list.indexOf(e.target) + 1] || $('#review');
      next.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 800);
  });
  $('#order').addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !e.target.matches('[data-field]')) return;
    e.preventDefault();
    const list = inputs(), next = list[list.indexOf(e.target) + 1];
    if (next) next.focus(); else $('#review').click();
  });
  // cek ringkasan: keyboard turun dulu, kartu muncul lembut, baru kotak bergulir ke bawah
  const tenang = matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('#review').addEventListener('click', () => {
    const box = $('#order'), card = $('#check .card');
    if (!card) return;
    clearTimeout(jeda);
    document.activeElement?.blur();
    if (tenang) return card.scrollIntoView({ block: 'end' });
    card.animate([{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], { duration: 450, delay: 180, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards' });
    setTimeout(() => box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' }), 260);
  });
  // tarik bagian atas kotak ke bawah untuk menutup; isian tetap tersimpan
  const box = $('#order'), head = $('#order-head');
  let mulai = null, geser = 0;
  head.onpointerdown = e => {
    if (e.target.closest('button')) return;
    mulai = e.clientY; geser = 0;
    head.setPointerCapture(e.pointerId);
  };
  head.onpointermove = e => {
    if (mulai === null) return;
    geser = Math.max(0, e.clientY - mulai);
    box.style.translate = `0 ${geser}px`;
  };
  head.onpointerup = head.onpointercancel = e => {
    if (mulai === null) return;
    mulai = null;
    const tutup = e.type === 'pointerup' && geser > 90;
    const dari = box.style.translate || '0 0';
    box.style.translate = '';
    const gerak = box.animate([{ translate: dari }, { translate: tutup ? '0 100vh' : '0 0' }], { duration: tenang ? 0 : 260, easing: 'ease-out', fill: 'forwards' });
    gerak.onfinish = () => { if (tutup) box.close(); gerak.cancel(); };
  };
  $('#fields').innerHTML = meta.fields.map(f => `<label for="f-${esc(f.field_key)}">${esc(f.label)}</label><input id="f-${esc(f.field_key)}" data-field type="text" ${f.field_type==='number'?'inputmode="numeric"':''} placeholder="${esc(f.placeholder)}" ${f.is_required?'required':''}>`).join('') || empty('Kolom ID belum diatur.');
  if (/bigo/i.test(g.name)) {
    $('#fields').insertAdjacentHTML('beforeend', '<label for="f-host">ID Host (opsional)</label><input id="f-host" data-field type="text" maxlength="40"><small id="host-name" role="status"></small><div class="card" style="margin:12px 0;padding:14px;background:var(--soft)"><strong>Diajak OFC Anda?</strong><p>Daftar lewat link referral dari OFC sebelum membuat akun. Sudah punya akun? Ambil link Anda dan ajak teman: komisi 20% dari keuntungan pesanan sukses mereka.</p><a class="btn" href="#/akun" style="display:block;text-align:center;margin-top:10px">Daftar atau ambil link referral</a></div>');
    const host = $('#f-host'), info = $('#host-name');
    host.oninput = async () => {
      const id = host.value.trim();
      info.textContent = '';
      host.setCustomValidity(id ? 'Sedang dicek' : '');
      if (!id) return;
      const { data, error } = await db.rpc('np_host_name', { p_id: id });
      if (host.value.trim() !== id) return;
      info.textContent = data || (error ? 'ID host belum bisa dicek.' : 'ID host tidak ditemukan.');
      host.setCustomValidity(data ? '' : info.textContent);
    };
    host.value = new URLSearchParams(location.search).get('host') || '';
    host.oninput();
  }
  ready = true;
}

// pencarian dari beranda atau navbar diteruskan ke katalog
function search(e) {
  e.preventDefault(); pick.q = e.target.q.value; e.target.reset();
  if (location.hash === '#/katalog') route(); else location.hash = '#/katalog';
}

// halaman Transaksi: tamu cek pesanan pakai kode + WhatsApp; member juga melihat riwayatnya
const STATUS = { pending: 'Menunggu pembayaran', paid: 'Pembayaran diterima', processing: 'Diproses', success: 'Berhasil', failed: 'Gagal', refunded: 'Dana dikembalikan' };
const orderCard = o => `<div class="card"><h3>${esc(o.game_name || 'Produk')}</h3>
  <p>${packName(String(o.package_name || '-').replace(/\d{4,}/g, d => d.replace(/\B(?=(\d{3})+$)/g, '.')))}</p>
  <p>${Object.entries(o.target || {}).map(([k, v]) => `${esc(k)}: ${esc(v)}`).join('<br>')}</p>
  <p class="price">${rp(o.amount)}</p>
  <p><b>${STATUS[o.status] || esc(o.status)}</b></p>
  <small>#${esc(o.order_code)} · ${new Date(o.created_at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}</small>
  <button type="button" class="btn inv-open" data-inv="${esc(o.order_code)}">Lihat invoice</button></div>`;

// invoice pop up dengan cap samar NOL PAY agar tetap terbaca saat di-screenshot
const orderDate = o => new Date(o.created_at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
function showInvoice(o) {
  const row = (label, value) => `<div class="inv-row"><span>${label}</span><b>${value}</b></div>`;
  const pop = document.createElement('dialog');
  pop.className = 'inv-pop';
  pop.setAttribute('aria-label', 'Invoice');
  pop.innerHTML = `<button type="button" class="inv-x" aria-label="Tutup">✕</button>
    <div class="inv">
      <div class="inv-mark" aria-hidden="true">${'<span><img src="brand/mark.svg" alt="">NOL PAY</span>'.repeat(18)}</div>
      <div class="inv-head"><img src="brand/logo.svg" alt="NOL PAY"><p>INVOICE</p><b>#${esc(o.order_code)}</b></div>
      <div class="inv-status ${esc(o.status)}">${STATUS[o.status] || esc(o.status)}</div>
      ${row('Tanggal', orderDate(o))}
      ${row('Produk', esc(o.game_name || 'Produk'))}
      ${row('Nominal', packName(String(o.package_name || '-').replace(/\d{4,}/g, d => d.replace(/\B(?=(\d{3})+$)/g, '.'))))}
      ${Object.entries(o.target || {}).map(([k, v]) => row(esc(k), esc(v))).join('')}
      <div class="inv-total"><span>Total</span><b>${rp(o.amount)}</b></div>
      <p class="inv-foot">Terima kasih sudah menggunakan NOL PAY</p>
    </div>`;
  pop.querySelector('.inv-x').onclick = () => pop.close();
  pop.onclick = e => { if (e.target === pop) pop.close(); };
  pop.onclose = () => setTimeout(() => pop.remove(), 400);
  view.append(pop);
  pop.showModal();
}

async function transactions(stale) {
  view.innerHTML = `<div class="narrow-page"><h1 class="title">Transaksi</h1>
    <form class="auth" id="track"><h2>Cek pesanan</h2>
      <label for="trx-code">Kode pesanan</label><input id="trx-code" required autocomplete="off">
      <label for="trx-wa">No. WhatsApp</label><input id="trx-wa" type="tel" inputmode="numeric" placeholder="08xxxxxxxxxx" required>
      <button class="btn">Cek pesanan</button><p class="auth-note" role="status"></p></form>
    <div id="trx-result"></div><div id="trx-history"></div></div>`;
  const form = $('#track'), result = $('#trx-result'), history = $('#trx-history');
  const orders = new Map(), keep = list => { list.forEach(o => orders.set(o.order_code, o)); return list.map(orderCard).join(''); };
  view.querySelector('.narrow-page').onclick = e => {
    const b = e.target.closest('[data-inv]');
    if (b) showInvoice(orders.get(b.dataset.inv));
  };
  form.onsubmit = async e => {
    e.preventDefault();
    const note = form.querySelector('.auth-note'), btn = form.querySelector('button');
    if (!db) return note.textContent = 'Supabase belum dikonfigurasi.';
    btn.disabled = true; note.textContent = 'Mencari...'; result.innerHTML = '';
    try {
      const { data, error } = await db.rpc('np_track_order', { p_code: $('#trx-code').value, p_wa: $('#trx-wa').value });
      if (error) throw error;
      note.textContent = data.length ? '' : 'Pesanan tidak ditemukan. Periksa kode dan nomor WhatsApp.';
      result.innerHTML = keep(data);
      if (data.length && !stale()) showInvoice(data[0]);
    } catch (err) {
      console.error(err);
      note.textContent = 'Data belum bisa dimuat. Coba lagi.';
    } finally {
      btn.disabled = false;
    }
  };
  if (!db) return;
  try {
    const { data: { session } } = await db.auth.getSession();
    if (stale() || !session) return;
    const { data: rows, error } = await db.from('np_orders')
      .select('order_number,player_id,server_id,total_amount,payment_status,topup_status,created_at,np_order_items(product_name_snapshot,package_name_snapshot)')
      .eq('user_id', session.user.id).order('created_at', { ascending: false }).limit(50);
    if (stale()) return;
    if (error) throw error;
    const data = rows.map(o => {
      const item = o.np_order_items?.[0] || {}, t = String(o.topup_status || '').toLowerCase(), p = String(o.payment_status || '').toLowerCase();
      const status = ['success', 'successful', 'completed'].includes(t) ? 'success'
        : [p, t].includes('refunded') ? 'refunded' : [p, t].includes('failed') ? 'failed'
        : t === 'processing' ? 'processing' : ['paid', 'success'].includes(p) ? 'paid' : 'pending';
      const target = {};
      if (o.player_id) target['ID pemain'] = o.player_id;
      if (o.server_id) target.Server = o.server_id;
      return { order_code: o.order_number, game_name: item.product_name_snapshot, package_name: item.package_name_snapshot,
        target, amount: o.total_amount, status, created_at: o.created_at };
    });
    history.innerHTML = `<h2>Riwayat saya</h2>${data.length ? keep(data) : empty('Belum ada transaksi.')}`;
  } catch (err) {
    console.error(err);
    if (!stale()) history.innerHTML = empty('Riwayat belum bisa dimuat.');
  }
}

// halaman Akun: Daftar dan Masuk lewat Edge Function np-member-auth.
// ---------- Registrasi & login member ----------
// 08xx, 628xx, dan +628xx disimpan sebagai satu bentuk: 628xx. Aturan yang sama ada di SQL (np_normalize_wa).
const normalizeWa = s => {
  const m = String(s ?? '').replace(/[\s().-]/g, '').match(/^(?:\+?62|0)(8\d{7,11})$/);
  return m ? '62' + m[1] : null;
};
const PESAN = {
  user: 'Username sudah digunakan.',
  wa: 'WhatsApp sudah terdaftar.',
  userInvalid: 'Username harus 4–20 karakter: huruf, angka, atau garis bawah.',
  waInvalid: 'Format WhatsApp tidak valid. Awali dengan 08, 628, atau +628.',
  password: 'Password tidak memenuhi ketentuan. Gunakan minimal 8 karakter.',
  koneksi: 'Gangguan koneksi. Periksa internet Anda lalu coba lagi.',
  konfig: 'Server akun bermasalah. Hubungi admin NOL PAY.'
};

// password hanya dikirim lewat HTTPS ke fungsi server; Supabase Auth yang menyimpan hash-nya
async function memberAuth(body) {
  const { data, error } = await db.functions.invoke('np-member-auth', { body });
  if (error) {
    console.error('NOL PAY AUTH:', error);
    // koneksi putus saat daftar: akun mungkin sudah terbuat
    if (error.name !== 'FunctionsFetchError') return { message: PESAN.konfig };
    return { message: body.action === 'register' ? `${PESAN.koneksi} Jika akun sudah terbentuk, gunakan menu Masuk.` : PESAN.koneksi };
  }
  if (data.session) {
    const r = await db.auth.setSession(data.session);
    if (r.error) return { message: 'Sesi gagal dibuat. Gunakan menu Masuk.' };
  }
  return data;
}

const registerMember = (username, whatsapp, password, question, answer) =>
  memberAuth({ action: 'register', username, whatsapp, password, question, answer, ref: window.npRef?.() });
const loginMember = (username, password) => memberAuth({ action: 'login', username, password });

function account() {
  const field = (id, label, type, attrs = '') => `<label for="${id}">${label}</label><input id="${id}" name="${id}" type="${type}" required ${attrs}>`;
  const qa = id => `<label for="${id}-q">Pertanyaan pemulihan</label><select id="${id}-q" required><option value="">Pilih pertanyaan</option><option value="ibu">Nama ibu kandung</option><option value="makanan">Makanan favorit</option></select>
      ${field(id + '-a', 'Jawaban', 'text', 'autocomplete="off" minlength="3" maxlength="60"')}`;
  view.innerHTML = `<div class="account"><h1 class="title">Akun</h1>
    <div class="auth-tabs" role="group" aria-label="Pilih formulir"><button type="button" data-tab="reg" aria-pressed="true">Daftar</button><button type="button" data-tab="log" aria-pressed="false">Masuk</button></div>
    <form class="auth" id="reg"><h2>Register Member</h2><p>Gratis. Setelah daftar, Anda mendapat link referral dengan komisi 20% dari keuntungan pesanan sukses teman.</p>
      ${field('reg-user', 'Username', 'text', 'autocomplete="username" minlength="4" maxlength="20" pattern="[A-Za-z0-9_]+" title="Huruf, angka, atau garis bawah"')}
      ${field('reg-wa', 'No. WhatsApp', 'tel', 'autocomplete="tel" inputmode="tel" placeholder="08xxxxxxxxxx" title="Awali dengan 08, 628, atau +628"')}
      ${field('reg-pass', 'Password', 'password', 'autocomplete="new-password" minlength="8"')}
      ${field('reg-pass2', 'Ulangi Password', 'password', 'autocomplete="new-password"')}
      ${qa('reg')}
      <button class="btn">Register Akun</button><p class="auth-note" role="status"></p></form>
    <form class="auth" id="log" hidden><h2>Login Member</h2><p>Masuk menggunakan akun yang sudah terdaftar</p>
      ${field('log-user', 'Username', 'text', 'autocomplete="username"')}
      ${field('log-pass', 'Password', 'password', 'autocomplete="current-password"')}
      <button class="btn">Login</button><p class="auth-note" role="status"></p>
      <button type="button" data-buka="rec" style="display:block;width:100%;margin-top:8px;padding:12px;border:0;background:none;color:inherit;font:inherit;font-weight:700;cursor:pointer">Lupa password?</button></form>
    <form class="auth" id="rec" hidden><h2>Lupa Password</h2><p>Jawab pertanyaan yang Anda pilih saat daftar, lalu buat password baru.</p>
      ${field('rec-user', 'Username', 'text', 'autocomplete="username"')}
      ${qa('rec')}
      ${field('rec-pass', 'Password baru', 'password', 'autocomplete="new-password" minlength="8"')}
      <button class="btn">Ganti Password</button><p class="auth-note" role="status"></p></form>
    <details id="setq" hidden style="margin:16px 0"><summary style="padding:12px;text-align:center;font-weight:700">Atur pertanyaan pemulihan</summary>
      <form><p>Dipakai kalau Anda lupa password.</p>
      ${field('setq-pass', 'Password sekarang', 'password', 'autocomplete="current-password"')}
      ${qa('setq')}
      <button class="btn" style="width:100%;margin-top:16px">Simpan</button><p class="auth-note" role="status"></p></form></details>
    <a class="profile-link" href="#/akun/profil">Lihat level member</a></div>`;
  const tabs = [...view.querySelectorAll('[data-tab]')];
  window.npPiMount?.(view.querySelector('.account'), db);
  window.npMemberMount?.(view.querySelector('.account'), db);
  window.npRefMount?.(view.querySelector('.account'), db);
  tabs.forEach(t => t.onclick = () => tabs.forEach(x => {
    x.setAttribute('aria-pressed', x === t); $('#' + x.dataset.tab).hidden = x !== t;
    $('#rec').hidden = true;
  }));
  view.querySelectorAll('[data-buka]').forEach(b => b.onclick = () => {
    const id = b.dataset.buka;
    $('#log').hidden = true; $('#' + id).hidden = false;
    $(`#${id}-user`).value = $('#log-user').value;
  });
  const wa = $('#reg-wa');
  wa.oninput = () => wa.setCustomValidity(!wa.value || normalizeWa(wa.value) ? '' : PESAN.waInvalid);
  const p1 = $('#reg-pass'), p2 = $('#reg-pass2');
  p1.oninput = p2.oninput = () => p2.setCustomValidity(p2.value && p2.value !== p1.value ? 'Password tidak sama' : '');
  // Enter / tombol "Berikutnya" di keyboard HP pindah ke kolom selanjutnya
  view.querySelectorAll('.auth').forEach(f => {
    const inputs = [...f.querySelectorAll('input')];
    inputs.forEach((input, i) => {
      const next = inputs[i + 1];
      input.enterKeyHint = next ? 'next' : 'done';
      input.addEventListener('keydown', e => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        if (!input.checkValidity()) return input.reportValidity();
        if (next) next.focus();
        else f.requestSubmit();
      });
    });
  });
  // password sudah cocok: langsung siap tekan tombol Register
  p2.addEventListener('input', () => {
    if (p1.validity.valid && p2.value === p1.value) $('#reg button.btn').focus();
  });
  view.querySelectorAll('.auth').forEach(f => f.onsubmit = async e => {
    e.preventDefault();
    const note = f.querySelector('.auth-note'), btn = f.querySelector('button.btn');
    const isReg = f.id === 'reg';
    const user = $(isReg ? '#reg-user' : '#log-user').value.trim().toLowerCase();
    const password = $(isReg ? '#reg-pass' : '#log-pass').value;
    const whatsapp = isReg ? normalizeWa($('#reg-wa').value) : '';
    if (!db) return note.textContent = PESAN.konfig;
    if (isReg && !/^[a-z0-9_]{4,20}$/.test(user)) return note.textContent = PESAN.userInvalid;
    if (isReg && !whatsapp) return note.textContent = PESAN.waInvalid;
    if (isReg && password.length < 8) return note.textContent = PESAN.password;
    btn.disabled = true;
    note.textContent = 'Memproses...';
    try {
      const result = isReg ? await registerMember(user, whatsapp, password, $('#reg-q').value, $('#reg-a').value) : await loginMember(user, password);
      if (result.ok) f.reset();
      note.textContent = result.message;
    } catch (err) {
      console.error('NOL PAY AUTH:', err);
      note.textContent = PESAN.koneksi;
    } finally {
      btn.disabled = false;
    }
  });
  // form pemulihan memakai penanganan sendiri, menggantikan handler daftar/masuk di atas
  let member = '';
  const kirim = (f, action, username) => f.onsubmit = async e => {
    e.preventDefault();
    const id = action === 'reset' ? 'rec' : 'setq';
    const note = f.querySelector('.auth-note'), btn = f.querySelector('button.btn');
    if (!db) return note.textContent = PESAN.konfig;
    btn.disabled = true;
    note.textContent = 'Memproses...';
    try {
      const result = await memberAuth({ action, username: username(),
        password: $(`#${id}-pass`).value, question: $(`#${id}-q`).value, answer: $(`#${id}-a`).value });
      if (result.ok) f.reset();
      note.textContent = result.message;
    } catch (err) {
      console.error('NOL PAY AUTH:', err);
      note.textContent = PESAN.koneksi;
    } finally {
      btn.disabled = false;
    }
  };
  kirim($('#rec'), 'reset', () => $('#rec-user').value.trim().toLowerCase());
  const box = $('#setq');
  kirim(box.querySelector('form'), 'set_recovery', () => member);
  // kotak atur pertanyaan hanya untuk member yang sudah masuk (bukan akun Pi)
  const tampil = session => {
    const u = session?.user;
    member = u && !u.app_metadata?.pi_username ? window.npName?.(u) || '' : '';
    box.hidden = !member;
  };
  if (db) {
    db.auth.getSession().then(r => tampil(r.data.session));
    const { data: { subscription } } = db.auth.onAuthStateChange((_, session) =>
      box.isConnected ? tampil(session) : subscription.unsubscribe());
  }
}

// level member belum aktif; nanti ditentukan server dari transaksi sukses
const LEVELS = ['Bronze', 'Silver', 'Gold', 'Platinum'];
const levelBadge = level => `<span class="lvl ${level.toLowerCase()}">★ ${level}</span>`;
async function profile() {
  view.innerHTML = `<style>
    .pf{display:grid;gap:18px;text-align:center}
    .pf-box{padding:20px 18px;border-radius:18px;border:1px solid #dde3e7;background:linear-gradient(180deg,#fff 0%,#fff 60%,#f1f3f5 100%);
      box-shadow:inset 0 2px 0 #fff,inset 0 -4px 8px #071a220f,0 4px 0 #d3dade,0 12px 22px #071a2233}
    .pf-box h2{margin:0 0 10px}.pf-box input{width:100%;text-align:center;margin-bottom:12px}.pf-box .btn{width:100%}
    .pf .levels{justify-content:center}</style>
    <div class="account"><h1 class="title">Profil</h1><div class="pf">
      <div class="pf-box" id="pf-me" role="status">Memuat profil...</div>
      <div class="pf-box" id="pf-ref" hidden></div>
      <div class="pf-box"><h2>Tingkatan level</h2><div class="levels">${LEVELS.map(levelBadge).join('')}</div></div>
    </div></div>`;
  const me = $('#pf-me'), ref = $('#pf-ref');
  if (!db) return me.textContent = 'Profil belum bisa dimuat.';
  const { data: { session } } = await db.auth.getSession();
  if (!session) return me.innerHTML = '<a href="#/akun">Masuk untuk melihat profil Anda</a>';
  const u = session.user, pi = u.app_metadata?.pi_username, name = pi ? '@' + pi : window.npName(u);
  const { data, error } = await db.from('np_profiles').select('level').eq('id', u.id).maybeSingle();
  if (!me.isConnected) return;
  if (error) console.error(error);
  const level = data && LEVELS.find(l => l.toLowerCase() === String(data.level || 'Bronze').toLowerCase());
  me.innerHTML = `<h2>${esc(name)}</h2>${level ? levelBadge(level) : '<p>Level belum bisa dimuat.</p>'}`;

  if (pi) return; // akun Pi belum punya link referral
  ref.hidden = false;
  ref.innerHTML = `<h2>Link referral</h2><input readonly aria-label="Link referral">
    <button type="button" class="btn">Salin link</button><p role="status"></p>`;
  const input = ref.querySelector('input'), note = ref.querySelector('p');
  input.value = `${location.origin}/${name}`;
  ref.querySelector('button').onclick = async () => {
    try { await navigator.clipboard.writeText(input.value); note.textContent = 'Link disalin.'; }
    catch { input.select(); note.textContent = 'Tekan lama pada link untuk menyalin.'; }
  };
  const count = await db.rpc('np_my_referrals');
  if (!count.error) note.textContent = `Teman yang sudah diajak: ${count.data}`;
}

let turn = 0;
// Pusat bantuan: hanya satu pertanyaan yang terbuka.
const WA_URL = 'https://wa.me/62816253606?text=' + encodeURIComponent('Halo NOL PAY, saya butuh bantuan. Kendala saya: ');
const waButton = `<a class="btn wa" href="${WA_URL}" target="_blank" rel="noopener noreferrer">Chat WhatsApp</a>`;
function helpPage() {
  const faq = [
    ['Bagaimana cara top up?', 'Pilih produk, pilih nominal, isi data tujuan, lalu cek ringkasan. Pembayaran belum dibuka, jadi belum bisa membeli.'],
    ['Di mana menemukan ID pemain?', 'Umumnya di halaman profil dalam game. Salin persis, termasuk Server ID jika diminta.'],
    ['Apakah akun saya aman?', 'NOL PAY tidak meminta password atau kode OTP game. Jangan berikan kepada siapa pun.'],
    ['Apa arti status pesanan?', 'Pembayaran diterima belum berarti top up selesai. Pesanan selesai hanya jika supplier menyatakan berhasil.'],
    ['Bagaimana menghubungi bantuan?', 'Jika ada kendala, hubungi kami lewat WhatsApp di +62 816-253-606.'],
  ];
  return `<div class="narrow-page"><h1 class="title">Pusat bantuan</h1>${faq.map(([q, a], i) => `<div class="card faq"><button type="button" class="faq-q" id="faq-q${i}" aria-expanded="false" aria-controls="faq-a${i}">${q}</button><div class="faq-a" id="faq-a${i}" role="region" aria-labelledby="faq-q${i}"><div><p>${a}</p></div></div></div>`).join('')}<div class="faq-contact"><p>Masih ada kendala?</p><div class="wa-box">${waButton}</div></div></div>`;
}
view.addEventListener('click', e => {
  const btn = e.target.closest('.faq-q');
  if (!btn) return;
  const open = btn.getAttribute('aria-expanded') !== 'true';
  view.querySelectorAll('.faq-q').forEach(b => {
    const on = open && b === btn;
    b.setAttribute('aria-expanded', on);
    b.parentElement.classList.toggle('open', on);
  });
});
async function route() {
  const mine = ++turn, stale = () => mine !== turn;
  const [, page = '', slug = ''] = location.hash.split('/');
  document.body.classList.toggle('is-home', !page);
  document.querySelectorAll('.links a, .tabbar a').forEach(a => {
    const on = a.hash === `#/${['produk', 'game'].includes(page) ? 'katalog' : page}`;
    a.classList.toggle('on', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  });
  view.style.animation = 'none'; view.offsetHeight; view.style.animation = '';
  scrollTo(0, 0);
  if (page === 'admin') cache = null; // perubahan admin harus terbaca saat kembali ke katalog
  if (page === 'admin') return window.npAdmin ? window.npAdmin() : view.innerHTML = empty('Halaman admin gagal dimuat. Muat ulang halaman ini.');
  if (page === 'akun') return slug === 'profil' ? profile() : account();
  if (page === 'transaksi') return transactions(stale);
  if (page === 'bantuan') return view.innerHTML = helpPage();
  if (page) view.innerHTML = skeleton(6); else homeShell();
  try {
    const data = await load(); if (stale()) return;
    if (page === 'katalog') catalog(data, decodeURIComponent(slug));
    else if (page === 'produk' || page === 'game') await detail(data, decodeURIComponent(slug), stale);
    else { homeData(data.games); saveHome(data.games); }
  } catch (e) {
    if (stale()) return;
    console.error(e);
    ($('#home-data') || view).innerHTML = empty(`Data belum bisa dimuat. ${db ? 'Periksa koneksi Anda.' : esc(e.message)}<br><br><button class="btn" id="retry">Coba lagi</button>`);
    $('#retry').onclick = route;
  }
}
view.addEventListener('click', e => { if (e.target.closest('[data-retry]')) { cache = null; route(); } });
addEventListener('hashchange', route);
route();
