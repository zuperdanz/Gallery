# My Gallery — versi GitHub Pages (tanpa PHP, tanpa database)

Website statis. Foto disimpan di folder `photos/` dan datanya di `photos.json`,
keduanya di dalam repositori GitHub Anda. Pemilik mengunggah/menghapus foto langsung
dari browser lewat GitHub API.

## 1. Pasang di GitHub Pages
1. Buat repositori publik baru di GitHub (mis. `my-gallery`).
2. Unggah **semua isi folder ini** ke repositori (termasuk `.nojekyll`, `photos.json`, `config.js`).
3. Repositori → **Settings → Pages** → Source: *Deploy from a branch* → Branch: `main`, folder `/ (root)` → Save.
4. Tunggu ±1 menit. Alamat website: `https://USERNAME.github.io/my-gallery/`

## 2. Buat token pemilik (sekali saja)
1. GitHub → foto profil → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. *Repository access*: **Only select repositories** → pilih repositori galeri ini.
3. *Permissions → Repository permissions → Contents*: **Read and write**.
4. Generate, lalu salin tokennya (`github_pat_...`). Simpan, GitHub hanya menampilkannya sekali.

## 3. Login & upload
1. Buka website → **Owner login** → isi `USERNAME/my-gallery` dan token tadi.
2. Klik **Upload Photo** (atau seret foto ke halaman). Foto dikecilkan otomatis di browser,
   lalu dikirim sebagai satu commit.
3. Foto langsung tampil bagi Anda. Pengunjung melihatnya setelah GitHub Pages selesai
   memperbarui (±1 menit).

Token hanya tersimpan di browser Anda (localStorage) dan tidak ada di kode website.
Klik **Log out** untuk menghapusnya, terutama di komputer bersama.

## Catatan
- Siapa pun tanpa token hanya bisa melihat. Upload/hapus ditolak oleh GitHub sendiri.
- Repositori publik berarti semua foto bisa dilihat dan diunduh publik.
- Batas GitHub: sarankan repositori/Pages di bawah ±1 GB. Foto dikecilkan (sisi terpanjang 2560 px)
  sehingga ±1 MB per foto, kira-kira beberapa ratus sampai ribuan foto.
- Domain sendiri? Isi `owner` dan `repo` di `config.js`.
- Uji lokal: file harus dibuka lewat server (mis. `python -m http.server`), bukan dengan klik dua kali.
