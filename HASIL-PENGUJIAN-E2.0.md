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
