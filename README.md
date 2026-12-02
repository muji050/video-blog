# Layar Kita – Video Blog

Website video blog (majalah video) berbahasa Indonesia. Dibuat dengan Node.js + Express 5 + EJS. Desain dan kodenya orisinal. Tata letaknya mengikuti genre "video magazine": header + navigasi kategori, hero video unggulan, grid video terbaru, section per kategori, sidebar video populer, halaman detail dengan player YouTube, video terkait, dan footer.

## Menjalankan

```powershell
npm install
npm run dev
```

Buka http://localhost:3100. `npm run dev` memakai `node --watch`, jadi server restart otomatis saat `server.js` berubah. Perubahan `data/videos.json`, view EJS, CSS, dan JS langsung terlihat setelah refresh.

## Halaman

| URL | Isi |
| --- | --- |
| `/` | Beranda: hero, video terbaru, section per kategori, sidebar |
| `/kategori/:slug` | Daftar video per kategori |
| `/video/:slug` | Detail video, player YouTube (dimuat saat diklik), video terkait, sebelumnya/berikutnya |
| `/cari?q=...` | Pencarian judul, ringkasan, kategori, dan tag |
| `/api/videos` | Data video dalam JSON |

## CMS admin

Buka http://localhost:3100/admin dan masuk dengan `ADMIN_PASSWORD` dari file `.env` (salin dari `.env.example` bila belum ada). Tanpa `ADMIN_PASSWORD`, halaman admin terkunci.

- **Dashboard** (`/admin`): tayangan dan jumlah putar 7/14/30 hari dengan perbandingan periode sebelumnya, rasio putar, grafik harian (arahkan kursor ke batang untuk detail, atau "Lihat tabel"), video teratas, tayangan per kategori, dan video terbaru.
- **Video** (`/admin/videos`): cari/filter, edit, hapus.
- **Upload Video** (`/admin/videos/baru`): upload file MP4/WebM (maks 500 MB, ubah lewat `MAX_VIDEO_MB` di `.env`) dengan progress bar, atau tempel link YouTube. Bisa upload thumbnail, set draf/terbit, dan tandai sebagai video unggulan di hero.
- **Kategori** (`/admin/kategori`): tambah, ganti nama, hapus (hanya jika kosong).
- **Komentar** (`/admin/komentar`): lihat semua komentar beserta email pengirim, filter per video, sembunyikan/tampilkan, atau hapus.

## Komentar

Pengunjung bisa berkomentar di bawah setiap video tanpa login, cukup isi nama, email, dan komentar. Komentar langsung tampil. Email hanya terlihat oleh admin. Perlindungan spam: kolom jebakan (honeypot) untuk bot, jeda 30 detik antar komentar, dan maksimal 10 komentar per jam per pengunjung. Data disimpan di `data/comments.json`.

Statistik disimpan di `data/stats.json`. Tayangan dihitung saat halaman video dibuka, "diputar" saat tombol putar ditekan. Satu pengunjung dihitung sekali per video tiap 30 menit, dan bot diabaikan. Angka "Total" di situs = angka awal `views` di `videos.json` + tayangan yang tercatat.

File upload disimpan di `public/uploads/`. Saat deploy ke Hostinger, pastikan folder `data/` dan `public/uploads/` **tidak tertimpa** ketika kode diperbarui, dan rutin dicadangkan.

## Menambah video secara manual

Selain lewat CMS, bisa juga edit `data/videos.json`. Setiap video butuh:

- `slug`: bagian URL, unik, huruf kecil dengan tanda hubung
- `youtubeId`: ID dari URL YouTube (`youtube.com/watch?v=ID_INI`)
- `title`, `category` (slug dari daftar `categories`), `duration` (mis. `"7:44"`), `date` (`YYYY-MM-DD`)
- `views`, `author`, `featured` (`true` = tampil di hero), `excerpt`, `body` (array paragraf), `tags`

Thumbnail diambil otomatis dari YouTube (`i.ytimg.com/vi/<ID>/hqdefault.jpg`).

## Konten demo

Video contoh adalah film terbuka dari Blender Foundation / Blender Studio (lisensi Creative Commons), diputar lewat embed YouTube resmi. Jumlah tayangan di data hanyalah angka contoh. Ganti dengan video Anda sendiri sebelum dipublikasikan.

## Deploy ke Hostinger (Node.js)

- Entry point: `server.js`, perintah start: `npm start`
- Port dibaca dari variabel `PORT` (bawaan 3100)
- Butuh Node.js 20.12 atau lebih baru (memakai `process.loadEnvFile`)
- Isi `ADMIN_PASSWORD` dan `SESSION_SECRET` di file `.env` server atau di pengaturan Environment Variables Hostinger
