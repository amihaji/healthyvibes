# Healthy Vibes E.2.0 | Instalasi Windows

Panduan ini menggantikan petunjuk instalasi versi lama. Paket menggunakan sumber E.1.6 yang dilampirkan dan komponen kompatibel dari kandidat E2. Simpan file ZIP dan BAT bersama di folder Downloads, di luar repository. Jangan mengekstrak sendiri.

## Persiapan

- Gunakan Windows dengan PowerShell 5.1 atau lebih baru, Node.js 22 atau lebih baru, dan Google Clasp yang sudah terhubung ke akun pemilik. Jika belum, buka terminal, jalankan `npm install -g @google/clasp`, lalu `clasp login`. Aktifkan Apps Script API di pengaturan akun jika diminta.
- Pastikan folder lama berisi index.html, apps-script, js/config.js dan .clasp.json dengan scriptId asli dan rootDir apps-script. Konfigurasi pribadi tidak dibagikan dalam ZIP. Simpan salinan perubahan yang hanya ada di editor Google. Catat deployment ID, URL /exec dan nomor versi sebelumnya. Hindari transaksi selama pergantian versi.
- Periksa Script Properties di Project Settings. Pertahankan SECURITY_KEY yang sudah ada (64 karakter heksadesimal), FONNTE_TOKEN, PUBLIC_APP_URL dan FRONTEND_ORIGINS. Jika belum punya kunci pada project baru, jalankan buat-kunci-keamanan.ps1 secara lokal. Jangan mengganti kunci project aktif. Jangan menaruh rahasia di GitHub, HTML atau log.

## Jalankan sekali

1. Klik dua kali INSTALL-E2.bat. Installer memeriksa SHA-256, mengekstrak ke folder sementara dan meminta lokasi aplikasi lama. Pilih folder induk apps-script. Tekan Enter untuk memasang. Periksa script ID dan URL yang ditampilkan.
2. Installer menguji paket, mencadangkan source di folder HV-backup di samping aplikasi, menyalin file dan menguji ulang. Simpan lokasi backup. Jika tes setelah penyalinan gagal, installer memulihkan file lokal. Folder .git, .github, .gitignore, .gitattributes, .clasp.json, js/config.js dan konfigurasi tambahan dipertahankan. Backup tidak memuat .git, node_modules atau .env. Jangan bagikan folder backup.
3. Periksa hasil clasp status. Pastikan Fresh.gs, Store.gs dan appsscript.json disertakan. Ketik PUSH hanya untuk proyek yang benar. Enter berhenti di lokal. Push memperbarui kode editor dan dapat memengaruhi trigger yang menjalankan kode terbaru. Installer tidak menjalankan git push atau deployment.
4. Di editor Google, buka Project Settings > Script Properties. Tambahkan INITIAL_ADMIN_USERNAME (minimal 6 karakter) dan INITIAL_ADMIN_PASSWORD (unik, minimal 12 karakter dan maksimal 72 byte). Simpan. Kembali ke Editor. Pilih installFreshE2 dan klik Run. Tinjau izin akun Google untuk Spreadsheet, Drive, email dan layanan eksternal. Setujui jika akun, proyek serta izinnya sesuai. Jangan jalankan fungsi migrasi staging atau pembersihan lama.
5. Tunggu hingga selesai. Execution log berisi URL dua Spreadsheet baru dan folder privat. Buka keduanya. Jalankan checkFreshE2 dan runRuleTests dari editor. Pastikan 21 tabel utama dan 2 log siap, tanpa error. auditHealthyVibesE2 menampilkan ringkasan ID. Jika gagal lihat ROLLBACK.md. Pemanggilan ulang pada layout fresh aktif memeriksa database yang sama.
6. Login Admin pertama mengharuskan ganti password. Lengkapi kontak akun dan uji pemulihan. Data transaksi, akun lama dan katalog lama tidak diimpor. Tambahkan kategori dengan awalan yang sesuai, produk, harga, jadwal, persediaan, area, tarif, metode bayar dan pengaturan toko. Toko awalnya tertutup. Kode lama per produk tidak dapat disimpulkan dari katalog gambar yang hanya mencantumkan UUID. Jika harus sama persis dengan data sebelumnya, cocokkan kode dan urutan dengan catatan lama sebelum membuka toko.

## Sebelum rilis

Gunakan project uji terpisah untuk pengujian live jika ada toko aktif. Gunakan URL uji hanya pada salinan privat frontend. Periksa login, reset dengan alamat sendiri, checkout langsung dan preorder, pembayaran, unggah Drive, invoice, laporan, backup dan restore staging. Daftar lengkap ada di HASIL-PENGUJIAN-E2.0.md. Jangan membuka toko sebelum seluruh uji penting lulus.

Setelah disetujui pemilik, buka Deploy > Manage deployments. Pilih deployment Web App **yang URL-nya sama dengan js/config.js**, klik Edit, pilih New version, lalu Deploy. Pertahankan pengaturan akses dan akun eksekusi lama. Jangan pilih New deployment. Bandingkan URL sebelum dan sesudah. Uji kembali toko. Frontend dan workflow GitHub tidak perlu dipublikasikan ulang untuk perubahan backend ini.

## Operasional

- Kelola data lewat aplikasi. Jangan mengedit ID, mengurutkan baris secara fisik, atau menghapus counter di Script Properties. Cache master publik berlaku maksimal 120 detik. Perubahan lewat aplikasi mengganti kunci cache. Stok, pembayaran, akun dan sesi tidak memakai cache tabel lintas permintaan.
- Gunakan menu Backup. Pastikan status COMPLETED dan kedua salinan tersedia. Restore hanya membuat folder RESTORE-STAGING dan konfigurasi terpisah. Salin nilai HV_DATABASE_LAYOUT, DATABASE_ID, ROOT_FOLDER_ID dan tiap pasangan counterProperties dari konfigurasi ke project uji terpisah. Atur rahasia uji terpisah, jalankan verifyAuthRuntime lalu checkFreshE2. Jangan menjalankan instalasi kosong di atas hasil restore. Sesi dan tautan reset lama dinonaktifkan dan toko ditutup.
- archiveAuditE2 dijalankan manual oleh pemilik saat sepi. Fungsi menyalin seluruh AuditLog ke folder ARSIP dan membandingkan isinya sebelum memangkas baris berurutan dari awal yang berumur lebih dari 180 hari. BackupLog tetap tersedia untuk restore. Simpan arsip terpisah karena backup reguler hanya mencakup dua database aktif dan folder media. Tidak ada penghapusan otomatis database lama.
