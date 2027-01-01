// Dashboard member di halaman Akun. Muat SEBELUM app.js. Semua angka dari Supabase.
(() => {
  const rp = n => 'Rp' + Math.round(Number(n) || 0).toLocaleString('id-ID');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const bulan = m => new Date(m + '-15').toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  const row = (a, b) => `<li><span>${a}</span><b>${b}</b></li>`;

  window.npMemberMount = (root, db) => {
    if (!root || !db) return;
    const box = document.createElement('section');
    box.className = 'member';
    box.setAttribute('aria-live', 'polite');
    root.querySelector('.profile-link').before(box);
    let turn = 0;

    const ofcBox = async mine => {
      const { data: o, error } = await db.rpc('np_ofc_dashboard');
      if (error) return console.error(error);
      if (!o || mine !== turn) return;
      box.insertAdjacentHTML('afterbegin', `<h2>Dashboard OFC ${esc(o.ofc)}</h2><ul class="m-list">${o.hosts.map(h => row(esc(h.name), esc(h.id))).join('') || row('Belum ada host', '')}</ul>`);
    };

    const draw = async () => {
      const mine = ++turn;
      const { data: { session } } = await db.auth.getSession();
      if (mine !== turn) return;
      if (!session) return box.replaceChildren();
      box.innerHTML = '<p>Memuat dashboard...</p>';
      const [orders, ref] = await Promise.all([
        db.from('np_orders').select('id', { count: 'exact', head: true }).eq('user_id', session.user.id),
        db.rpc('np_member_dashboard'),
      ]);
      if (mine !== turn) return;
      const d = ref.data;
      const pesanan = `<a class="m-orders" href="#/transaksi">Pesanan Anda: <b>${orders.error ? 'belum bisa dimuat' : orders.count}</b></a>`;
      if (ref.error || !d) {
        if (ref.error) console.error(ref.error);
        box.innerHTML = pesanan + `<p>${ref.error ? 'Data referral belum bisa dimuat.' : 'Referral berlaku untuk akun member dengan username.'}</p>` +
          (ref.error ? '<button type="button" class="btn">Coba lagi</button>' : '');
        const retry = box.querySelector('button');
        if (retry) retry.onclick = draw;
        return ofcBox(mine);
      }
      box.innerHTML = `<div class="m-hero">
          <input type="search" aria-label="Cari bulan komisi" placeholder="Cari bulan, misal: des" autocomplete="off" style="width:100%;margin-bottom:8px;padding:10px 14px;border-radius:12px;border:0;font:inherit;background:#fff;color:#111">
          <div data-saran hidden style="width:100%;margin-bottom:10px;border-radius:12px;overflow:hidden;background:#fff"></div>
          <span data-bulan style="display:block;font-size:1.2rem;font-weight:800;color:#fff">Komisi ${bulan(d.riwayat[0].bulan)}</span>
          <strong>${rp(d.riwayat[0].komisi)}</strong>
          <span>${Math.round(d.rate * 100)}% dari keuntungan pesanan sukses teman</span></div>
        <ul class="m-list">${row('Total teman diajak', d.total)}${row('Teman baru bulan ini', d.baru)}</ul>${pesanan}
        <h2>Teman Anda</h2>${d.teman.length
          ? `<ul class="m-list">${d.teman.map(t => row(`${esc(t.nama)}<small>${Number(t.transaksi)} transaksi</small>`, rp(t.komisi))).join('')}</ul>`
          : '<p>Belum ada teman. Bagikan link referal Anda di bawah.</p>'}`;
      // server mengirim 6 bulan terakhir menurut kalender WIB, jadi daftar ini bergeser sendiri
      const cari = box.querySelector('input[type=search]'), saran = box.querySelector('[data-saran]');
      const pilih = h => {
        box.querySelector('[data-bulan]').textContent = `Komisi ${bulan(h.bulan)}`;
        box.querySelector('.m-hero strong').textContent = rp(h.komisi);
        cari.value = bulan(h.bulan);
        saran.hidden = true;
        cari.blur();
      };
      const cocok = () => d.riwayat.filter(h => bulan(h.bulan).toLowerCase().includes(cari.value.trim().toLowerCase()));
      const tampil = () => {
        const list = cocok();
        saran.replaceChildren(...list.map(h => {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = bulan(h.bulan);
          b.style.cssText = 'display:block;width:100%;padding:12px 14px;border:0;border-bottom:1px solid #e2e8ec;background:#fff;color:#111;font:inherit;text-align:left';
          b.onclick = () => pilih(h);
          return b;
        }));
        if (!list.length) saran.innerHTML = '<p style="padding:12px 14px;color:#111">Tidak ada dalam 6 bulan terakhir.</p>';
        saran.hidden = false;
      };
      const bulanIni = () => new Date().toISOString().slice(0, 7), dimuat = bulanIni();
      cari.oninput = tampil;
      // halaman yang dibiarkan terbuka sampai ganti bulan akan memuat ulang datanya
      cari.onfocus = () => bulanIni() !== dimuat ? draw() : (cari.value = '', tampil());
      cari.onkeydown = e => { if (e.key === 'Enter' && cocok()[0]) pilih(cocok()[0]); };
      await ofcBox(mine);
    };

    const { data: { subscription } } = db.auth.onAuthStateChange(() => {
      if (!box.isConnected) return subscription.unsubscribe();
      setTimeout(draw, 0);
    });
    draw();
  };
})();
