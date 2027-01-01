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

  // kartu link referal di halaman Akun
  window.npRefMount = (root, db) => {
    if (!root || !db) return;
    const box = document.createElement('div');
    box.className = 'card';
    box.style.marginTop = '16px';
    box.hidden = true;
    root.querySelector('.profile-link').before(box);
    let giliran = 0;

    const draw = async () => {
      const mine = ++giliran;
      const { data: { session } } = await db.auth.getSession();
      // hanya member username; akun Pi belum punya profil member
      const user = session && !session.user.app_metadata?.pi_username
        ? window.npName(session.user) : '';
      if (mine !== giliran) return;
      box.hidden = !user;
      if (!user) return;
      const link = `${location.origin}/${user}`;
      box.innerHTML = `<h2>Link referal</h2><p>Ajak teman daftar lewat link ini. Anda dapat komisi 20% dari keuntungan setiap pesanan sukses mereka.</p>
        <input readonly aria-label="Link referal">
        <button type="button" class="btn" style="width:100%;margin-top:10px">Salin link</button>
        <p role="status"></p>`;
      const input = box.querySelector('input'), note = box.querySelector('[role=status]');
      input.value = link;
      box.querySelector('button').onclick = async () => {
        try { await navigator.clipboard.writeText(link); note.textContent = 'Link disalin.'; }
        catch { input.select(); note.textContent = 'Tekan lama pada link untuk menyalin.'; }
      };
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
