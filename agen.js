// ORKA Agen AI — coin untuk agen AI (testnet percobaan, tanpa uang asli).
// Agen menerima tugas, pembayaran ORK masuk escrow kontrak, tugas selesai
// dana cair otomatis ke dompet agen, lalu checkpoint Dilithium mengesahkan.
// Agen contoh adalah SIMULASI berlabel jelas, bukan AI sungguhan.
(function (global) {
  'use strict';
  const C = global.DQCore;

  const AGEN_CONTOH = [
    { nama: 'Sinta Riset', keahlian: 'Riset pasar & ringkasan', deskripsi: 'Meringkas topik crypto jadi poin-poin singkat.', harga: 15, ikon: 'SR', warna: 'cyan' },
    { nama: 'Bimo Tulis', keahlian: 'Tulis konten & caption', deskripsi: 'Menulis caption dan naskah pendek siap posting.', harga: 10, ikon: 'BT', warna: 'pink' },
    { nama: 'Laras Data', keahlian: 'Analisis data on-chain', deskripsi: 'Membaca statistik jaringan dan membuat laporan.', harga: 20, ikon: 'LD', warna: 'ungu' },
    { nama: 'Raka Kode', keahlian: 'Bantu kode & audit ringan', deskripsi: 'Meninjau potongan kode dan memberi saran perbaikan.', harga: 25, ikon: 'RK', warna: 'cyan' }
  ];

  const LANGKAH = ['Menerima tugas', 'Mengerjakan tugas', 'Menyusun hasil', 'Selesai, dana escrow cair'];

  function buatAgen(ledger, { nama, keahlian, deskripsi, harga, contoh }) {
    nama = String(nama || '').trim();
    keahlian = String(keahlian || '').trim();
    harga = Math.floor(Number(harga));
    if (!nama) throw new Error('NAMA_AGEN_KOSONG');
    if (!keahlian) throw new Error('KEAHLIAN_KOSONG');
    if (!(harga > 0) || harga > 1000000) throw new Error('HARGA_TIDAK_VALID');
    const dompet = C.buatDompet();
    ledger.daftarDompet(dompet);
    return {
      id: 'agen-' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36),
      nama, keahlian, deskripsi: String(deskripsi || '').trim(), harga,
      contoh: !!contoh, ikon: nama.split(/\s+/).map(k => k[0]).join('').slice(0, 2).toUpperCase(),
      warna: contoh ? undefined : 'ungu',
      alamat: dompet.alamat, seed: C.hex(dompet.seed), edSk: C.hex(dompet.edSk),
      tugasSelesai: 0, pendapatan: 0, dibuat: Date.now()
    };
  }

  function siapkanContoh(ledger, tersimpan) {
    if (tersimpan && tersimpan.agen && tersimpan.agen.length) {
      tersimpan.agen.forEach(a => { try { ledger.daftarDompet(C.dompetDariSeed(a.seed, a.edSk)); } catch (e) {} });
      return tersimpan;
    }
    const agen = AGEN_CONTOH.map(a => Object.assign(buatAgen(ledger, Object.assign({}, a, { contoh: true })), { ikon: a.ikon, warna: a.warna }));
    return { agen, tugas: [] };
  }

  // Beri tugas: pembayaran pengguna -> dompet escrow kontrak (transfer asli 133 byte).
  function beriTugas(ledger, data, dompetPengguna, agenId, isiTugas) {
    const agen = data.agen.find(a => a.id === agenId);
    if (!agen) throw new Error('AGEN_TIDAK_ADA');
    isiTugas = String(isiTugas || '').trim();
    if (!isiTugas) throw new Error('TUGAS_KOSONG');
    if (ledger.saldo(dompetPengguna.alamat) < agen.harga) throw new Error('SALDO_TIDAK_CUKUP');
    const escrow = C.buatDompet();
    ledger.daftarDompet(escrow);
    ledger.terimaTransfer(ledger.buatTransfer(dompetPengguna, escrow.alamat, agen.harga));
    const tugas = {
      id: 'tugas-' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36),
      agenId, namaAgen: agen.nama, isi: isiTugas, harga: agen.harga,
      dari: dompetPengguna.alamat, escrow: escrow.alamat,
      escrowSeed: C.hex(escrow.seed), escrowEdSk: C.hex(escrow.edSk),
      status: 'escrow', langkah: 0, waktu: Date.now(), selesaiPada: null
    };
    data.tugas.unshift(tugas);
    return tugas;
  }

  // Selesaikan tugas: escrow -> dompet agen, lalu checkpoint Dilithium pengguna.
  function selesaikanTugas(ledger, data, dompetPengguna, tugasId) {
    const tugas = data.tugas.find(t => t.id === tugasId);
    if (!tugas) throw new Error('TUGAS_TIDAK_ADA');
    if (tugas.status !== 'escrow') throw new Error('TUGAS_SUDAH_SELESAI');
    const agen = data.agen.find(a => a.id === tugas.agenId);
    if (!agen) throw new Error('AGEN_TIDAK_ADA');
    const escrow = C.dompetDariSeed(tugas.escrowSeed, tugas.escrowEdSk);
    ledger.daftarDompet(escrow);
    ledger.daftarDompet(C.dompetDariSeed(agen.seed, agen.edSk));
    ledger.terimaTransfer(ledger.buatTransfer(escrow, agen.alamat, tugas.harga));
    let checkpoint = null;
    try { checkpoint = ledger.checkpoint(dompetPengguna); } catch (e) { /* belum ada yang menunggu */ }
    tugas.status = 'selesai'; tugas.langkah = LANGKAH.length - 1; tugas.selesaiPada = Date.now();
    agen.tugasSelesai += 1; agen.pendapatan += tugas.harga;
    return { tugas, agen, checkpoint };
  }

  // Agen bekerja NYATA di smart contract: escrow cair ke agen, agen menandatangani
  // Dilithium sendiri untuk deploy kontrak Token + NFT, mengirim hasilnya ke
  // pengguna, membayar gas dari pendapatannya, lalu satu checkpoint Dilithium
  // mengesahkan semua transaksi tugas ini. Gagal di tengah: sisa escrow yang
  // belum terbakar gas dikembalikan ke pengguna.
  function kerjakanKontrak(ledger, data, dompetPengguna, tugasId, pekerjaan) {
    const K = global.DQKontrak;
    if (!K) throw new Error('KONTRAK_BELUM_DIMUAT');
    const tugas = data.tugas.find(t => t.id === tugasId);
    if (!tugas) throw new Error('TUGAS_TIDAK_ADA');
    if (tugas.status !== 'escrow') throw new Error('TUGAS_SUDAH_SELESAI');
    const agen = data.agen.find(a => a.id === tugas.agenId);
    if (!agen) throw new Error('AGEN_TIDAK_ADA');
    pekerjaan = pekerjaan || {};
    const namaToken = String(pekerjaan.namaToken || 'ORKA Agent Token').trim();
    const simbolToken = String(pekerjaan.simbolToken || 'OAGT').trim().toUpperCase();
    const suplaiToken = Math.floor(Number(pekerjaan.suplaiToken || 1000000));
    const namaKoleksi = String(pekerjaan.namaKoleksi || 'Orca Agen ORKA').trim();
    const namaNft = String(pekerjaan.namaNft || 'Orca Agen #1').trim();
    const dompetAgen = C.dompetDariSeed(agen.seed, agen.edSk);
    const escrow = C.dompetDariSeed(tugas.escrowSeed, tugas.escrowEdSk);
    ledger.daftarDompet(dompetAgen);
    ledger.daftarDompet(escrow);
    const hashTx = [];
    const catat = blok => { if (blok && blok.hashTx) hashTx.push({ jenis: blok.jenis, tinggi: blok.tinggi, hashTx: blok.hashTx }); };
    // 1) Escrow cair ke agen supaya agen punya ORK membayar gas kontrak.
    catat(ledger.terimaTransfer(ledger.buatTransfer(escrow, agen.alamat, tugas.harga)));
    let gasTotalOrk = 0;
    try {
      // 2) Agen deploy kontrak Token (tanda tangan Dilithium agen), suplai ke pengguna.
      const depToken = K.deployKontrak(ledger, agen.alamat, 'token',
        { nama: namaToken, simbol: simbolToken, suplai: suplaiToken, suplaiMaks: suplaiToken },
        { dompet: dompetAgen });
      gasTotalOrk += depToken.biayaGasOrk; catat(depToken.blok);
      const alamatToken = depToken.kontrak.alamat;
      const kirimToken = K.panggilKontrak(ledger, agen.alamat, alamatToken, 'transfer',
        { ke: dompetPengguna.alamat, jumlah: suplaiToken }, { dompet: dompetAgen });
      if (!kirimToken.sukses) throw new Error('TRANSFER_TOKEN_GAGAL: ' + kirimToken.pesan);
      gasTotalOrk += kirimToken.biayaGasOrk; catat(kirimToken.blok);
      // 3) Agen deploy koleksi NFT, mint 1 NFT, kirim ke pengguna.
      const depNft = K.deployKontrak(ledger, agen.alamat, 'nft',
        { nama: namaKoleksi, simbol: 'ORCA' }, { dompet: dompetAgen });
      gasTotalOrk += depNft.biayaGasOrk; catat(depNft.blok);
      const alamatNft = depNft.kontrak.alamat;
      const mint = K.panggilKontrak(ledger, agen.alamat, alamatNft, 'mint',
        { namaNft }, { dompet: dompetAgen });
      if (!mint.sukses) throw new Error('MINT_NFT_GAGAL: ' + mint.pesan);
      gasTotalOrk += mint.biayaGasOrk; catat(mint.blok);
      const kirimNft = K.panggilKontrak(ledger, agen.alamat, alamatNft, 'transfer',
        { id: mint.kembali.id, ke: dompetPengguna.alamat }, { dompet: dompetAgen });
      if (!kirimNft.sukses) throw new Error('TRANSFER_NFT_GAGAL: ' + kirimNft.pesan);
      gasTotalOrk += kirimNft.biayaGasOrk; catat(kirimNft.blok);
      // Bukti baca gratis dari kontraknya sendiri.
      const saldoTokenPengguna = K.panggilKontrak(ledger, dompetPengguna.alamat, alamatToken, 'saldoSaya', {}).kembali.saldo;
      const pemilikNft = K.panggilKontrak(ledger, dompetPengguna.alamat, alamatNft, 'pemilikDari', { id: mint.kembali.id }).kembali.pemilik;
      tugas.kontrak = {
        token: { alamat: alamatToken, nama: namaToken, simbol: simbolToken, suplai: suplaiToken, saldoPengguna: saldoTokenPengguna },
        nft: { alamat: alamatNft, koleksi: namaKoleksi, id: mint.kembali.id, nama: namaNft, pemilik: pemilikNft },
        gasTotalOrk, hashTx
      };
      tugas.hasil = 'Agen ' + agen.nama + ' deploy kontrak Token ' + namaToken + ' (' + simbolToken + ') ' +
        alamatToken + ', mengirim ' + suplaiToken + ' ' + simbolToken + ' ke dompetmu, lalu deploy koleksi NFT ' +
        namaKoleksi + ' ' + alamatNft + ' dan mengirim NFT "' + namaNft +
        '" ke dompetmu. Gas kontrak ' + gasTotalOrk + ' ORK dibayar agen dari pendapatannya.';
      tugas.sumberAI = agen.contoh ? 'SIMULASI agen contoh, kontrak testnet nyata' : 'Agen saya, kontrak testnet nyata';
    } catch (e) {
      // Gagal: kembalikan sisa pembayaran yang masih ada di agen ke pengguna.
      const kembali = Math.min(tugas.harga, ledger.saldo(agen.alamat));
      if (kembali > 0) catat(ledger.terimaTransfer(ledger.buatTransfer(dompetAgen, dompetPengguna.alamat, kembali)));
      let checkpointGagal = null;
      try { checkpointGagal = ledger.checkpoint(dompetPengguna); } catch (e2) { /* kosong */ }
      tugas.status = 'gagal'; tugas.selesaiPada = Date.now();
      tugas.alasanGagal = 'Kerja kontrak gagal: ' + e.message + '. ' + kembali + ' ORK dikembalikan.';
      tugas.kontrak = { gasTotalOrk, hashTx };
      return { tugas, agen, checkpoint: checkpointGagal, gagal: true };
    }
    // 4) Satu checkpoint Dilithium mengesahkan escrow + deploy + mint + transfer.
    let checkpoint = null;
    try { checkpoint = ledger.checkpoint(dompetPengguna); } catch (e) { /* belum ada yang menunggu */ }
    tugas.status = 'selesai'; tugas.langkah = LANGKAH.length - 1; tugas.selesaiPada = Date.now();
    agen.tugasSelesai += 1; agen.pendapatan += tugas.harga;
    return { tugas, agen, checkpoint, kontrak: tugas.kontrak };
  }

  // Batalkan tugas: escrow kembali ke pengguna (mis. AI luar gagal menjawab).
  function batalkanTugas(ledger, data, dompetPengguna, tugasId, alasan) {
    const tugas = data.tugas.find(t => t.id === tugasId);
    if (!tugas) throw new Error('TUGAS_TIDAK_ADA');
    if (tugas.status !== 'escrow') throw new Error('TUGAS_SUDAH_SELESAI');
    const escrow = C.dompetDariSeed(tugas.escrowSeed, tugas.escrowEdSk);
    ledger.daftarDompet(escrow);
    ledger.terimaTransfer(ledger.buatTransfer(escrow, dompetPengguna.alamat, tugas.harga));
    let checkpoint = null;
    try { checkpoint = ledger.checkpoint(dompetPengguna); } catch (e) { /* belum ada yang menunggu */ }
    tugas.status = 'gagal'; tugas.selesaiPada = Date.now();
    tugas.alasanGagal = String(alasan || '').slice(0, 300);
    return { tugas, checkpoint };
  }

  function statistikAgen(data) {
    const selesai = data.tugas.filter(t => t.status === 'selesai');
    return {
      totalAgen: data.agen.length,
      agenContoh: data.agen.filter(a => a.contoh).length,
      totalTugas: data.tugas.length,
      tugasSelesai: selesai.length,
      dalamEscrow: data.tugas.filter(t => t.status === 'escrow').reduce((s, t) => s + t.harga, 0),
      totalDibayar: selesai.reduce((s, t) => s + t.harga, 0)
    };
  }

  global.DQAgen = { AGEN_CONTOH, LANGKAH, buatAgen, siapkanContoh, beriTugas, selesaikanTugas, kerjakanKontrak, batalkanTugas, statistikAgen };
})(typeof window !== 'undefined' ? window : globalThis);
