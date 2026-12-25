// Login Pi Network: periksa accessToken ke server Pi, lalu buat tiket sesi Supabase.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } });
const ORIGIN = Deno.env.get("NP_ORIGIN") ?? "https://nolpay.vercel.app";
const CORS = {
  "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { ...CORS, "Cache-Control": "no-store" } });
const must = (r: any) => { if (r.error) throw new Error(r.error.message); return r.data; };

// identitas hanya dipercaya dari server Pi, bukan dari data yang dikirim browser
async function piUser(accessToken: string) {
  const r = await fetch("https://api.minepi.com/v2/me", { headers: { Authorization: `Bearer ${accessToken}` } });
  if (r.status === 401) return null;
  if (!r.ok) throw new Error(`Pi API ${r.status}`);
  const me = await r.json();
  return me?.uid ? { uid: String(me.uid), username: String(me.username ?? "") } : null;
}

const findLink = async (uid: string) =>
  must(await db.from("np_pi_accounts").select("user_id").eq("pi_uid", uid).maybeSingle());

async function userIdFor(uid: string, username: string): Promise<string> {
  const link = await findLink(uid);
  if (link) return link.user_id;
  // email acak agar tidak bisa didaftarkan orang lain lebih dulu; tidak pernah dikirimi email
  const { user } = must(await db.auth.admin.createUser({
    email: `pi-${crypto.randomUUID()}@pi.nolpay.vercel.app`,
    email_confirm: true,
    app_metadata: { pi_username: username },
  }));
  const saved = await db.from("np_pi_accounts").insert({ pi_uid: uid, user_id: user.id, username });
  if (saved.error) {
    await db.auth.admin.deleteUser(user.id);
    // dua login bersamaan: pakai akun yang lebih dulu tersimpan
    const other = saved.error.code === "23505" ? await findLink(uid) : null;
    if (other) return other.user_id;
    throw new Error(saved.error.message);
  }
  return user.id;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return reply({ error: "Metode tidak diizinkan" }, 405);
  if (req.headers.get("origin") !== ORIGIN) return reply({ error: "Asal permintaan ditolak" }, 403);
  try {
    const { accessToken } = await req.json();
    if (typeof accessToken !== "string" || !accessToken || accessToken.length > 4096)
      return reply({ error: "Token tidak valid" }, 400);
    const me = await piUser(accessToken);
    if (!me) return reply({ error: "Token Pi ditolak" }, 401);

    const id = await userIdFor(me.uid, me.username);
    const { user } = must(await db.auth.admin.updateUserById(id, { app_metadata: { pi_username: me.username } }));
    must(await db.from("np_pi_accounts")
      .update({ username: me.username, last_login_at: new Date().toISOString() }).eq("pi_uid", me.uid));
    // generateLink hanya membuat token sekali pakai, tidak mengirim email
    const link = must(await db.auth.admin.generateLink({ type: "magiclink", email: user.email! }));
    return reply({ token_hash: link.properties.hashed_token });
  } catch (e) {
    console.error(e);
    return reply({ error: "Login Pi gagal" }, 500);
  }
});
