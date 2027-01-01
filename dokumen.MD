# Perbaikan registrasi & login member NOL PAY

## Akar masalah
1. app.js (commit 0b2ed72) menampilkan "Username atau nomor WhatsApp mungkin sudah terdaftar" untuk SEMUA error signUp.
2. app.js (commit 891f3ad) berisi blok kode ganda: SyntaxError, sehingga seluruh app.js tidak berjalan.
3. Tidak ada jaminan WhatsApp unik; 08 / 62 / +62 tidak disamakan.
4. Penyebab error server di balik pesan (no. 1) belum terbukti: database produksi belum bisa diperiksa.

## Urutan penerapan
1. Backup database.
2. Supabase > SQL Editor: jalankan supabase/test/np_audit_member.sql (hanya membaca). Simpan hasilnya.
   - Bagian 5: bila akun member memakai domain selain member.domainkamu.com, BERHENTI.
3. Supabase > Authentication > pengaturan provider Email: Email aktif, pendaftaran diizinkan,
   "Confirm email" MATI, panjang minimal password 8.
4. SQL Editor: jalankan supabase/migrations/20270101000000_np_member_identity.sql satu kali.
5. Push app.js dan file baru ke GitHub (branch main); Vercel deploy otomatis. Tidak ada Edge Function yang perlu di-deploy.
6. Muat ulang nolpay.vercel.app, daftar satu akun uji, coba daftar ulang dengan nomor sama format 62, lalu login akun lama.

Bila muncul "Konfigurasi Supabase bermasalah (kode: ...)": buka Supabase > Logs > Auth dan lihat error aslinya,
lalu cocokkan dengan hasil audit bagian 1, 2, dan 4.

## Catatan
- Akun lama dengan WhatsApp ganda tetap utuh dan bisa login. Akun tertua memegang nomor; yang lain dicatat di wa_duplikat.
- np_check_member bisa dipanggil tanpa login, jadi orang bisa menanyakan apakah sebuah nomor terdaftar.
- Menambah user member lewat Dashboard sekarang wajib menyertakan metadata whatsapp.
- Bila kelak ada fitur ganti nomor WhatsApp, np_member_identities harus ikut diperbarui.
- Pembatalan migration: lihat bagian bawah file SQL.

## Hasil uji (lokal, BUKAN di Supabase/Vercel produksi)
GoTrue v2.201.0, PostgREST v18, PostgreSQL 16, index.html + app.js di jsdom, supabase-js 2.45.4.
Skema np_profiles dan referral ditiru dari SQL di riwayat repo.
A, B, C, D, E, F, G: lulus. Balapan 20x4 permintaan nomor sama: tepat satu berhasil per putaran.
Username sama serentak: tepat satu berhasil. Tidak ada akun setengah jadi. Referral tetap tercatat.
API key salah ditiru oleh proxy uji. Browser Android asli belum diuji.
