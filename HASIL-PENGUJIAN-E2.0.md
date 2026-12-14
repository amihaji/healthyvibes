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
