# DompetKuantum — ORKA (ORK) Anti-Kuantum (Testnet)

Aplikasi dompet + coin **ORKA (ORK)** dengan tanda tangan anti-kuantum **Dilithium (ML-DSA-44, standar NIST FIPS 204)** dan transaksi kecil 133 byte lewat checkpoint.

- **Suplai maksimum: 100.000.000 ORK** — terkunci di kode ledger, mencetak melebihi itu otomatis ditolak.
- **Swap** ORK ↔ tUSDT percobaan lewat pool likuiditas AMM (x·y=k, biaya pool 0,3%), harga bergerak mengikuti pool, slippage tampil sebelum swap.
- **Staking** 7/30/90 hari (5%/12%/25% per tahun). Imbalan dibayar dari alokasi terbatas 50.000 ORK yang sudah dicetak di dalam suplai 100 juta — bukan cetakan baru. Buka sebelum jatuh tempo: pokok kembali, imbalan hangus.
- **Faucet** 100 ORK + 100 tUSDT, maksimal sekali per 24 jam per alamat.
- **Frasa pemulihan 12 kata BIP39** (`frasa.js`): dompet baru wajib tulis 12 kata di kertas + konfirmasi ulang 3 kata + PIN lokal. Frasa menurunkan kunci Dilithium secara deterministik (BIP39 PBKDF2-HMAC-SHA512 + HKDF domain ORKA), pulihkan 12 kata = alamat sama persis, checksum kata salah ditolak. Frasa+kunci tersimpan hanya terenkripsi AES-GCM di perangkat (PBKDF2 dari PIN), tidak pernah ke server/blockchain/log; reload = dompet terkunci PIN, lupa PIN pulih dari 12 kata. Menu **Keamanan**: lihat frasa hanya sesudah PIN benar (sembunyi otomatis 60 detik), salin dengan peringatan, impor/pulihkan 12 kata. Dompet lama dari seed tetap bisa dipakai dan bisa diamankan PIN (seed polos dihapus; dompet lama tidak punya frasa). Uji: `node test-frasa.mjs`, alur browser `node shot-frasa.mjs`.
- QR terima, buku alamat, ekspor/impor dompet lama dari seed, grafik harga pool, statistik jaringan, riwayat transaksi lengkap.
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

## Smart Contract (19 Des 2026)
- Mesin kontrak `kontrak.js`: template Token (mirip ERC-20), NFT, Escrow, Voting, dan Kontrak Kustom DSL JSON terstruktur tervalidasi (tanpa eval bebas, tanpa operasi mint ORK).
- Keamanan: deploy/panggil tulis wajib tanda tangan Dilithium ML-DSA-44 + nonce anti-replay (batch 1 tanda tangan per pemanggil), kunci anti-reentrancy, gas + batas langkah, revert atomik, aritmetika BigInt anti overflow/underflow, variabel pemilik kustom terkunci, cek izin pemilik, input divalidasi. Server: tanda tangan + nonce + rate limit (deploy 10/menit, panggil 60/menit per alamat+IP).
- Skala: lane paralel ala Solana (konflik state antre, tak bertabrakan satu gelombang), batch ditutup 1 checkpoint Dilithium. Throughput terukur lokal di `test-kontrak.mjs` (2.000 panggilan tulis, 100 lane).
- Server: `GET /contracts`, `GET /contracts/calls`, `POST /contracts/deploy`, `POST /contracts/call` di Worker orka-testnet yang sama; bot 1.105 tx/menit tetap jalan.
- Agen AI `agen.js`: ORKA coin untuk agen AI — 4 agen contoh berlabel SIMULASI, buat agen sendiri, beri tugas, pembayaran ORK testnet masuk escrow, tugas selesai dana cair ke dompet agen, checkpoint Dilithium mengesahkan. Menu Agen AI di wallet, bagian Agen AI di web + explorer (statistik perangkat ini). Uji: `node test-agen.mjs`. Tombol **Tugas Kontrak** di tiap agen: agen deploy kontrak Token ORKA Agent Token (OAGT) suplai 1.000.000 + koleksi NFT Orca Agen ORKA sungguhan di testnet (tanda tangan Dilithium agen, gas dibayar agen dari pendapatan escrow), hasil token + NFT dikirim ke dompet pengguna, satu checkpoint Dilithium mengesahkan 7 transaksi tugas. Bukti: `node bukti-agen-kontrak.mjs` (menyimpan `bukti-agen-kontrak.json`), uji `node test-agen-kontrak.mjs`.
- API key AI luar `apikey.js`: pengguna memasang key sendiri (OpenAI/Gemini/Anthropic/OpenAI-compatible), disimpan hanya terenkripsi AES-GCM di perangkat (PBKDF2 dari PIN lokal), tidak ke server ORKA/blockchain/log, hanya 4 karakter terakhir ditampilkan, bisa dihapus permanen. Panggilan langsung browser ke penyedia resmi (https, key di header). Tanpa key agen simulasi; AI gagal = escrow kembali penuh. Uji: `node test-apikey.mjs`.
- Uji: `node test-kontrak.mjs`, `node test-keamanan.mjs` (serangan lokal), `node test-keamanan-server.mjs` (serangan endpoint live).
- Jujur: desain menutup pola serangan umum Ethereum/Solana (reentrancy, overflow, replay, mint liar, loop gas), tapi BELUM audit eksternal — tidak diklaim mustahil diretas. Testnet, bukan mainnet.
- API Key Pengembang (`server/src/apidev-server.js`, menu Agen AI di wallet): pemilik wallet membuat key `orka_live_...` untuk penyedia agen AI luar dengan tanda tangan Dilithium + nonce anti-replay; key ditampilkan sekali, server hanya menyimpan hash SHA-256 + awalan. Scope: `statistik`, `kontrak`, `tugas`, `escrow`; rate limit 60 panggilan/menit per key + kuota harian, cabut langsung mati, log pemakaian terakhir. Endpoint agen luar: `GET /api/v1/stats`, `GET /api/v1/contracts`, `POST /api/v1/contracts/call`, `POST /api/v1/agent/tasks` (tugas dibayar ORK testnet dari saldo server pemilik key, terkunci escrow kontrak sungguhan), `GET /api/v1/agent/tasks/:id`, `POST /api/v1/agent/tasks/:id/selesai`. Manajemen: `POST /api/keys`, `/api/keys/list`, `/api/keys/revoke`. Contoh: `curl -H "Authorization: Bearer orka_live_..." https://orka-testnet.temandekat62.workers.dev/api/v1/stats`. Uji live + serangan: `node test-apidev.mjs`, UI: `node shot-apidev.mjs`.
- Faucet publik (`faucet.html` + `server/src/faucet-server.js`): https://heri502.github.io/dompetkuantum/faucet.html — tempel alamat dq1, klaim 100 ORK testnet ke saldo server alamat itu, sekali per 24 jam per alamat, maks 5 klaim per 24 jam per IP (hash saja), rate limit 10 percobaan/menit, cap total cetak server 1.000.000. Endpoint `POST /faucet/claim`, cek `GET /faucet/status?alamat=`. Testnet, bukan uang asli. Uji: `node test-faucet.mjs`.
