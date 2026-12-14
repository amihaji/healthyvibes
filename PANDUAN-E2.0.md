<<<<<<< HEAD
# Healthy Vibes E2.0 Database Optimization

Paket berisi source lengkap dari E.1.6, pengujian, dan migrasi staging. Pertahankan arsip E.1.6 sebagai versi rollback. Pilih folder `healthyvibes` hasil ekstrak sebagai folder kerja.

## 1. Instalasi di staging

1. Gunakan project Google Apps Script, folder Drive, dan Spreadsheet staging yang terpisah. Gunakan data fiktif untuk uji pertama. Untuk uji data lama, siapkan salinan privat E.1.6 yang memiliki 23 tab. Tempatkan file Spreadsheet tersebut **langsung di dalam** folder root staging. Pastikan logo, QRIS, foto, invoice dan bukti transaksi pada salinan mengacu ke salinan Drive staging jika diperlukan. Pastikan entri backup yang akan diuji berasal dari folder staging. Data akun, token sesi dan kontak yang disalin harus diperlakukan sebagai data privat.
2. Simpan salinan tambahan database dan folder Drive staging serta catat Script Properties staging sebelum migrasi. Jeda penggunaan staging dan trigger backup staging selama migrasi. Jangan mengedit Sheet atau menjalankan beberapa proses migrasi sekaligus.
3. Salin `.clasp.example.json` menjadi `.clasp.json`. Isi `scriptId` dengan **Script ID staging** dari Settings project Apps Script. Jalankan `clasp push` dari folder `healthyvibes` setelah memeriksa file konfigurasi tersebut. Anda juga dapat mengunggah file `.gs` dan manifest `apps-script/appsscript.json` dari editor project staging.
4. Pada **Project Settings > Script properties**, atur nilai berikut. Spreadsheet utama staging pada langkah ini adalah salinan E.1.6, sebelum dipisah.

| Properti | Isi |
| --- | --- |
| `DATABASE_ID` | ID Spreadsheet salinan staging |
| `ROOT_FOLDER_ID` | ID folder root staging yang langsung berisi salinan tadi |
| `HV_E2_STAGING_SCRIPT_ID` | Script ID project staging |
| `HV_E2_STAGING_SOURCE_ID` | ID yang sama dengan `DATABASE_ID` untuk mengikat migrasi ke salinan yang dipilih |
| `FOLDER_PRODUK`, `FOLDER_INVOICE`, `FOLDER_STRUK`, `FOLDER_TANDATERIMA`, `FOLDER_BACKUP` | ID masing-masing folder privat staging |
| `SECURITY_KEY` | Kunci tersendiri untuk staging |

Untuk database baru yang masih kosong, jalankan `installHealthyVibes` di project staging kosong guna membuat tab dan folder. Setelah itu, isi dua properti `HV_E2_STAGING_...` sebelum menjalankan migrasi. Untuk login, jalankan `verifyAuthRuntime` dan gunakan akun uji. `createFirstAdmin` hanya berlaku bila tab Users kosong. Panduan autentikasi lama tersedia di `apps-script/panduan-pemasangan.md`. Untuk uji pengiriman email atau WhatsApp, gunakan akun dan tujuan pengujian.

## 2. Migrasi database staging

1. Jalankan `verifyHealthyVibesE2Database` dari editor project staging. Periksa jumlah baris, header, kunci kosong atau ganda, dan jumlah kunci referensi yang hilang. Audit referensi bersifat diagnostik karena riwayat lama dapat mengacu ke master yang sudah dihapus. Cocokkan temuan dengan salinan E.1.6.
2. Jalankan `migrateHealthyVibesE2Staging`. Fungsi memeriksa konfigurasi staging dan header E.1.6, membuat dua target di subfolder `MIGRASI-E2-...`, memeriksa kembali jumlah baris, lalu membandingkan nilai sel sebelum mengaktifkan target. Formula pada tab yang dikelola menghentikan migrasi agar referensi formula tidak rusak saat spreadsheet dipisah. Jika berhenti pada validasi, periksa penyebabnya pada **salinan staging**.
3. Setelah berhasil, `HV_DATABASE_LAYOUT` menunjuk kedua target. `DATABASE_ID` tetap menunjuk salinan E.1.6 sehingga tersedia untuk rollback. `dbHealthyVibes` berisi 21 tabel aplikasi. `dbTranslog` berisi AuditLog dan BackupLog. Jalankan audit kembali dan bandingkan jumlah baris serta temuan relasinya. Menjalankan migrasi kembali pada layout aktif mengembalikan status `ALREADY_ACTIVE`.
4. Deploy versi baru di project staging. Isi `apiUrl` pada `js/config.js` dengan URL `/exec` staging dan buka frontend melalui server HTTP lokal atau HTTPS. URL dikosongkan pada paket supaya salinan frontend tidak tersambung ke produksi. Jalankan uji manual pada bagian 5.

Generator ID internal berurutan per tabel pada layout dua database. Nilai pertama `100001`, atau setelah maksimum ID enam digit jika sudah ada. Angka yang sudah dialokasikan dapat terlewati ketika operasi gagal. ID historis disalin utuh. `idProduk` seperti `DR001` dan `SN013`, nomor pesanan publik, ID baris anak deterministik, token serta referensi teknis tetap memakai kontrak E.1.6. Jika salinan staging memerlukan batas atas kode historis yang sudah terhapus dari data, bawa counter `MASTER_CODE_<ID database staging>_<awalan>` yang relevan sebelum migrasi.

## 3. Backup dan pemulihan

1. Di menu Backup pada staging, buat backup sebagai Admin. Periksa status `COMPLETED`, `manifest.json` versi 2, salinan `DATABASE` dan `TRANSLOG`, serta salinan media. Backup dari mode database tunggal masih memakai manifest versi 1.
2. Pilih backup selesai dan ketik `RESTORE KE STAGING`. Hasil tersedia di folder `RESTORE-STAGING-...`. Pemulihan menyalin file ke folder baru, mengarahkan referensi media ke salinan, mematikan pesanan, mencabut sesi lama, dan menandai reset password lama sebagai terpakai. Catatan backup selesai pada salinan dijadikan `ARCHIVED` agar tidak menawarkan pemulihan ulang ke lokasi backup asal.
3. Untuk membuka hasil restore, pakai satu lagi project staging. Pindahkan nilai dari `konfigurasi-staging.json` ke Script Properties-nya. Map `folders` dipasang sebagai properti `FOLDER_<nama>`. Untuk manifest versi 2, pasang juga nilai string `HV_DATABASE_LAYOUT` dan setiap pasangan nama/nilai pada `counterProperties`. Siapkan kunci keamanan khusus project tersebut. Uji login, media dan pengaturan sebelum membuka pemesanan di staging.

## 4. Rollback staging

- Bila migrasi gagal **sebelum aktivasi**, salinan E.1.6 tetap aktif. Periksa pesan eksekusi dan jalankan ulang setelah penyebabnya diperbaiki. Percobaan yang terhenti dapat meninggalkan folder target parsial untuk diperiksa.
- Bila rollback dilakukan **setelah aktivasi**, hentikan aktivitas staging. Simpan backup kedua spreadsheet E2 jika perlu menyimpan transaksi uji terbaru. Hapus properti `HV_DATABASE_LAYOUT` di project staging untuk kembali ke `DATABASE_ID`. Deploy kembali E.1.6 pada project staging bila juga ingin kembali ke backend lama. Periksa URL frontend uji dan jalankan kembali uji katalog, login, serta pesanan.
- Salinan E.1.6 adalah snapshot sebelum pemisahan. Transaksi yang dibuat pada E2 tetap berada di target E2. Jika diperlukan, ekspor dan rekonsiliasi transaksi tersebut sebelum memakai database lama lagi.

## 5. Verifikasi melalui Google Apps Script staging

| Uji | Kriteria lulus |
| --- | --- |
| Migrasi dan ulang migrasi | 21 + 2 tab, jumlah baris dan nilai sel konsisten, kode produk lama sama, pemanggilan kedua `ALREADY_ACTIVE` |
| Login dan akses | Admin, Operator, Konsumen sesuai hak akses, sesi lama dari restore ditolak |
| Katalog dan master | Produk lama tampil. Produk baru memperoleh ID internal enam digit dan kode produk bisnis sesuai kategori. Foto dan ukuran tampil di desktop serta HP. |
| Pesanan dan stok | Checkout normal, retry request yang sama, dua checkout untuk stok terakhir, perubahan status, pembayaran, invoice, pengiriman, tanda terima dan testimoni |
| Audit, laporan dan backup | Audit transaksi tercatat di `dbTranslog`, laporan sesuai transaksi, backup dan restore bisa membuka salinan dua database |
| Rollback | Staging kembali membaca salinan E.1.6 dan backup E2 tetap dapat diperiksa |

Hasil pengujian lokal ada di `HASIL-PENGUJIAN-E2.0.md`. Lakukan uji staging Google dengan project dan data yang terisolasi sebelum merencanakan penerapan ke produksi.
=======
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
>>>>>>> 9765b390fea350a2c3af98ea25da723c5a942039
