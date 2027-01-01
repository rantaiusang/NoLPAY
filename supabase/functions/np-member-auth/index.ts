// Registrasi & login member. Akun baru: nomor WhatsApp (phone) + password di Supabase Auth.
// Akun lama: identitas lamanya dicari di server, jadi browser tidak perlu tahu email apa pun.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const noStore = { auth: { persistSession: false, autoRefreshToken: false } };
const db = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, noStore);
const ORIGIN = Deno.env.get("NP_ORIGIN") ?? "https://nolpay.vercel.app";
const CORS = {
  "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { ...CORS, "Cache-Control": "no-store" } });
const must = (r: any) => { if (r.error) throw new Error(r.error.message); return r.data; };
const SALAH = "Username atau password salah.";

const normalizeWa = (s: string) => {
  const m = s.replace(/[\s().-]/g, "").match(/^(?:\+?62|0)(8\d{7,11})$/);
  return m ? "62" + m[1] : null;
};

async function sha(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
async function allowed(keys: string[], limits: number[]) {
  return must(await db.rpc("np_member_rate_hit", { p_keys: await Promise.all(keys.map(sha)), p_limits: limits }));
}

// klien terpisah per permintaan, agar sesi member tidak menempel di klien service_role
async function signIn(identity: { email: string } | { phone: string }, password: string) {
  const anon = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, noStore);
  const { data, error } = await anon.auth.signInWithPassword({ ...identity, password });
  if (error) {
    if (error.code === "invalid_credentials") return null;
    throw new Error(`${error.code ?? error.status}: ${error.message}`);
  }
  const { access_token, refresh_token } = data.session!;
  return { access_token, refresh_token };
}

async function login(username: string, password: string) {
  const row = must(await db.from("np_member_logins").select("user_id").eq("username", username).maybeSingle());
  if (!row?.user_id) return { message: SALAH };
  const { user } = must(await db.auth.admin.getUserById(row.user_id));
  const session = await signIn(user.email ? { email: user.email } : { phone: user.phone }, password);
  return session ? { ok: true, message: "Login berhasil.", session } : { message: SALAH };
}

async function register(username: string, whatsapp: string, password: string, ref: string) {
  // bersihkan pemesanan yang tertinggal bila proses sebelumnya terputus
  must(await db.from("np_member_logins").delete().is("user_id", null)
    .lt("created_at", new Date(Date.now() - 5 * 60_000).toISOString()));

  // PRIMARY KEY dan UNIQUE menjamin hanya satu pendaftar, termasuk bila bersamaan
  const reserved = await db.from("np_member_logins").insert({ username, whatsapp });
  if (reserved.error) {
    if (reserved.error.code !== "23505") throw new Error(reserved.error.message);
    const u = must(await db.from("np_member_logins").select("username").eq("username", username).maybeSingle());
    const w = must(await db.from("np_member_logins").select("username").eq("whatsapp", whatsapp).maybeSingle());
    return { message: [u && "Username sudah digunakan.", w && "WhatsApp sudah terdaftar."].filter(Boolean).join(" ") };
  }
  const release = () => db.from("np_member_logins").delete().eq("username", username).is("user_id", null);

  const { data, error } = await db.auth.admin.createUser({
    phone: whatsapp,
    password,
    phone_confirm: true, // tanpa SMS: kepemilikan nomor TIDAK diverifikasi
    user_metadata: { username, whatsapp, ...(ref && { ref }) },
    app_metadata: { np_username: username },
  });
  if (error) {
    await release();
    if (error.code === "phone_exists") return { message: "WhatsApp sudah terdaftar." };
    if (error.code === "weak_password") return { message: "Password terlalu lemah. Gunakan password lain." };
    throw new Error(`createUser ${error.code ?? error.status}: ${error.message}`);
  }
  const saved = await db.from("np_member_logins").update({ user_id: data.user.id }).eq("username", username);
  if (saved.error) {
    await db.auth.admin.deleteUser(data.user.id);
    await release();
    throw new Error(saved.error.message);
  }
  const session = await signIn({ phone: whatsapp }, password);
  return { ok: true, message: "Pendaftaran berhasil. Anda sudah masuk.", session };
}

// ---- pertanyaan pemulihan ----
const QUESTIONS = ["ibu", "makanan"];
const cleanAnswer = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").slice(0, 60);
const GAGAL = "Data tidak cocok. Setelah 5 kali salah, reset terkunci 24 jam.";

async function hashAnswer(answer: string, salt: string) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(answer), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: 100_000 }, key, 256);
  return [...new Uint8Array(bits)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

async function saveRecovery(userId: string, question: string, answer: string) {
  const salt = crypto.randomUUID();
  must(await db.from("np_member_recovery").upsert({ user_id: userId, question, salt,
    answer_hash: await hashAnswer(answer, salt), fails: 0, locked_until: null, updated_at: new Date().toISOString() }));
}

const userId = async (username: string) =>
  must(await db.from("np_member_logins").select("user_id").eq("username", username).maybeSingle())?.user_id;

async function resetPassword(username: string, question: string, answer: string, password: string) {
  const id = await userId(username);
  if (!id) return { message: "Username tidak ditemukan." };
  const punya = must(await db.from("np_member_recovery").select("user_id").eq("user_id", id).maybeSingle());
  if (!punya) return { message: "Akun ini belum mengatur pertanyaan pemulihan." };
  const row = must(await db.rpc("np_recovery_take", { p_user: id }))?.[0];
  if (!row || row.question !== question || row.answer_hash !== await hashAnswer(answer, row.salt)) return { message: GAGAL };
  must(await db.auth.admin.updateUserById(id, { password }));
  must(await db.rpc("np_revoke_sessions", { p_user: id }));
  must(await db.from("np_member_recovery").update({ fails: 0, locked_until: null }).eq("user_id", id));
  return { ok: true, message: "Password diganti. Silakan masuk dengan password baru." };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return reply({ message: "Metode tidak diizinkan." }, 405);
  if (req.headers.get("origin") !== ORIGIN) return reply({ message: "Asal permintaan ditolak." }, 403);
  try {
    const b = await req.json();
    const username = String(b.username ?? "").trim().toLowerCase().slice(0, 64);
    const password = String(b.password ?? "");
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
    const limit = { message: "Terlalu banyak percobaan. Coba lagi dalam 15 menit." };
    if (!username || !password || password.length > 72) return reply({ message: SALAH });

    if (b.action === "login") {
      if (!await allowed([`l|${username}|${ip}`, `l|ip|${ip}`, `l|u|${username}`], [10, 60, 30])) return reply(limit);
      return reply(await login(username, password));
    }
    const question = String(b.question ?? "");
    const answer = cleanAnswer(b.answer);
    const validQa = QUESTIONS.includes(question) && answer.length >= 3;
    const kurang = { message: "Pilih pertanyaan dan isi jawaban minimal 3 huruf." };

    if (b.action === "reset") {
      if (!await allowed([`x|ip|${ip}`], [10])) return reply(limit);
      if (!validQa) return reply(kurang);
      if (password.length < 8) return reply({ message: "Password minimal 8 karakter." });
      return reply(await resetPassword(username, question, answer, password));
    }
    if (b.action === "set_recovery") {
      if (!await allowed([`l|${username}|${ip}`, `l|ip|${ip}`, `l|u|${username}`], [10, 60, 30])) return reply(limit);
      if (!validQa) return reply(kurang);
      const masuk = await login(username, password);
      if (!masuk.ok) return reply({ message: SALAH });
      await saveRecovery(await userId(username), question, answer);
      return reply({ ok: true, message: "Pertanyaan pemulihan tersimpan." });
    }
    if (b.action === "register") {
      const whatsapp = normalizeWa(String(b.whatsapp ?? ""));
      if (!/^[a-z0-9_]{4,20}$/.test(username)) return reply({ message: "Username harus 4–20 karakter: huruf, angka, atau garis bawah." });
      if (!whatsapp) return reply({ message: "Format WhatsApp tidak valid." });
      if (password.length < 8) return reply({ message: "Password minimal 8 karakter." });
      if (!await allowed([`r|ip|${ip}`], [10])) return reply(limit);
      const ref = String(b.ref ?? "").toLowerCase();
      if (b.question && !validQa) return reply(kurang);
      const hasil = await register(username, whatsapp, password, /^[a-z0-9_]{4,20}$/.test(ref) ? ref : "");
      if (hasil.ok && validQa) {
        // akun sudah jadi; gagal menyimpan jawaban tidak boleh membatalkannya
        try { await saveRecovery(await userId(username), question, answer); }
        catch (e) {
          console.error("np-member-auth recovery:", (e as Error).message);
          hasil.message += " Pertanyaan pemulihan belum tersimpan, atur lagi di menu Masuk.";
        }
      }
      return reply(hasil);
    }
    return reply({ message: "Aksi tidak dikenal." }, 400);
  } catch (e) {
    console.error("np-member-auth:", (e as Error).message); // password tidak pernah dicatat
    return reply({ message: "Server akun bermasalah. Hubungi admin NOL PAY." });
  }
});
