// Program referal NOL PAY. Muat file ini SEBELUM app.js.
(() => {
  const KEY = 'np_ref', HARI = 30, VALID = /^[a-z0-9_]{4,20}$/;
  const url = new URL(location.href);
  const masuk = (url.searchParams.get('ref') || '').toLowerCase();
  let ingat = null;

  // simpan nama pengajak (pengajak pertama yang menang), lalu bersihkan alamat
  const baca = () => {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && Date.now() - s.t < HARI * 864e5) return s.u;
    } catch {}
    return ingat;
  };
  if (VALID.test(masuk) && !baca()) {
    ingat = masuk;
    try { localStorage.setItem(KEY, JSON.stringify({ u: masuk, t: Date.now() })); } catch {}
  }
  if (url.searchParams.has('ref')) {
    url.searchParams.delete('ref');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  }
  window.npRef = baca;

  // akun baru tidak punya email: nama diambil dari app_metadata (hanya bisa diisi server)
  window.npName = u => u.app_metadata?.np_username || u.email?.split('@')[0] || '';

  // kotak profil di bagian atas halaman Akun: username, level, link referral
  const TIMBUL = 'margin:16px 0;padding:20px 18px;border-radius:18px;text-align:center;border:1px solid #dde3e7;'
    + 'background:linear-gradient(180deg,#fff 0%,#fff 60%,#f1f3f5 100%);'
    + 'box-shadow:inset 0 2px 0 #fff,inset 0 -4px 8px #071a220f,0 4px 0 #d3dade,0 12px 22px #071a2233';

  window.npRefMount = (root, db) => {
    if (!root || !db) return;
    const box = document.createElement('div');
    box.style.cssText = TIMBUL;
    box.hidden = true;
    const link = root.querySelector('.profile-link');
    (root.querySelector('.pi-box') || link).before(box);
    link.hidden = true; // tidak perlu pindah halaman untuk melihat level
    const style = document.createElement('style');
    style.textContent = '.has-profile .pi-who{display:none}';
    root.append(style);
    let giliran = 0;

    const draw = async () => {
      const mine = ++giliran;
      const { data: { session } } = await db.auth.getSession();
      // hanya member username; akun Pi belum punya link referral
      const user = session && !session.user.app_metadata?.pi_username
        ? window.npName(session.user) : '';
      if (mine !== giliran) return;
      box.hidden = !user;
      root.classList.toggle('has-profile', !!user);
      if (!user) return;
      box.innerHTML = `<h2 style="margin:0 0 10px"></h2><p data-level>Memuat level...</p>
        <p style="margin:18px 0 8px;font-weight:700">Link referral</p>
        <input readonly aria-label="Link referral" style="width:100%;text-align:center">
        <button type="button" class="btn" style="width:100%;margin-top:10px">Salin link</button>
        <p role="status"></p>`;
      box.querySelector('h2').textContent = user;
      const input = box.querySelector('input'), note = box.querySelector('[role=status]');
      const level = box.querySelector('[data-level]');
      input.value = `${location.origin}/${user}`;
      box.querySelector('button').onclick = async () => {
        try { await navigator.clipboard.writeText(input.value); note.textContent = 'Link disalin.'; }
        catch { input.select(); note.textContent = 'Tekan lama pada link untuk menyalin.'; }
      };

      const profil = await db.from('np_profiles').select('level').eq('id', session.user.id).maybeSingle();
      if (mine !== giliran) return;
      if (profil.error || !profil.data) level.textContent = 'Level belum bisa dimuat.';
      else {
        const nama = profil.data.level || 'Bronze';
        const badge = document.createElement('span');
        badge.className = `lvl ${nama.toLowerCase()}`;
        badge.textContent = `★ ${nama}`;
        level.replaceChildren(badge);
      }
      const { data, error } = await db.rpc('np_my_referrals');
      if (mine === giliran && !error) note.textContent = `Teman yang sudah diajak: ${data}`;
    };

    const { data: { subscription } } = db.auth.onAuthStateChange(() => {
      if (!box.isConnected) return subscription.unsubscribe();
      setTimeout(draw, 0);
    });
    draw();
  };
})();
