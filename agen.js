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

  global.DQAgen = { AGEN_CONTOH, LANGKAH, buatAgen, siapkanContoh, beriTugas, selesaikanTugas, statistikAgen };
})(typeof window !== 'undefined' ? window : globalThis);
