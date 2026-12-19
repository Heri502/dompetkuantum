# DompetKuantum — ORKA (ORK) Anti-Kuantum (Testnet)

Aplikasi dompet + coin **ORKA (ORK)** dengan tanda tangan anti-kuantum **Dilithium (ML-DSA-44, standar NIST FIPS 204)** dan transaksi kecil 133 byte lewat checkpoint.

- **Suplai maksimum: 100.000.000 ORK** — terkunci di kode ledger, mencetak melebihi itu otomatis ditolak.
- **Swap** ORK ↔ tUSDT percobaan lewat pool likuiditas AMM (x·y=k, biaya pool 0,3%), harga bergerak mengikuti pool, slippage tampil sebelum swap.
- **Staking** 7/30/90 hari (5%/12%/25% per tahun). Imbalan dibayar dari alokasi terbatas 50.000 ORK yang sudah dicetak di dalam suplai 100 juta — bukan cetakan baru. Buka sebelum jatuh tempo: pokok kembali, imbalan hangus.
- **Faucet** 100 ORK + 100 tUSDT, maksimal sekali per 24 jam per alamat.
- QR terima, buku alamat, ekspor/impor dompet dari seed, grafik harga pool, statistik jaringan, riwayat transaksi lengkap.
- **Blockchain Explorer live 3D** (`explorer.html`): rantai blok 3D hidup yang bisa diklik, statistik jaringan live, blok & transaksi terbaru, pencarian hash/nomor blok/alamat dq1…, membaca ledger yang sama dengan aplikasi dompet di browser yang sama.
- **100 bot testnet penguji jaringan** di explorer: 100 dompet bot beralamat dq1… sendiri-sendiri, aktif transfer antar bot, swap pool, staking/buka staking, jembatan percobaan, dan faucet terbatas, dengan tombol Jalankan/Jeda. Bot percobaan testnet, bukan pengguna asli, bukan untuk memalsukan volume ke publik; berjalan di browser saat halaman terbuka dan berhenti saat halaman ditutup.
- Saldo tidak bisa minus, transaksi palsu dan double-spend ditolak.

## Batas jujurnya

Ini **jaringan percobaan/testnet** yang berjalan di perangkat pengguna. Coin ORKA **belum punya harga pasar, tidak dijual, dan tidak ada uang asli**; swap, staking, dan tUSDT di sini hanya simulasi percobaan. Menjadikannya coin sungguhan butuh server validator 24 jam dan likuiditas/pembeli; menjual coin ke publik butuh izin resmi.

## File

- `index.html` — aplikasi dompet satu file (kriptografi @noble/post-quantum terbundel, tanpa CDN).
- `explorer.html` — blockchain explorer live 3D + 100 bot testnet, satu file tanpa CDN.
- `core.js` — inti ledger ORK (suplai, mint, transfer, pool swap, staking, faucet, checkpoint).
- `qr.js` — pembuat QR alamat (byte mode, level M) tanpa library luar.
- `ui.js` + `template.html` — tampilan aplikasi; rakit ulang dengan `node build.mjs`.
- `explorer.js` + `explorer-template.html` — explorer + bot; rakit ulang dengan `node build-explorer.mjs`.
- `test.mjs` — uji otomatis inti ledger (58 uji).
- `test-browser.mjs` — uji alur penuh aplikasi di browser headless.
- `test-explorer.mjs` — uji explorer + 100 bot di browser headless (27 uji).

Kriptografi: ML-DSA-44 via @noble/post-quantum, Ed25519 + SHA-256 via @noble.

Tampilan gaya Rabby Wallet: beranda Total Saldo + grid menu (Tukar, Jembatan, Kirim, Menerima, Perps, Peminjaman, Setoran Gas, Transaksi, Staking, Statistik), layar Swap dengan slider persen, toleransi slippage, dan saklar Perlindungan MEV. Semua menu berfungsi sebatas testnet percobaan ini.
