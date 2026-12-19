# DompetKuantum — Coin ORK Anti-Kuantum (Testnet)

Aplikasi dompet + coin **ORK** dengan tanda tangan anti-kuantum **Dilithium (ML-DSA-44, standar NIST FIPS 204)** dan transaksi kecil 133 byte lewat checkpoint.

- **Suplai maksimum: 100.000.000 ORK** — terkunci di kode ledger, mencetak melebihi itu otomatis ditolak.
- Coin beredar hanya lewat faucet percobaan gratis.
- Buat dompet, kirim/terima antar dompet, riwayat blok, checkpoint Dilithium, verifikasi tanda tangan.
- Saldo tidak bisa minus, transaksi palsu dan double-spend ditolak.

## Batas jujurnya

Ini **jaringan percobaan/testnet** yang berjalan di perangkat pengguna. Coin ORK **belum punya harga pasar, tidak dijual, dan tidak ada uang asli**. Menjadikannya coin sungguhan butuh server validator 24 jam dan likuiditas/pembeli; menjual coin ke publik butuh izin resmi.

## File

- `index.html` — aplikasi satu file (kriptografi @noble/post-quantum terbundel, tanpa CDN).
- `core.js` — inti ledger ORK (suplai, mint, transfer, checkpoint).
- `ui.js` — tampilan aplikasi.
- `test.mjs` — uji otomatis inti ledger (20 uji).
- `test-browser.mjs` — uji alur penuh di browser headless (11 uji).

Kriptografi: ML-DSA-44 via @noble/post-quantum, Ed25519 + SHA-256 via @noble.
