// Section DIGITAL ECOSYSTEM. Hanya membaca kategori yang sudah dimuat app.js, tidak mengubah data.
(() => {
  const root = document.querySelector('#eco'); if (!root) return;
  // [label, pola kategori, warna 1, warna 2, gambar ikon]
  const ITEMS = [
    ['Game', /game/, '#3d6bff', '#1c2fa8', '<path d="M7 7h10a5 5 0 0 1 5 5v2a3 3 0 0 1-5.5 1.7L15 14H9l-1.5 1.7A3 3 0 0 1 2 14v-2a5 5 0 0 1 5-5Z"/><path d="M7 9.500v3M5.500 11h3M15.500 10h.01M18 12h.01"/>'],
    ['Pulsa & Data', /pulsa|data|phone/, '#22d3ee', '#1667c9', '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M10.500 18h3"/>'],
    ['Marketplace', /marketplace|digital|langganan/, '#8b7cf6', '#4a35c4', '<path d="M4 10v10h16V10M3 10l2-6h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0ZM9 20v-5h6v5"/>'],
    ['Penginapan', /hotel|inap|travel/, '#31537f', '#0b1b3f', '<path d="M3 21V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v16M16 9h3a2 2 0 0 1 2 2v10M2 21h20M7 7h1M11 7h1M7 11h1M11 11h1M8 21v-5h3v5"/>'],
    ['Hadiah', /gift|voucher|hadiah/, '#b18cff', '#6d3fd1', '<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M3 12h18M12 8v13M12 8C9 8 7 7 7 5.500S9 3 12 8c3-5 5-4 5-2.500S15 8 12 8"/>'],
    ['Sosial', /sosial|social/, '#35b6ff', '#2456ff', '<path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5Z"/><path d="M9 11h.01M13 11h.01M17 11h.01"/>']
  ];
  const $ = s => root.querySelector(s), stage = $('.eco-stage'), scene = $('.eco-scene'), note = $('.eco-note');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  scene.insertAdjacentHTML('beforeend', ITEMS.map(([label, , a, b, path]) =>
    `<a class="eco-orb" href="#/katalog" style="--c1:${a};--c2:${b}"><i><svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg></i><span>${label}</span></a>`).join(''));
  $('.eco-dots').innerHTML = Array.from({ length: 14 }, (_, i) => `<b style="left:${(i * 37) % 97}%;top:${(i * 53) % 93}%;animation-delay:-${i * 1.3}s"></b>`).join('');
  const orbs = [...root.querySelectorAll('.eco-orb')], rings = [...root.querySelectorAll('.eco-lines ellipse')];

  let rx = 0, ry = 0, angle = -Math.PI / 2, clock = 0, last = 0, frame = 0, seen = false, held = false;
  const size = () => {
    const w = stage.clientWidth, h = stage.clientHeight; if (!w) return;
    rx = Math.min(w / 2 - 40, 230); ry = Math.min(h / 2 - 48, rx * .9);
    $('.eco-lines').setAttribute('viewBox', `0 0 ${w} ${h}`);
    rings.forEach(r => { const k = r.dataset.k; r.setAttribute('cx', w / 2); r.setAttribute('cy', h / 2); r.setAttribute('rx', rx * k); r.setAttribute('ry', ry * k); });
    place();
  };
  // posisi di lintasan: yang di depan (bawah) lebih besar, yang di belakang lebih kecil
  const place = () => orbs.forEach((o, i) => {
    const a = angle + i * Math.PI * 2 / orbs.length, depth = Math.sin(a), float = Math.sin(clock * (.9 + i * .17) + i * 2) * 6;
    o.style.transform = `translate3d(${Math.cos(a) * rx}px,${depth * ry + float}px,0) scale(${.92 + depth * .1})`;
    o.style.zIndex = depth > 0 ? 60 : 40;
  });
  const tick = now => {
    const dt = Math.min((now - (last || now)) / 1000, .05); last = now; clock += dt;
    if (!held) angle += dt * .22;
    place(); frame = requestAnimationFrame(tick);
  };
  const update = () => {
    const live = seen && !document.hidden && !still.matches;
    root.classList.toggle('live', live);
    cancelAnimationFrame(frame); last = 0; if (live) frame = requestAnimationFrame(tick);
  };

  // tautkan ikon ke kategori yang benar-benar tayang; selain itu ke katalog utama
  let linked = false;
  const link = async () => {
    if (linked) return; linked = true;
    try {
      const { cats } = await load();
      orbs.forEach((o, i) => {
        const c = cats.find(c => ITEMS[i][1].test(`${c.slug} ${c.name}`.toLowerCase()));
        o.href = c ? catHref(c) : '#/katalog'; o.dataset.ready = c ? '1' : '';
        o.setAttribute('aria-label', c ? `${ITEMS[i][0]}: buka kategori ${c.name}` : `${ITEMS[i][0]}: belum tersedia, buka katalog`);
      });
    } catch { linked = false; }
  };

  new IntersectionObserver(([e]) => {
    seen = e.isIntersecting;
    if (seen) { root.classList.add('in'); size(); link(); } else note.textContent = '';
    update();
  }, { threshold: .15 }).observe(root);
  new ResizeObserver(size).observe(stage);
  document.addEventListener('visibilitychange', update);
  still.addEventListener?.('change', update);

  // parallax ringan; orbit berhenti sebentar saat ikon disentuh agar mudah dipilih
  stage.addEventListener('pointermove', e => {
    if (still.matches) return;
    const b = stage.getBoundingClientRect();
    scene.style.setProperty('--ry', `${((e.clientX - b.left) / b.width - .5) * 10}deg`);
    scene.style.setProperty('--rx', `${(.5 - (e.clientY - b.top) / b.height) * 8}deg`);
  });
  const release = () => { held = false; scene.style.setProperty('--rx', '0deg'); scene.style.setProperty('--ry', '0deg'); };
  stage.addEventListener('pointerleave', release);
  stage.addEventListener('pointercancel', release);
  orbs.forEach((o, i) => {
    o.addEventListener('pointerenter', () => held = true);
    o.addEventListener('pointerdown', () => held = true);
    o.addEventListener('pointerleave', () => held = false);
    o.addEventListener('click', e => {
      o.classList.add('tap'); setTimeout(() => { o.classList.remove('tap'); held = false; }, 500);
      if (o.dataset.ready) return;
      e.preventDefault(); note.textContent = `${ITEMS[i][0]} belum tersedia. Membuka katalog…`;
      setTimeout(() => { note.textContent = ''; if (seen) location.hash = '#/katalog'; }, 1100);
    });
  });
  const core = $('.eco-core');
  core.onclick = () => { core.classList.remove('tap'); void core.offsetWidth; core.classList.add('tap'); };
})();
