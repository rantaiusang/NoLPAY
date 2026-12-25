// Konfigurasi Supabase NOL PAY
// Hanya publishable key, bukan service_role.

window.NP_CONFIG = {
  url: "https://renfwkjadjokdsruwrgo.supabase.co",
  anonKey: "sb_publishable_2sCeF_pYZTIV_RO0lFOzOQ_3J89t7NM",
  // Login Pi Network (nilai dari Pi Developer Portal, semuanya aman dipublikasikan)
  pi: {
    sandbox: false, // true hanya saat menguji lewat Pi Sandbox
    clientId: "",   // OAuth Client ID; kosong = login Pi hanya di Pi Browser
    redirectUri: "https://nolpay.vercel.app/"
  }
};
