# DompetKu v2 (Login, Daftar, Offline-First & Auto Cloud Sync)

Proyek Capacitor untuk Android & iOS lengkap dengan **GitHub Actions** dan fitur **Login/Daftar terpisah per akun**.

## Fitur Baru di v2
- **Login & Daftar Offline-First**: Pengguna bisa daftar & masuk meski tanpa internet. Kata sandi di-hash dengan SHA-256 secara lokal.
- **Data Terpisah per Akun**: Setiap akun memiliki ruang `localStorage` sendiri (`dompetku_state_v3_<userId>`), tidak saling tercampur.
- **Sinkronisasi Otomatis saat Online**: Saat perangkat kembali online, data yang berubah otomatis dikirim ke database (**Supabase / PostgreSQL**).
- **Ganti HP Tinggal Login**: Saat login di perangkat baru dalam kondisi online, data langsung ditarik otomatis dari database.
- **Kartu Akun di Pengaturan**: Menampilkan nama, email, status Online/Offline, tombol **Sinkron Sekarang**, dan tombol **Keluar**.

## Cara Mengaktifkan Database Cloud (Supabase)
1. Buat proyek gratis di https://supabase.com
2. Buka **SQL Editor** lalu jalankan isi file `database/schema.sql`.
3. Buka **Project Settings → API**, salin **Project URL** dan **anon public key**.
4. Tempel ke dalam `www/db.js` pada `SUPABASE_URL` dan `SUPABASE_ANON_KEY`.

## Cara Build APK di GitHub
1. Buat repository baru di GitHub.
2. Ekstrak file ZIP ini lalu upload seluruh isinya (pastikan `.github/workflows/build-apk.yml` ikut).
3. Buka tab **Actions** → pilih **Build Android APK & iOS** → unduh artifact **`DompetKu-Android-APK`**.
