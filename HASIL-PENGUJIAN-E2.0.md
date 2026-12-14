<<<<<<< HEAD
# Hasil pengujian Healthy Vibes E2.0

Pengujian dijalankan pada 10 Desember 2026 memakai Node.js v24.22.3. Baseline E.1.6 lulus 177 dari 177 uji. Paket E2.0 lulus 185 dari 185 uji, termasuk 8 uji baru. Google Sheets, Drive, Script Properties dan LockService disimulasikan oleh pengujian lokal.

| Tahap | Implementasi dan hasil |
| --- | --- |
| E.2.2 | Audit 23 skema dan kunci. Relasi diperiksa melalui jumlah referensi yang hilang tanpa mengeluarkan isi sel. Header salah, ID ganda dan formula diuji sebagai kondisi yang menghentikan migrasi. |
| E.2.3 | Pengelola database mengarahkan baca, tulis dan audit berdasarkan nama tabel. Mode database tunggal tetap dapat dipakai sebelum layout E2 diaktifkan. |
| E.2.4 | ID baru per tabel mulai 100001. Uji mencakup kelanjutan dari ID numerik lama, benturan lock, batas 999999, dan kontrak kode produk. |
| E.2.5 | Pemetaan header Products ke field API dipertahankan. Audit kode tidak menemukan kolom tambahan yang terbukti aman untuk dihapus, sehingga tidak ada penghapusan kolom baru. Kolom riwayat transaksi, snapshot, relasi dan keamanan dipertahankan. |
| E.2.6 | Simulasi migrasi memisahkan 21 tab utama dan 2 tab log. ID, kode produk dan nilai sel dibandingkan. Salinan sumber tetap utuh. |
| E.2.7 | Dalam simulasi 11 pembacaan tabel yang sama pada satu operasi terkunci, isi Sheet dibaca sekali. Cache dibersihkan saat ditulis dan antar operasi. Hasil ini mengukur jumlah panggilan pada simulasi, bukan waktu atau kuota Google. |
| E.2.8 | Pembacaan dan penulisan memakai lock transaksi yang sudah ada. Uji simulasi menguji lock sibuk, pembaruan cache setelah tulis, dan pengambilan data baru pada operasi berikutnya. Log dan ID memakai lock yang sama dengan transaksi. |
| E.2.9 | Manifest versi 1 dan 2 diuji. Uji memeriksa kehilangan atau kegagalan salinan log, pemulihan ke dua file baru, revokasi sesi dan reset lama, penutupan pesanan, dan pemindahan counter tanpa kunci keamanan. |
| E.2.10 | Aktivasi terjadi setelah validasi hasil salinan. Simulasi menunjukkan perubahan nilai di target menghentikan aktivasi, retry membuat target baru, dan pengulangan setelah sukses tidak membuat duplikasi. |
| E.2.11 | Regresi E.1.6 lulus untuk akun, otorisasi, API, katalog, stok, pesanan, pembayaran, laporan, tampilan, dan data lama. HTML, CSS, aset, dan JavaScript frontend sama dengan baseline, kecuali URL backend dikosongkan di file konfigurasi. |
| E.2.12 | Uji lokal mencakup penolakan pemanggil anonim, salah project staging, limit/isolasi lock, serta jumlah baca Sheet. Pengujian quota dan latency Google, akses lintas akun sungguhan, serta checkout paralel melalui dua browser masih memerlukan deployment staging. |
| E.2.13 | Source, suite pengujian, panduan instalasi, migrasi, backup, pemulihan dan rollback tersedia dalam satu paket. |

## Jalankan ulang uji lokal

Dari folder `healthyvibes`, jalankan perintah ini.

```bash
node --test tests/*.test.cjs
```

Untuk laporan yang lebih ringkas, jalankan hanya `node --test tests/database-e2.test.cjs`. Lihat `PANDUAN-E2.0.md` untuk verifikasi di project Google staging. Seluruh pekerjaan paket dilakukan pada salinan lokal. Database produksi serta deployment-nya tidak diakses atau diubah.
=======
# Laporan pengujian lokal E.2.0

14/12/2026. Linux, Node.js 24.24.0. Pemeriksaan sintaks seluruh JavaScript frontend, kompilasi gabungan berkas .gs melalui vm.Script, pembacaan manifest JSON, serta enam file tes Node. Total 200 tes, 200 lulus, 0 gagal, 0 dilewati. Daftar nama tes dan waktu lokal ada di HASIL-TEST-LOKAL.txt. Jalankan ulang dari root dengan perintah berikut.

```
node -e "require('./installer/install.cjs').test(process.cwd())"
```

## Cakupan dan batas bukti

| Bagian | Hasil lokal | Masih perlu dibuktikan langsung |
| --- | --- | --- |
| Database | Simulasi pembuatan 21+2 tab, header, Admin, pengaturan, relasi putus, ID teks, alokasi, counter hilang, batas, penolakan duplikat, lock dan rollback | Izin akun, tipe nilai nyata Sheets, kuota, konkurensi beberapa browser |
| Akses | Registrasi, login, izin per menu, hash, sesi, reset sekali pakai, kegagalan Fonnte, email dan WhatsApp tiruan | Periksa pesan masuk, tautan, kedaluwarsa dan pencabutan sesi pada akun uji |
| Toko | Produk pindah kategori, kode tetap, voucher, diskon, stok, preorder, keranjang, checkout dan pemulihan batch terputus | Uji di desktop, tablet, HP dan dua checkout bersamaan untuk stok terakhir |
| Transaksi | Harga server, kode HV, retry, pembayaran ganda, ongkir, hak unggah, data dashboard dan laporan | Uji Drive, invoice PDF, bukti transfer serta tanda terima dengan file uji |
| Pemulihan | Simulasi dua salinan, gagal salin, restore ke staging, arsip setelah pembandingan, rollback lokal saat tes gagal | Coba restore terisolasi dengan file nyata, periksa mapping, sesi ditolak, toko tertutup dan sumber tetap |
| Performa | Penghitung operasi tiruan memeriksa pemakaian ulang handle, satu baca untuk akses berulang, invalidasi cache dan batch | Belum ada angka latensi Google. Bandingkan waktu katalog, checkout dan backup pada jumlah data setara |
| Installer | Logika Node pada filesystem Linux, pengujian konfigurasi dan pelestarian Git | Double click BAT, PowerShell, Clasp, izin OAuth, GitHub Actions dan deployment tidak dijalankan |

Tes campuran terdiri dari pengujian perilaku, simulasi layanan, pemeriksaan struktur source dan regresi kompatibilitas lama. Hasil lokal tidak menjamin seluruh alur Google berfungsi. Setup, backup dan pemulihan dapat mencapai batas waktu Google untuk data besar. Pantau Execution log, hentikan rilis bila ada kegagalan. runRuleTests dijalankan melalui pengujian aturan lokal, eksekusi dalam editor masih perlu dilakukan. Tidak ada transaksi, pesan, database atau perubahan deployment nyata yang dibuat saat pengujian lokal.
>>>>>>> 9765b390fea350a2c3af98ea25da723c5a942039
