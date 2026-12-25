// Login dengan Pi Network. Muat file ini SEBELUM app.js.
// Di Pi Browser memakai Pi SDK; di browser biasa memakai Pi Sign-in (OAuth).
(() => {
  const cfg = window.NP_CONFIG || {}, pi = cfg.pi || {};
  const STATE_KEY = 'np_pi_state';
  const inPiBrowser = /PiBrowser/i.test(navigator.userAgent);

  // Tangkap hasil redirect Pi Sign-in (#access_token=...) lalu segera bersihkan URL,
  // sebelum router dan Supabase di app.js sempat membacanya.
  let back = null;
  const params = new URLSearchParams(location.hash.slice(1));
  const saved = sessionStorage.getItem(STATE_KEY);
  if (saved && params.get('state') && (params.has('access_token') || params.has('error'))) {
    sessionStorage.removeItem(STATE_KEY);
    back = params.get('state') !== saved ? { error: 'state' }
      : { token: params.get('access_token'), error: params.get('error') };
    history.replaceState(null, '', location.pathname + '#/akun');
  }

  let sdk;
  const loadSdk = () => sdk ||= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = 'https://sdk.minepi.com/pi-sdk.js';
    s.onload = ok;
    s.onerror = () => { sdk = null; s.remove(); fail(new Error('Pi SDK gagal dimuat.')); };
    document.head.append(s);
  }).then(() => window.Pi.init({ version: '2.0', sandbox: !!pi.sandbox }));

  // token Pi diperiksa di server, lalu ditukar menjadi sesi Supabase
  async function exchange(db, accessToken) {
    const { data, error } = await db.functions.invoke('np-pi-auth', { body: { accessToken } });
    if (error) throw new Error('Server menolak login Pi. Coba lagi.');
    const r = await db.auth.verifyOtp({ token_hash: data.token_hash, type: 'email' });
    if (r.error) throw new Error('Sesi gagal dibuat. Coba lagi.');
  }

  // null berarti halaman dialihkan ke Pi Sign-in
  async function getToken() {
    if (inPiBrowser) {
      await loadSdk();
      const auth = await window.Pi.authenticate(['username'], () => {});
      return auth.accessToken;
    }
    if (!pi.clientId) throw new Error('Buka situs ini di Pi Browser untuk masuk dengan Pi.');
    const state = crypto.randomUUID();
    sessionStorage.setItem(STATE_KEY, state);
    const url = new URL('https://accounts.pinet.com/oauth/authorize');
    url.search = new URLSearchParams({ response_type: 'token', client_id: pi.clientId,
      redirect_uri: pi.redirectUri, scope: 'username', state });
    location.assign(url);
    return null;
  }

  window.npPiMount = async (root, db) => {
    if (!root || !db) return;
    const box = document.createElement('div');
    box.className = 'pi-box';
    root.querySelector('.profile-link').before(box);
    const note = document.createElement('p');
    note.className = 'pi-note'; note.setAttribute('role', 'status');

    const draw = async () => {
      const { data: { session } } = await db.auth.getSession();
      const btn = document.createElement('button');
      btn.type = 'button';
      // saat sudah masuk, tab dan formulir disembunyikan
      root.querySelector('.auth-tabs').hidden = !!session;
      const tab = root.querySelector('[data-tab][aria-pressed=true]').dataset.tab;
      root.querySelectorAll('form.auth').forEach(f => f.hidden = !!session || f.id !== tab);
      if (session) {
        const u = session.user;
        const name = u.app_metadata?.pi_username ? '@' + u.app_metadata.pi_username : u.email.split('@')[0];
        const who = document.createElement('p');
        who.className = 'pi-who';
        who.textContent = `Masuk sebagai ${name}`;
        btn.className = 'btn'; btn.textContent = 'Keluar';
        btn.onclick = async () => { await db.auth.signOut(); note.textContent = ''; draw(); };
        box.replaceChildren(who, btn, note);
        // lencana hanya untuk akun Pi (app_metadata diisi oleh server)
        if (u.app_metadata?.pi_username) {
          const badge = document.createElement('p');
          badge.className = 'lvl pioneer';
          badge.textContent = '★ Pioneer';
          who.after(badge);
        }
      } else {
        btn.className = 'btn pi-btn'; btn.textContent = 'Masuk dengan Pi Network';
        btn.onclick = () => run(btn, getToken);
        box.replaceChildren(btn, note);
      }
    };

    async function run(btn, source) {
      if (btn) btn.disabled = true;
      note.textContent = 'Menghubungkan ke Pi...';
      try {
        const token = await source();
        if (!token) return;
        await exchange(db, token);
        note.textContent = '';
        await draw();
      } catch (e) {
        console.error(e);
        note.textContent = e?.message || 'Login Pi dibatalkan atau gagal.';
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    // form username/password yang berhasil juga memperbarui tampilan
    const { data: { subscription } } = db.auth.onAuthStateChange(event => {
      if (!box.isConnected) return subscription.unsubscribe();
      if (event === 'SIGNED_IN') setTimeout(draw, 0);
    });

    await draw();
    if (back) {
      const result = back; back = null;
      if (result.error) note.textContent = 'Login Pi dibatalkan atau gagal. Coba lagi.';
      else run(null, async () => result.token);
    }
  };
})();
