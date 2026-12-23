// Autentikasi admin: password scrypt + sesi cookie. Tidak memakai Supabase Auth.
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { Buffer } from "node:buffer";

const ORIGIN = Deno.env.get("NP_ADMIN_ORIGIN") ?? "https://nolpay.vercel.app";
const COOKIE = "__Host-np_admin";
const MAX_AGE = 8 * 3600, IDLE = 3600; // detik
const N = 32768, R = 8, P = 3;

export class HttpError extends Error {
  constructor(public status: number, message: string, public headers: Record<string, string> = {}) { super(message); }
}
const must = (r: any) => { if (r.error) throw new Error(r.error.message); return r.data; };
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const derive = (password: string, salt: string): Promise<Buffer> => new Promise((ok, fail) =>
  scrypt(password, Buffer.from(salt, "base64"), 32, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 }, (e, k) => e ? fail(e) : ok(k as Buffer)));
async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("base64");
  return { password_salt: salt, password_hash: (await derive(password, salt)).toString("base64") };
}
async function verify(password: string, hash: string, salt: string) {
  const a = await derive(password, salt), b = Buffer.from(hash, "base64");
  return a.length === b.length && timingSafeEqual(a, b);
}
function newPassword(v: unknown): string {
  if (typeof v !== "string" || v.length < 12 || v.length > 128) throw new HttpError(400, "Kata sandi baru harus 12 sampai 128 karakter");
  return v;
}
const cookie = (value: string, age: number) => ({ "Set-Cookie": `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}` });
const token = (req: Request) => req.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{43})(?:;|$)`))?.[1];

// hanya POST JSON dari situs sendiri (lapisan anti-CSRF di samping SameSite=Strict)
export function guardRequest(req: Request) {
  if (req.method !== "POST") throw new HttpError(405, "Metode tidak diizinkan");
  if (req.headers.get("origin") !== ORIGIN) throw new HttpError(403, "Asal permintaan ditolak");
  if (!req.headers.get("content-type")?.startsWith("application/json")) throw new HttpError(415, "Format permintaan ditolak");
}

async function throttle(db: any, req: Request, scope: string, subject: string) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  // IP bisa dipalsukan bila fungsi dipanggil langsung, jadi ada juga batas per akun
  const keys = [sha(`${scope}|pair|${subject}|${ip}`), sha(`${scope}|ip|${ip}`), sha(`${scope}|sub|${subject}`)];
  if (!must(await db.rpc("np_admin_rate_hit", { p_keys: keys, p_limits: [5, 20, 50] })))
    throw new HttpError(429, "Terlalu banyak percobaan. Coba lagi dalam 15 menit.", { "Retry-After": "900" });
  return [keys[0], keys[2]];
}

async function startSession(db: any, account: any) {
  const value = randomBytes(32).toString("base64url");
  must(await db.from("np_admin_sessions").insert({ token_hash: sha(value), admin_id: account.id,
    password_version: account.password_version, expires_at: new Date(Date.now() + MAX_AGE * 1000).toISOString() }));
  return cookie(value, MAX_AGE);
}

export async function login(db: any, req: Request, b: any) {
  const email = String(b.email ?? "").trim().toLowerCase().slice(0, 254);
  const password = typeof b.password === "string" ? b.password.slice(0, 128) : "";
  const keys = await throttle(db, req, "login", email);
  const account = must(await db.from("np_admin_accounts").select("*").eq("email", email).maybeSingle());
  // tetap hitung scrypt untuk email tak dikenal agar waktu respons tidak membedakan
  const ok = account ? await verify(password, account.password_hash, account.password_salt)
    : (await derive(password, "AAAAAAAAAAAAAAAAAAAAAA=="), false);
  if (!ok || !account.is_active) throw new HttpError(401, "Email atau kata sandi salah");
  must(await db.from("np_admin_login_attempts").delete().in("bucket", keys));
  return { body: { email: account.email }, headers: await startSession(db, account) };
}

// sekali pakai: butuh kunci setup rahasia, email dari secret, dan tabel akun masih kosong
export async function setup(db: any, req: Request, b: any) {
  await throttle(db, req, "setup", "setup");
  const secret = Deno.env.get("NP_ADMIN_SETUP_TOKEN") ?? "", email = (Deno.env.get("NP_ADMIN_EMAIL") ?? "").trim().toLowerCase();
  const denied = new HttpError(403, "Setup ditolak");
  if (secret.length < 32 || !email || !timingSafeEqual(Buffer.from(sha(String(b.token ?? ""))), Buffer.from(sha(secret)))) throw denied;
  const h = await hashPassword(newPassword(b.password));
  if (!must(await db.rpc("np_admin_bootstrap", { p_email: email, p_hash: h.password_hash, p_salt: h.password_salt }))) throw denied;
  return { body: { ok: true } };
}

export async function requireAdmin(db: any, req: Request) {
  const value = token(req), expired = new HttpError(401, "Silakan masuk", cookie("", 0));
  if (!value) throw new HttpError(401, "Silakan masuk");
  const id = sha(value), now = Date.now();
  const s = must(await db.from("np_admin_sessions").select("*").eq("token_hash", id).maybeSingle());
  if (!s || s.revoked_at || Date.parse(s.expires_at) <= now || now - Date.parse(s.last_seen_at) > IDLE * 1000) throw expired;
  const account = must(await db.from("np_admin_accounts").select("*").eq("id", s.admin_id).maybeSingle());
  if (!account?.is_active || account.password_version !== s.password_version) throw expired;
  must(await db.from("np_admin_sessions").update({ last_seen_at: new Date(now).toISOString() }).eq("token_hash", id));
  return { account, sessionId: id };
}

export async function logout(db: any, sessionId: string) {
  must(await db.from("np_admin_sessions").update({ revoked_at: new Date().toISOString() }).eq("token_hash", sessionId));
  return { body: { ok: true }, headers: cookie("", 0) };
}

export async function changePassword(db: any, req: Request, account: any, b: any) {
  await throttle(db, req, "password", account.id);
  if (!await verify(String(b.current ?? "").slice(0, 128), account.password_hash, account.password_salt))
    throw new HttpError(400, "Kata sandi lama salah");
  const next = newPassword(b.password), version = account.password_version + 1;
  // menaikkan versi langsung mematikan semua sesi lama
  must(await db.from("np_admin_accounts").update({ ...await hashPassword(next), password_version: version, updated_at: new Date().toISOString() }).eq("id", account.id));
  must(await db.from("np_admin_sessions").delete().eq("admin_id", account.id));
  return { body: { ok: true }, headers: await startSession(db, { id: account.id, password_version: version }) };
}
