# Digital Signature Wall & Attendance System

Aplikasi web static frontend untuk pencatatan kehadiran dan tanda tangan digital secara bersamaan (dirancang untuk menampung hingga 500 peserta concurrent burst) dengan layar proyektor Admin real-time.

## Struktur Proyek

```text
.
├── index.html          # Halaman login & kanvas tanda tangan peserta (Mobile-first)
├── admin/
│   └── index.html      # Portal Admin (/admin): Live Signature Wall & tabel manajemen peserta
├── css/
│   └── style.css       # Kustomisasi UI sudut tegas, kanvas touch-action, mode fullscreen
├── js/
│   ├── config.js       # Konfigurasi SUPABASE_URL & SUPABASE_ANON_KEY
│   ├── user.js         # Logika peserta, SignaturePad, kompresi PNG, auto-retry
│   └── admin.js        # Auth guard, Realtime wall, SheetJS impor/ekspor Excel
├── sql/
│   └── schema.sql      # Skema PostgreSQL, index, RLS, Storage bucket, Realtime, & RPC
└── README.md           # Panduan konfigurasi & deployment
```

## 1. Konfigurasi Supabase

1. Buat proyek baru di [Supabase](https://supabase.com/).
2. Buka menu **SQL Editor**, salin seluruh isi file `sql/schema.sql`, lalu jalankan (**Run**). Skrip ini akan otomatis membuat:
   - Tabel `participants` beserta index komposit `(identifier, access_code)` dan `(has_signed, signed_at DESC)`.
   - Row Level Security (RLS) yang membatasi akses tabel langsung hanya untuk `authenticated` (Admin).
   - Storage bucket `signatures` (Public Read + Upload PNG untuk `anon` dan `authenticated`).
   - Publikasi Realtime pada tabel `participants`.
   - Fungsi RPC `verify_participant` dan `submit_signature` (`SECURITY DEFINER`).
3. Buat akun Admin di menu **Authentication -> Users -> Add user** (Email & Password).
4. Buka **Project Settings -> API**, lalu salin **Project URL** dan **anon public key**.
5. Edit file `js/config.js` dan masukkan kredensial tersebut:
   ```js
   const SUPABASE_URL = 'https://xxxxx.supabase.co';
   const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...';
   ```

## 2. Deployment ke GitHub Pages

1. Push seluruh file ke repository GitHub Anda (misalnya branch `main`).
2. Di repository GitHub, buka **Settings -> Pages**.
3. Pada bagian **Build and deployment**, pilih:
   - **Source**: `Deploy from a branch`
   - **Branch**: `main` / `/ (root)`
4. Klik **Save** dan tunggu beberapa saat hingga URL GitHub Pages aktif:
   - Halaman Peserta: `https://<username>.github.io/<repo>/`
   - Halaman Admin: `https://<username>.github.io/<repo>/admin`

## 3. Alur Operasional Acara

1. **Impor Daftar Site**: Masuk ke `admin.html`, buka tab **Monitoring & Manajemen Peserta**, unduh contoh file dari **Unduh Template Site (.xlsx)** (atau gunakan `template-peserta.xlsx` berisi 1 kolom `site`), lalu unggah melalui tombol **Impor Site (.xlsx / .csv)**.
2. **Registrasi & Tanda Tangan Peserta**: Peserta membuka `index.html`, memilih **Site** dari dropdown, menuliskan **Nama Lengkap**, lalu membubuhkan tanda tangan di kanvas.
3. **Layar Proyektor**: Buka tab **Live Signature Wall**, lalu klik **Mode Layar Penuh** untuk menampilkan progres kehadiran dan kolase tanda tangan secara real-time.
4. **Ekspor Laporan**: Klik **Ekspor Laporan Kehadiran (.xlsx)** di dashboard Admin untuk mengunduh rekap kehadiran beserta waktu dan tautan tanda tangan.
