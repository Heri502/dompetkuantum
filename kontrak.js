// ORKA Smart Contract — mesin kontrak testnet yang dapat diprogram & diskalakan.
// Template siap pakai (Token mirip ERC-20, NFT, Escrow, Voting) + Kontrak Kustom
// terstruktur (DSL JSON divalidasi, TANPA eval bebas). Gas metering + batas langkah
// anti infinite loop, revert mengembalikan state, kontrak TIDAK bisa mencetak ORK
// (tidak ada operasi mint ORK; suplai terkunci 100.000.000 tetap dijaga ledger).
// Eksekusi batch memakai jalur/lane paralel ala Solana: panggilan yang state-nya
// tidak bertabrakan masuk gelombang yang sama, yang bertabrakan antre gelombang berikut.
// Jujur: ini testnet. Di browser/Node eksekusi fisiknya satu thread; model lane-nya
// yang paralel (siap dipetakan ke validator multi-core di mainnet nanti).
(function (global) {
  'use strict';
  const GAS = {
    deploy: 53000, panggilDasar: 21000, langkah: 120, bacaState: 100, tulisState: 800,
    event: 375, kirimOrk: 9000, simpanBaru: 5000, perByte: 16
  };
  const GAS_LIMIT_BAWAAN = 300000;
  const GAS_LIMIT_MAKS = 3000000;
  const LANGKAH_MAKS = 100000;
  // Biaya gas dalam ORK testnet: 1 ORK per 21.000 gas (dibakar, mengurangi beredar).
  const biayaGasOrk = gas => Math.max(1, Math.ceil(gas / 21000));

  const klon = o => JSON.parse(JSON.stringify(o));
  const teksAman = (s, maks) => typeof s === 'string' && s.trim().length > 0 && s.length <= (maks || 80) && !/[\u0000-\u001f\u007f]/.test(s);
  const BATAS_AMAN = 9007199254740991n; // Number.MAX_SAFE_INTEGER
  function cekRentang(v, pesan) {
    if (typeof v !== 'number' || !isFinite(v)) throw revert(pesan || 'nilai bukan angka aman');
    const b = BigInt(Math.trunc(v));
    if (b > BATAS_AMAN || b < -BATAS_AMAN) throw revert('overflow: nilai melewati batas aman');
    return Math.trunc(v);
  }
  function tambahAman(a, b) { const r = BigInt(Math.trunc(a)) + BigInt(Math.trunc(b)); if (r > BATAS_AMAN || r < -BATAS_AMAN) throw revert('overflow penjumlahan'); return Number(r); }
  function kurangAman(a, b) { const r = BigInt(Math.trunc(a)) - BigInt(Math.trunc(b)); if (r > BATAS_AMAN || r < -BATAS_AMAN) throw revert('underflow pengurangan'); return Number(r); }
  function kaliAman(a, b) { const r = BigInt(Math.trunc(a)) * BigInt(Math.trunc(b)); if (r > BATAS_AMAN || r < -BATAS_AMAN) throw revert('overflow perkalian'); return Number(r); }
  const bilangan = (n, min, maks) => Number.isInteger(n) && n >= min && n <= maks;
  const alamatOk = a => /^dq1[0-9a-f]{40}$/.test(a || '');
  function revert(pesan) { const e = new Error('REVERT: ' + pesan); e.revert = true; return e; }

  // ---------- Definisi template & method (untuk UI + validasi) ----------
  const TEMPLATE = {
    token: {
      nama: 'Token', ikon: 'T', warna: 'cyan',
      deskripsi: 'Coin sendiri mirip ERC-20 Ethereum: nama, simbol, suplai, transfer antar alamat.',
      params: [
        { kunci: 'nama', label: 'Nama token', jenis: 'teks', contoh: 'Koin Kopi Bogor' },
        { kunci: 'simbol', label: 'Simbol (maks 8 huruf)', jenis: 'teks', contoh: 'KOPI' },
        { kunci: 'suplai', label: 'Suplai awal (masuk dompetmu)', jenis: 'angka', contoh: 1000000 },
        { kunci: 'suplaiMaks', label: 'Suplai maksimum terkunci', jenis: 'angka', contoh: 1000000 }
      ],
      methods: [
        { nama: 'transfer', label: 'Transfer token', args: [{ kunci: 'ke', label: 'Alamat tujuan dq1…', jenis: 'teks' }, { kunci: 'jumlah', label: 'Jumlah', jenis: 'angka' }] },
        { nama: 'mint', label: 'Mint token (pemilik, dibatasi suplai maks)', args: [{ kunci: 'ke', label: 'Alamat tujuan dq1…', jenis: 'teks' }, { kunci: 'jumlah', label: 'Jumlah', jenis: 'angka' }] },
        { nama: 'bakar', label: 'Bakar token saya', args: [{ kunci: 'jumlah', label: 'Jumlah', jenis: 'angka' }] },
        { nama: 'saldoSaya', label: 'Lihat saldo token saya (gratis)', args: [], baca: true },
        { nama: 'info', label: 'Info token (gratis)', args: [], baca: true }
      ]
    },
    nft: {
      nama: 'NFT', ikon: 'N', warna: 'pink',
      deskripsi: 'Koleksi digital unik: tiap NFT punya nomor, nama, dan pemilik yang tercatat.',
      params: [
        { kunci: 'nama', label: 'Nama koleksi', jenis: 'teks', contoh: 'Orca Langka' },
        { kunci: 'simbol', label: 'Simbol (maks 8 huruf)', jenis: 'teks', contoh: 'ORCA' }
      ],
      methods: [
        { nama: 'mint', label: 'Mint NFT baru', args: [{ kunci: 'namaNft', label: 'Nama NFT', jenis: 'teks' }, { kunci: 'tautan', label: 'Tautan gambar (opsional)', jenis: 'teks' }] },
        { nama: 'transfer', label: 'Transfer NFT', args: [{ kunci: 'id', label: 'Nomor NFT', jenis: 'angka' }, { kunci: 'ke', label: 'Alamat tujuan dq1…', jenis: 'teks' }] },
        { nama: 'pemilikDari', label: 'Cek pemilik NFT (gratis)', args: [{ kunci: 'id', label: 'Nomor NFT', jenis: 'angka' }], baca: true },
        { nama: 'info', label: 'Info koleksi (gratis)', args: [], baca: true }
      ]
    },
    escrow: {
      nama: 'Escrow / Penitipan', ikon: 'E', warna: 'ungu',
      deskripsi: 'Uang dititip di kontrak, baru cair ke penjual sesudah pembeli konfirmasi terima barang.',
      params: [
        { kunci: 'nama', label: 'Nama kesepakatan', jenis: 'teks', contoh: 'Beli HP dari Cake' },
        { kunci: 'penjual', label: 'Alamat penjual dq1…', jenis: 'teks', contoh: 'dq1…' },
        { kunci: 'jumlah', label: 'Jumlah titipan (ORK)', jenis: 'angka', contoh: 100 }
      ],
      methods: [
        { nama: 'setor', label: 'Setor titipan (pembeli, kirim ORK sebesar jumlah)', args: [], nilai: 'jumlah' },
        { nama: 'lepas', label: 'Konfirmasi terima, cairkan ke penjual (pembeli)', args: [] },
        { nama: 'batal', label: 'Batalkan & kembalikan titipan', args: [] },
        { nama: 'info', label: 'Status escrow (gratis)', args: [], baca: true }
      ]
    },
    voting: {
      nama: 'Voting', ikon: 'V', warna: '',
      deskripsi: 'Pemungutan suara tercatat di rantai: satu alamat satu suara, hasil terbuka.',
      params: [
        { kunci: 'judul', label: 'Judul voting', jenis: 'teks', contoh: 'Warna banner ORKA?' },
        { kunci: 'pilihan', label: 'Pilihan (pisah koma)', jenis: 'daftar', contoh: 'Biru laut, Mint, Pink' }
      ],
      methods: [
        { nama: 'pilih', label: 'Pilih (nomor pilihan mulai 1)', args: [{ kunci: 'nomor', label: 'Nomor pilihan', jenis: 'angka' }] },
        { nama: 'tutup', label: 'Tutup voting (pemilik)', args: [] },
        { nama: 'hasil', label: 'Lihat hasil (gratis)', args: [], baca: true }
      ]
    },
    kustom: {
      nama: 'Kontrak Kustom', ikon: '{ }', warna: 'cyan',
      deskripsi: 'Tulis logikamu sendiri dengan aturan terstruktur yang divalidasi aman. Tanpa eval bebas, gas membatasi loop.',
      params: [
        { kunci: 'nama', label: 'Nama kontrak', jenis: 'teks', contoh: 'Celengan Target' },
        { kunci: 'definisi', label: 'Definisi kontrak (JSON terstruktur)', jenis: 'json', contoh: '' }
      ],
      methods: [] // method berasal dari definisi pengguna
    }
  };

  const CONTOH_KUSTOM = {
    variabel: { total: 0, target: 500, pemilik: '' },
    methods: {
      nabung: {
        label: 'Nabung (kirim ORK bersama panggilan)',
        langkah: [
          { op: 'syarat', jika: { op: '>', kiri: { param: 'nilaiOrk' }, kanan: { const: 0 } }, pesan: 'Kirim ORK lebih dari 0' },
          { op: 'tambah', var: 'total', nilai: { param: 'nilaiOrk' } },
          { op: 'emit', nama: 'Nabung', nilai: { var: 'total' } }
        ]
      },
      tarik: {
        label: 'Tarik semua (pemilik saja)',
        langkah: [
          { op: 'syarat', jika: { op: '==', kiri: { param: 'pemanggil' }, kanan: { var: 'pemilik' } }, pesan: 'Hanya pemilik' },
          { op: 'kirimKePemanggil', nilai: { var: 'total' } },
          { op: 'atur', var: 'total', nilai: { const: 0 } },
          { op: 'emit', nama: 'Tarik', nilai: { const: 0 } }
        ]
      },
      cek: { label: 'Cek total tabungan (gratis)', baca: true, langkah: [{ op: 'kembali', nilai: { var: 'total' } }] }
    }
  };

  // ---------- Validasi kontrak kustom (whitelist, tanpa eval) ----------
  const OP_LANGKAH = ['atur', 'tambah', 'kurang', 'kali', 'syarat', 'emit', 'kirimKePemanggil', 'kirimKe', 'ulang', 'jika', 'kembali'];
  const OP_EKSPRESI = ['+', '-', '*', '/', '%', '>', '<', '>=', '<=', '==', '!=', '&&', '||', '!'];
  const namaVarOk = s => typeof s === 'string' && /^[a-zA-Z_][a-zA-Z0-9_]{0,31}$/.test(s);
  function validasiEkspresi(e, dalam) {
    if (dalam > 12) throw new Error('KUSTOM_TIDAK_VALID: ekspresi terlalu dalam');
    if (!e || typeof e !== 'object' || Array.isArray(e)) throw new Error('KUSTOM_TIDAK_VALID: ekspresi harus objek');
    const kunci = Object.keys(e);
    if (kunci.includes('const')) {
      if (!(typeof e.const === 'number' && isFinite(e.const)) && typeof e.const !== 'string' && typeof e.const !== 'boolean')
        throw new Error('KUSTOM_TIDAK_VALID: const harus angka/teks/boolean');
      if (typeof e.const === 'string' && e.const.length > 200) throw new Error('KUSTOM_TIDAK_VALID: const teks terlalu panjang');
      return 1;
    }
    if (kunci.includes('var')) { if (!namaVarOk(e.var)) throw new Error('KUSTOM_TIDAK_VALID: nama variabel'); return 1; }
    if (kunci.includes('param')) {
      if (!['pemanggil', 'nilaiOrk', 'arg0', 'arg1', 'arg2'].includes(e.param)) throw new Error('KUSTOM_TIDAK_VALID: param tidak dikenal');
      return 1;
    }
    if (kunci.includes('op')) {
      if (!OP_EKSPRESI.includes(e.op)) throw new Error('KUSTOM_TIDAK_VALID: operator tidak diizinkan');
      let n = 1 + validasiEkspresi(e.kiri, dalam + 1);
      if (e.op !== '!') n += validasiEkspresi(e.kanan, dalam + 1);
      return n;
    }
    throw new Error('KUSTOM_TIDAK_VALID: ekspresi tidak dikenal');
  }
  function validasiLangkah(daftar, dalam, hitung) {
    if (!Array.isArray(daftar) || daftar.length > 100) throw new Error('KUSTOM_TIDAK_VALID: langkah harus daftar maks 100');
    if (dalam > 6) throw new Error('KUSTOM_TIDAK_VALID: sarang langkah terlalu dalam');
    for (const l of daftar) {
      hitung.n++;
      if (hitung.n > 300) throw new Error('KUSTOM_TIDAK_VALID: total langkah maks 300');
      if (!l || typeof l !== 'object' || !OP_LANGKAH.includes(l.op)) throw new Error('KUSTOM_TIDAK_VALID: operasi tidak diizinkan: ' + (l && l.op));
      if (['atur', 'tambah', 'kurang', 'kali'].includes(l.op)) {
        if (!namaVarOk(l.var)) throw new Error('KUSTOM_TIDAK_VALID: nama variabel');
        validasiEkspresi(l.nilai, 0);
      } else if (l.op === 'syarat') {
        validasiEkspresi(l.jika, 0);
        if (l.pesan !== undefined && !teksAman(l.pesan, 120)) throw new Error('KUSTOM_TIDAK_VALID: pesan syarat');
      } else if (l.op === 'emit') {
        if (!teksAman(l.nama, 40)) throw new Error('KUSTOM_TIDAK_VALID: nama event');
        if (l.nilai !== undefined) validasiEkspresi(l.nilai, 0);
      } else if (l.op === 'kirimKePemanggil' || l.op === 'kembali') {
        validasiEkspresi(l.nilai, 0);
      } else if (l.op === 'kirimKe') {
        validasiEkspresi(l.alamat, 0); validasiEkspresi(l.nilai, 0);
      } else if (l.op === 'ulang') {
        validasiEkspresi(l.kali, 0); validasiLangkah(l.isi, dalam + 1, hitung);
      } else if (l.op === 'jika') {
        validasiEkspresi(l.jika, 0); validasiLangkah(l.maka || [], dalam + 1, hitung);
        if (l.selain) validasiLangkah(l.selain, dalam + 1, hitung);
      }
    }
  }
  function validasiKustom(def) {
    if (!def || typeof def !== 'object' || Array.isArray(def)) throw new Error('KUSTOM_TIDAK_VALID: definisi harus objek JSON');
    const teks = JSON.stringify(def);
    if (teks.length > 16384) throw new Error('KUSTOM_TIDAK_VALID: definisi maks 16 KB');
    if (!def.variabel || typeof def.variabel !== 'object' || Array.isArray(def.variabel)) throw new Error('KUSTOM_TIDAK_VALID: variabel wajib objek');
    const vars = Object.keys(def.variabel);
    if (vars.length > 50) throw new Error('KUSTOM_TIDAK_VALID: variabel maks 50');
    for (const v of vars) {
      if (!namaVarOk(v)) throw new Error('KUSTOM_TIDAK_VALID: nama variabel ' + v);
      const val = def.variabel[v];
      if (!(typeof val === 'number' && isFinite(val)) && typeof val !== 'string' && typeof val !== 'boolean')
        throw new Error('KUSTOM_TIDAK_VALID: nilai awal variabel harus angka/teks/boolean');
      if (typeof val === 'string' && val.length > 200) throw new Error('KUSTOM_TIDAK_VALID: teks variabel terlalu panjang');
    }
    if (!def.methods || typeof def.methods !== 'object' || Array.isArray(def.methods)) throw new Error('KUSTOM_TIDAK_VALID: methods wajib objek');
    const methods = Object.keys(def.methods);
    if (!methods.length || methods.length > 20) throw new Error('KUSTOM_TIDAK_VALID: methods 1-20');
    for (const m of methods) {
      if (!namaVarOk(m)) throw new Error('KUSTOM_TIDAK_VALID: nama method ' + m);
      const md = def.methods[m];
      if (!md || typeof md !== 'object') throw new Error('KUSTOM_TIDAK_VALID: method ' + m);
      if (md.label !== undefined && !teksAman(md.label, 80)) throw new Error('KUSTOM_TIDAK_VALID: label method');
      validasiLangkah(md.langkah, 0, { n: 0 });
    }
    return true;
  }

  // ---------- Buat state awal per template ----------
  function buatState(template, params, pemilik) {
    params = params || {};
    if (!alamatOk(pemilik)) throw new Error('ALAMAT_TIDAK_VALID');
    if (template === 'token') {
      if (!teksAman(params.nama, 60)) throw new Error('PARAM_TIDAK_VALID: nama token');
      if (!teksAman(params.simbol, 8) || !/^[A-Za-z0-9]+$/.test(params.simbol.trim())) throw new Error('PARAM_TIDAK_VALID: simbol maks 8 huruf/angka');
      if (!bilangan(params.suplai, 1, 1e15)) throw new Error('PARAM_TIDAK_VALID: suplai awal');
      const maks = params.suplaiMaks === undefined ? params.suplai : params.suplaiMaks;
      if (!bilangan(maks, params.suplai, 1e15)) throw new Error('PARAM_TIDAK_VALID: suplai maksimum harus >= suplai awal');
      return { nama: params.nama.trim(), simbol: params.simbol.trim().toUpperCase(), suplai: params.suplai, suplaiMaks: maks, saldo: { [pemilik]: params.suplai } };
    }
    if (template === 'nft') {
      if (!teksAman(params.nama, 60)) throw new Error('PARAM_TIDAK_VALID: nama koleksi');
      if (!teksAman(params.simbol, 8)) throw new Error('PARAM_TIDAK_VALID: simbol');
      return { nama: params.nama.trim(), simbol: params.simbol.trim().toUpperCase(), berikut: 1, item: {} };
    }
    if (template === 'escrow') {
      if (!teksAman(params.nama, 80)) throw new Error('PARAM_TIDAK_VALID: nama kesepakatan');
      if (!alamatOk(params.penjual)) throw new Error('PARAM_TIDAK_VALID: alamat penjual dq1…');
      if (params.penjual === pemilik) throw new Error('PARAM_TIDAK_VALID: penjual tidak boleh sama dengan pembeli');
      if (!bilangan(params.jumlah, 1, 100000000)) throw new Error('PARAM_TIDAK_VALID: jumlah titipan');
      return { nama: params.nama.trim(), pembeli: pemilik, penjual: params.penjual, jumlah: params.jumlah, status: 'menunggu-setoran' };
    }
    if (template === 'voting') {
      if (!teksAman(params.judul, 120)) throw new Error('PARAM_TIDAK_VALID: judul voting');
      let pilihan = params.pilihan;
      if (typeof pilihan === 'string') pilihan = pilihan.split(',').map(s => s.trim()).filter(Boolean);
      if (!Array.isArray(pilihan) || pilihan.length < 2 || pilihan.length > 10 || pilihan.some(p => !teksAman(p, 60)))
        throw new Error('PARAM_TIDAK_VALID: pilihan 2-10, pisah koma');
      return { judul: params.judul.trim(), pilihan, suara: pilihan.map(() => 0), sudah: {}, status: 'terbuka' };
    }
    if (template === 'kustom') {
      if (!teksAman(params.nama, 80)) throw new Error('PARAM_TIDAK_VALID: nama kontrak');
      let def = params.definisi;
      if (typeof def === 'string') { try { def = JSON.parse(def); } catch (e) { throw new Error('KUSTOM_TIDAK_VALID: JSON definisi rusak'); } }
      validasiKustom(def);
      const variabel = klon(def.variabel);
      if ('pemilik' in variabel && variabel.pemilik === '') variabel.pemilik = pemilik;
      return { nama: params.nama.trim(), definisi: def, variabel };
    }
    throw new Error('TEMPLATE_TIDAK_DIKENAL');
  }

  function methodsKontrak(kontrak) {
    if (kontrak.template === 'kustom') {
      return Object.entries(kontrak.state.definisi.methods).map(([nama, m]) => ({
        nama, label: m.label || nama, baca: !!m.baca,
        args: [
          { kunci: 'arg0', label: 'Argumen 1 (opsional)', jenis: 'teks' },
          { kunci: 'arg1', label: 'Argumen 2 (opsional)', jenis: 'teks' },
          { kunci: 'nilaiOrk', label: 'Kirim ORK bersama panggilan', jenis: 'angka' }
        ]
      }));
    }
    return TEMPLATE[kontrak.template].methods;
  }
  const methodBaca = (kontrak, method) => {
    const m = methodsKontrak(kontrak).find(x => x.nama === method);
    return !!(m && m.baca);
  };

  // ---------- Eksekusi satu panggilan (murni, ctx menyediakan ORK) ----------
  // ctx: {pemanggil, nilaiOrk, gasLimit, saldoKontrak(), kirimOrk(ke,jumlah)}
  // Nilai ORK pemanggil->kontrak sudah dipindah pemanggil fungsi ini sebelum eksekusi.
  function eksekusi(kontrak, method, args, ctx) {
    args = args || {};
    let gas = GAS.panggilDasar, langkah = 0;
    const events = [];
    const pakaiGas = n => {
      gas += n; langkah++;
      if (langkah > LANGKAH_MAKS) { const e = new Error('GAS_HABIS: batas langkah tercapai'); e.gasHabis = true; throw e; }
      if (gas > ctx.gasLimit) { const e = new Error('GAS_HABIS: gas limit terlampaui'); e.gasHabis = true; throw e; }
    };
    const emit = (nama, data) => { pakaiGas(GAS.event); events.push({ nama, data: data === undefined ? null : data }); };
    const tulis = () => pakaiGas(GAS.tulisState);
    const kirimOrk = (ke, jumlah) => {
      pakaiGas(GAS.kirimOrk);
      if (!alamatOk(ke)) throw revert('alamat tujuan ORK tidak valid');
      if (!bilangan(jumlah, 0, 100000000)) throw revert('jumlah ORK tidak valid');
      if (jumlah === 0) return;
      if (ctx.saldoKontrak() < jumlah) throw revert('saldo ORK kontrak tidak cukup');
      ctx.kirimOrk(ke, jumlah);
    };
    const s = kontrak.state, pemanggil = ctx.pemanggil;
    let kembali = null;
    pakaiGas(JSON.stringify(args).length * GAS.perByte);

    if (kontrak.template === 'token') {
      const jumlahOk = j => { if (!bilangan(j, 1, 1e15)) throw revert('jumlah harus bilangan bulat > 0'); };
      if (method === 'transfer') {
        jumlahOk(args.jumlah); if (!alamatOk(args.ke)) throw revert('alamat tujuan tidak valid');
        pakaiGas(GAS.bacaState);
        if ((s.saldo[pemanggil] || 0) < args.jumlah) throw revert('saldo token tidak cukup');
        tulis(); s.saldo[pemanggil] = kurangAman(s.saldo[pemanggil], args.jumlah);
        if (!(args.ke in s.saldo)) pakaiGas(GAS.simpanBaru);
        s.saldo[args.ke] = tambahAman(s.saldo[args.ke] || 0, args.jumlah);
        emit('Transfer', { dari: pemanggil, ke: args.ke, jumlah: args.jumlah });
        kembali = { saldoSaya: s.saldo[pemanggil] };
      } else if (method === 'mint') {
        jumlahOk(args.jumlah); if (!alamatOk(args.ke)) throw revert('alamat tujuan tidak valid');
        if (pemanggil !== kontrak.pemilik) throw revert('hanya pemilik kontrak yang bisa mint');
        if (s.suplai + args.jumlah > s.suplaiMaks) throw revert('melewati suplai maksimum token ' + s.suplaiMaks);
        tulis(); s.suplai = tambahAman(s.suplai, args.jumlah); s.saldo[args.ke] = tambahAman(s.saldo[args.ke] || 0, args.jumlah);
        emit('Mint', { ke: args.ke, jumlah: args.jumlah, suplai: s.suplai });
        kembali = { suplai: s.suplai };
      } else if (method === 'bakar') {
        jumlahOk(args.jumlah);
        if ((s.saldo[pemanggil] || 0) < args.jumlah) throw revert('saldo token tidak cukup');
        tulis(); s.saldo[pemanggil] = kurangAman(s.saldo[pemanggil], args.jumlah); s.suplai = kurangAman(s.suplai, args.jumlah);
        emit('Bakar', { dari: pemanggil, jumlah: args.jumlah, suplai: s.suplai });
        kembali = { suplai: s.suplai };
      } else if (method === 'saldoSaya') { pakaiGas(GAS.bacaState); kembali = { saldo: s.saldo[pemanggil] || 0, simbol: s.simbol }; }
      else if (method === 'info') { pakaiGas(GAS.bacaState); kembali = { nama: s.nama, simbol: s.simbol, suplai: s.suplai, suplaiMaks: s.suplaiMaks, pemegang: Object.keys(s.saldo).length }; }
      else throw revert('method tidak dikenal: ' + method);
    } else if (kontrak.template === 'nft') {
      if (method === 'mint') {
        if (!teksAman(args.namaNft, 80)) throw revert('nama NFT wajib diisi');
        if (args.tautan && !teksAman(args.tautan, 300)) throw revert('tautan terlalu panjang');
        pakaiGas(GAS.simpanBaru); tulis();
        const id = s.berikut++;
        s.item[id] = { nama: args.namaNft.trim(), tautan: (args.tautan || '').trim(), pemilik: pemanggil };
        emit('MintNFT', { id, nama: s.item[id].nama, pemilik: pemanggil });
        kembali = { id };
      } else if (method === 'transfer') {
        if (!bilangan(args.id, 1, 1e12)) throw revert('nomor NFT tidak valid');
        const it = s.item[args.id];
        if (!it) throw revert('NFT nomor itu tidak ada');
        if (it.pemilik !== pemanggil) throw revert('bukan pemilik NFT ini');
        if (!alamatOk(args.ke)) throw revert('alamat tujuan tidak valid');
        tulis(); it.pemilik = args.ke;
        emit('TransferNFT', { id: Number(args.id), dari: pemanggil, ke: args.ke });
        kembali = { id: Number(args.id), pemilikBaru: args.ke };
      } else if (method === 'pemilikDari') {
        if (!bilangan(args.id, 1, 1e12)) throw revert('nomor NFT tidak valid');
        const it = s.item[args.id]; if (!it) throw revert('NFT nomor itu tidak ada');
        kembali = { id: Number(args.id), nama: it.nama, pemilik: it.pemilik };
      } else if (method === 'info') { kembali = { nama: s.nama, simbol: s.simbol, total: s.berikut - 1 }; }
      else throw revert('method tidak dikenal: ' + method);
    } else if (kontrak.template === 'escrow') {
      if (method === 'setor') {
        if (s.status !== 'menunggu-setoran') throw revert('escrow sudah tidak menunggu setoran');
        if (pemanggil !== s.pembeli) throw revert('hanya pembeli yang menyetor');
        if (ctx.nilaiOrk !== s.jumlah) throw revert('setoran harus tepat ' + s.jumlah + ' ORK');
        tulis(); s.status = 'dititip';
        emit('Setor', { dari: pemanggil, jumlah: s.jumlah });
        kembali = { status: s.status };
      } else if (method === 'lepas') {
        if (s.status !== 'dititip') throw revert('belum ada titipan untuk dicairkan');
        if (pemanggil !== s.pembeli) throw revert('hanya pembeli yang konfirmasi terima');
        tulis(); s.status = 'cair';
        kirimOrk(s.penjual, s.jumlah);
        emit('Cair', { ke: s.penjual, jumlah: s.jumlah });
        kembali = { status: s.status };
      } else if (method === 'batal') {
        if (pemanggil !== s.pembeli && pemanggil !== s.penjual) throw revert('hanya pembeli/penjual yang bisa membatalkan');
        if (s.status === 'menunggu-setoran') { tulis(); s.status = 'batal'; emit('Batal', { oleh: pemanggil }); }
        else if (s.status === 'dititip') {
          if (pemanggil !== s.penjual) throw revert('titipan sudah masuk: pembatalan harus dari penjual, atau pembeli konfirmasi lepas');
          tulis(); s.status = 'batal'; kirimOrk(s.pembeli, s.jumlah); emit('Batal', { oleh: pemanggil, kembaliKe: s.pembeli, jumlah: s.jumlah });
        } else throw revert('escrow sudah selesai');
        kembali = { status: s.status };
      } else if (method === 'info') { kembali = { nama: s.nama, pembeli: s.pembeli, penjual: s.penjual, jumlah: s.jumlah, status: s.status }; }
      else throw revert('method tidak dikenal: ' + method);
    } else if (kontrak.template === 'voting') {
      if (method === 'pilih') {
        if (s.status !== 'terbuka') throw revert('voting sudah ditutup');
        if (!bilangan(args.nomor, 1, s.pilihan.length)) throw revert('nomor pilihan 1-' + s.pilihan.length);
        pakaiGas(GAS.bacaState);
        if (s.sudah[pemanggil]) throw revert('alamat ini sudah memilih');
        pakaiGas(GAS.simpanBaru); tulis();
        s.sudah[pemanggil] = args.nomor; s.suara[args.nomor - 1]++;
        emit('Suara', { pemilih: pemanggil, pilihan: s.pilihan[args.nomor - 1] });
        kembali = { pilihan: s.pilihan[args.nomor - 1], suara: s.suara.slice() };
      } else if (method === 'tutup') {
        if (pemanggil !== kontrak.pemilik) throw revert('hanya pemilik yang menutup voting');
        if (s.status !== 'terbuka') throw revert('voting sudah ditutup');
        tulis(); s.status = 'ditutup'; emit('Tutup', { suara: s.suara.slice() });
        kembali = { status: s.status, suara: s.suara.slice() };
      } else if (method === 'hasil') { kembali = { judul: s.judul, pilihan: s.pilihan.slice(), suara: s.suara.slice(), status: s.status, pemilih: Object.keys(s.sudah).length }; }
      else throw revert('method tidak dikenal: ' + method);
    } else if (kontrak.template === 'kustom') {
      const md = s.definisi.methods[method];
      if (!md) throw revert('method tidak dikenal: ' + method);
      const nilaiEkspresi = (e, dalam) => {
        pakaiGas(GAS.langkah);
        if (dalam > 12) throw revert('ekspresi terlalu dalam');
        if ('const' in e) return e.const;
        if ('var' in e) { pakaiGas(GAS.bacaState); if (!(e.var in s.variabel)) throw revert('variabel belum ada: ' + e.var); return s.variabel[e.var]; }
        if ('param' in e) {
          if (e.param === 'pemanggil') return pemanggil;
          if (e.param === 'nilaiOrk') return ctx.nilaiOrk;
          const v = args[e.param]; if (typeof v === 'string' && v.length > 200) throw revert('argumen terlalu panjang');
          if (v === undefined || v === '') return 0;
          const n = Number(v); return isNaN(n) ? String(v) : n;
        }
        const angkaEks = v => cekRentang(v, 'operand harus angka aman');
        const a = nilaiEkspresi(e.kiri, dalam + 1);
        if (e.op === '!') return !a;
        const b = nilaiEkspresi(e.kanan, dalam + 1);
        switch (e.op) {
          case '+': return (typeof a === 'string' || typeof b === 'string') ? String(a) + String(b) : tambahAman(angkaEks(a), angkaEks(b));
          case '-': return kurangAman(angkaEks(a), angkaEks(b)); case '*': return kaliAman(angkaEks(a), angkaEks(b));
          case '/': if (b === 0) throw revert('bagi nol'); return Math.trunc(a / b);
          case '%': if (b === 0) throw revert('bagi nol'); return a % b;
          case '>': return a > b; case '<': return a < b;
          case '>=': return a >= b; case '<=': return a <= b;
          case '==': return a === b; case '!=': return a !== b;
          case '&&': return !!a && !!b; case '||': return !!a || !!b;
        }
        throw revert('operator tidak dikenal');
      };
      const angka = v => cekRentang(v, 'nilai harus angka aman');
      const jagaPemilik = nama => { if (nama === 'pemilik') throw revert('variabel pemilik terkunci, tidak bisa diubah kontrak'); };
      let berhenti = false;
      const jalankan = daftar => {
        for (const l of daftar) {
          if (berhenti) return;
          pakaiGas(GAS.langkah);
          if (l.op === 'atur') { jagaPemilik(l.var); tulis(); const v = nilaiEkspresi(l.nilai, 0); s.variabel[l.var] = typeof v === 'number' ? cekRentang(v) : v; }
          else if (l.op === 'tambah') { jagaPemilik(l.var); tulis(); s.variabel[l.var] = tambahAman(angka(s.variabel[l.var] || 0), angka(nilaiEkspresi(l.nilai, 0))); }
          else if (l.op === 'kurang') { jagaPemilik(l.var); tulis(); s.variabel[l.var] = kurangAman(angka(s.variabel[l.var] || 0), angka(nilaiEkspresi(l.nilai, 0))); }
          else if (l.op === 'kali') { jagaPemilik(l.var); tulis(); s.variabel[l.var] = kaliAman(angka(s.variabel[l.var] || 0), angka(nilaiEkspresi(l.nilai, 0))); }
          else if (l.op === 'syarat') { if (!nilaiEkspresi(l.jika, 0)) throw revert(l.pesan || 'syarat tidak terpenuhi'); }
          else if (l.op === 'emit') { emit(l.nama, l.nilai === undefined ? null : nilaiEkspresi(l.nilai, 0)); }
          else if (l.op === 'kirimKePemanggil') { kirimOrk(pemanggil, angka(nilaiEkspresi(l.nilai, 0))); }
          else if (l.op === 'kirimKe') { kirimOrk(String(nilaiEkspresi(l.alamat, 0)), angka(nilaiEkspresi(l.nilai, 0))); }
          else if (l.op === 'ulang') {
            const kali = angka(nilaiEkspresi(l.kali, 0));
            if (kali < 0) throw revert('ulang tidak boleh negatif');
            for (let i = 0; i < kali && !berhenti; i++) { pakaiGas(GAS.langkah); jalankan(l.isi); }
          }
          else if (l.op === 'jika') { jalankan(nilaiEkspresi(l.jika, 0) ? (l.maka || []) : (l.selain || [])); }
          else if (l.op === 'kembali') { kembali = nilaiEkspresi(l.nilai, 0); berhenti = true; }
        }
      };
      jalankan(md.langkah);
      if (kembali === null) kembali = { variabel: klon(s.variabel) };
    } else throw revert('template tidak dikenal');

    if (ctx.nilaiOrk > 0 && kontrak.template !== 'escrow' && kontrak.template !== 'kustom')
      throw revert('template ini tidak menerima kiriman ORK');
    return { gasTerpakai: gas, langkah, events, kembali };
  }

  // ---------- Integrasi ledger ORKA (browser/app) ----------
  function pastikan(ledger) {
    if (!ledger.kontrak) ledger.kontrak = new Map();
    if (ledger.idKontrakBerikut === undefined) ledger.idKontrakBerikut = 1;
    if (ledger.totalPanggilanKontrak === undefined) ledger.totalPanggilanKontrak = 0;
    return ledger;
  }
  function snapshot(ledger, alamatKontrak) {
    // Hanya kontrak sasaran yang bisa berubah dalam satu panggilan: snapshot ringan.
    const k = ledger.kontrak.get(alamatKontrak);
    return {
      alamatKontrak, kontrak: k ? JSON.stringify(k) : null,
      saldo: [...ledger.akun.entries()].map(([a, x]) => [a, x.saldo]),
      beredar: ledger.beredar, totalPanggilan: ledger.totalPanggilanKontrak
    };
  }
  function pulihkan(ledger, snap) {
    if (snap.kontrak) ledger.kontrak.set(snap.alamatKontrak, JSON.parse(snap.kontrak));
    else ledger.kontrak.delete(snap.alamatKontrak);
    const saldo = new Map(snap.saldo);
    for (const [a, x] of ledger.akun.entries()) x.saldo = saldo.has(a) ? saldo.get(a) : 0;
    ledger.beredar = snap.beredar;
    ledger.totalPanggilanKontrak = snap.totalPanggilan;
  }
  function catatBlokKontrak(ledger, jenis, data) {
    const hashTx = ledger._hashTeks(jenis.toUpperCase() + '|' + JSON.stringify(data));
    ledger.belumCheckpoint.push(hashTx);
    return ledger._catatBlok(jenis, Object.assign({}, data, { hashTx: global.DQCore ? global.DQCore.hex(hashTx) : '', status: 'menunggu' }), hashTx);
  }
  function alamatKontrakBaru(ledger, pemilik, template) {
    const bahan = 'KONTRAK|' + pemilik + '|' + template + '|' + ledger.idKontrakBerikut + '|' + ledger.blok.length;
    const hash = ledger._hashTeks(bahan);
    const hex = global.DQCore.hex(hash);
    return 'dq1' + hex.slice(0, 40);
  }
  function daftarAkunKontrak(ledger, alamat) {
    if (!ledger.akun.has(alamat))
      ledger.akun.set(alamat, { saldo: 0, saldoT: 0, nonce: 0, edPk: new Uint8Array(32), dqPk: new Uint8Array(1312) });
  }


  // ---------- Tanda tangan Dilithium + nonce anti-replay ----------
  const pesanDeploy = (pemilik, template, params, nonce) =>
    'ORKA-DEPLOY|' + pemilik + '|' + template + '|' + JSON.stringify(params || {}) + '|' + nonce;
  const pesanPanggil = (pemanggil, alamat, method, args, nilaiOrk, nonce) =>
    'ORKA-CALL|' + pemanggil + '|' + alamat + '|' + method + '|' + JSON.stringify(args || {}) + '|' + (nilaiOrk || 0) + '|' + nonce;
  function tandaTanganHex(dompet, pesan) {
    const sig = global.DQ.ml_dsa44.sign(new TextEncoder().encode(pesan), dompet.dqSk);
    return global.DQCore.hex(sig);
  }
  // Wajib untuk deploy/panggil tulis: dompet pemilik kunci, atau tanda tangan + nonce eksplisit.
  // Nonce harus persis nonce akun berikutnya; nonce lama (replay) ditolak dan nonce
  // yang sudah dipakai tidak pernah bisa dipakai lagi, termasuk sesudah revert.
  function verifikasiTandaTangan(ledger, alamat, buatPesan, opts) {
    const akun = ledger.akun.get(alamat);
    if (!akun) throw new Error('ALAMAT_BELUM_TERDAFTAR');
    let nonce, sigHex;
    if (opts.dompet) {
      if (opts.dompet.alamat !== alamat) throw new Error('TANDA_TANGAN_SALAH_DOMPET');
      nonce = opts.nonce === undefined ? akun.nonce : opts.nonce;
      if (nonce !== akun.nonce) throw new Error('NONCE_REPLAY: nonce harus ' + akun.nonce);
      sigHex = tandaTanganHex(opts.dompet, buatPesan(nonce));
    } else if (opts.tandaTangan) {
      nonce = opts.nonce;
      if (!Number.isInteger(nonce) || nonce !== akun.nonce) throw new Error('NONCE_REPLAY: nonce harus ' + akun.nonce);
      sigHex = opts.tandaTangan;
    } else {
      throw new Error('TANDA_TANGAN_WAJIB: deploy/panggil harus ditandatangani Dilithium pemilik dompet');
    }
    let sig;
    try { sig = global.DQCore.dariHex(sigHex); } catch (e) { throw new Error('TANDA_TANGAN_PALSU'); }
    const ok = sig.length === 2420 &&
      global.DQ.ml_dsa44.verify(sig, new TextEncoder().encode(buatPesan(nonce)), akun.dqPk);
    if (!ok) throw new Error('TANDA_TANGAN_PALSU');
    akun.nonce += 1; // nonce terpakai selamanya, revert pun tidak mengembalikannya
    return { nonce, tandaTangan: sigHex };
  }

  function deployKontrak(ledger, pemilik, template, params, opts) {
    opts = opts || {}; pastikan(ledger);
    const gasLimit = Math.min(opts.gasLimit || GAS_LIMIT_BAWAAN, GAS_LIMIT_MAKS);
    const nilaiOrk = opts.nilaiOrk || 0;
    if (!bilangan(nilaiOrk, 0, 100000000)) throw new Error('JUMLAH_TIDAK_VALID');
    const akunPemilik = ledger.akun.get(pemilik);
    if (!akunPemilik) throw new Error('ALAMAT_BELUM_TERDAFTAR');
    const state = buatState(template, params, pemilik); // validasi dulu, belum ada perubahan
    const gasTerpakai = GAS.deploy + JSON.stringify(params || {}).length * GAS.perByte;
    if (gasTerpakai > gasLimit) throw new Error('GAS_HABIS: gas limit untuk deploy kurang');
    const biaya = biayaGasOrk(gasTerpakai);
    if (akunPemilik.saldo < nilaiOrk + biaya) throw new Error('SALDO_TIDAK_CUKUP: perlu ' + (nilaiOrk + biaya) + ' ORK (nilai + gas)');
    const bukti = verifikasiTandaTangan(ledger, pemilik, n => pesanDeploy(pemilik, template, params, n), opts);
    const alamat = alamatKontrakBaru(ledger, pemilik, template);
    if (ledger.kontrak.has(alamat)) throw new Error('ALAMAT_KONTRAK_TABRAKAN');
    akunPemilik.saldo -= nilaiOrk + biaya;
    ledger.beredar -= biaya; // gas dibakar
    daftarAkunKontrak(ledger, alamat);
    ledger.akun.get(alamat).saldo += nilaiOrk;
    const kontrak = {
      alamat, template, pemilik, state, dibuatPada: Date.now(),
      nama: state.nama || state.judul || TEMPLATE[template].nama,
      panggilan: 0, events: [{ nama: 'Deploy', data: { template, pemilik }, waktu: Date.now() }]
    };
    ledger.kontrak.set(alamat, kontrak);
    ledger.idKontrakBerikut++;
    const blok = catatBlokKontrak(ledger, 'kontrak-deploy', {
      dari: pemilik, ke: alamat, template, nama: kontrak.nama, nilaiOrk, gasTerpakai, biayaGasOrk: biaya, nonce: bukti.nonce
    });
    return { kontrak: ringkasKontrak(ledger, kontrak), gasTerpakai, biayaGasOrk: biaya, blok };
  }

  function ringkasKontrak(ledger, k) {
    return {
      alamat: k.alamat, template: k.template, nama: k.nama, pemilik: k.pemilik,
      saldoOrk: ledger.saldo(k.alamat), panggilan: k.panggilan, dibuatPada: k.dibuatPada,
      state: klon(k.state), events: klon(k.events.slice(-20)),
      methods: methodsKontrak(k)
    };
  }
  function daftarKontrak(ledger, pemilik) {
    pastikan(ledger);
    return [...ledger.kontrak.values()]
      .filter(k => !pemilik || k.pemilik === pemilik)
      .sort((a, b) => b.dibuatPada - a.dibuatPada)
      .map(k => ringkasKontrak(ledger, k));
  }

  function panggilKontrak(ledger, pemanggil, alamatKontrak, method, args, opts) {
    opts = opts || {}; pastikan(ledger);
    if (!ledger._kunciKontrak) ledger._kunciKontrak = new Set();
    if (ledger._kunciKontrak.has(alamatKontrak))
      throw new Error('REENTRANCY_DITOLAK: kontrak sedang dieksekusi, panggilan bersarang dikunci');
    const kontrak = ledger.kontrak.get(alamatKontrak);
    if (!kontrak) throw new Error('KONTRAK_TIDAK_DITEMUKAN');
    const akunPemanggil = ledger.akun.get(pemanggil);
    if (!akunPemanggil) throw new Error('ALAMAT_BELUM_TERDAFTAR');
    const nilaiOrk = opts.nilaiOrk || 0;
    if (!bilangan(nilaiOrk, 0, 100000000)) throw new Error('JUMLAH_TIDAK_VALID');
    const baca = methodBaca(kontrak, method);
    if (baca) {
      if (nilaiOrk > 0) throw new Error('METHOD_BACA_TIDAK_MENERIMA_ORK');
      const snap = snapshot(ledger, alamatKontrak);
      try {
        const r = eksekusi(kontrak, method, args, {
          pemanggil, nilaiOrk: 0, gasLimit: GAS_LIMIT_MAKS,
          saldoKontrak: () => ledger.saldo(alamatKontrak),
          kirimOrk: () => { throw revert('method baca tidak boleh mengirim ORK'); }
        });
        pulihkan(ledger, snap); // baca tidak mengubah state
        return { sukses: true, baca: true, gasTerpakai: 0, biayaGasOrk: 0, events: [], kembali: r.kembali };
      } catch (e) { pulihkan(ledger, snap); throw e; }
    }
    const gasLimit = Math.min(opts.gasLimit || GAS_LIMIT_BAWAAN, GAS_LIMIT_MAKS);
    const bukti = opts._batchTerverifikasi
      ? { nonce: ledger.akun.get(pemanggil).nonce++ }
      : verifikasiTandaTangan(ledger, pemanggil,
        n => pesanPanggil(pemanggil, alamatKontrak, method, args, nilaiOrk, n), opts);
    const biayaMaks = biayaGasOrk(gasLimit);
    if (akunPemanggil.saldo < nilaiOrk + 1) throw new Error('SALDO_TIDAK_CUKUP: perlu nilai + gas minimal 1 ORK');
    if (akunPemanggil.saldo < nilaiOrk + Math.min(biayaMaks, 1)) throw new Error('SALDO_TIDAK_CUKUP');
    const snap = snapshot(ledger, alamatKontrak);
    ledger._kunciKontrak.add(alamatKontrak);
    akunPemanggil.saldo -= nilaiOrk;
    ledger.akun.get(alamatKontrak).saldo += nilaiOrk;
    try {
      const r = eksekusi(kontrak, method, args, {
        pemanggil, nilaiOrk, gasLimit,
        saldoKontrak: () => ledger.saldo(alamatKontrak),
        kirimOrk: (ke, jumlah) => {
          daftarAkunKontrak(ledger, ke);
          ledger.akun.get(alamatKontrak).saldo -= jumlah;
          ledger.akun.get(ke).saldo += jumlah;
        }
      });
      const biaya = biayaGasOrk(r.gasTerpakai);
      if (ledger.akun.get(pemanggil).saldo < biaya) throw revert('saldo tidak cukup membayar gas ' + biaya + ' ORK');
      ledger.akun.get(pemanggil).saldo -= biaya;
      ledger.beredar -= biaya;
      kontrak.panggilan++;
      ledger.totalPanggilanKontrak++;
      r.events.forEach(ev => kontrak.events.push(Object.assign({}, ev, { method, waktu: Date.now() })));
      if (kontrak.events.length > 100) kontrak.events = kontrak.events.slice(-100);
      const blok = catatBlokKontrak(ledger, 'kontrak-panggil', {
        dari: pemanggil, ke: alamatKontrak, template: kontrak.template, method,
        nilaiOrk, gasTerpakai: r.gasTerpakai, biayaGasOrk: biaya, events: r.events, nonce: bukti.nonce
      });
      ledger._kunciKontrak.delete(alamatKontrak);
      return { sukses: true, gasTerpakai: r.gasTerpakai, biayaGasOrk: biaya, events: r.events, kembali: r.kembali, blok, nonce: bukti.nonce };
    } catch (e) {
      pulihkan(ledger, snap); // revert: state & saldo kembali persis
      const gasTerpakai = e.gasHabis ? gasLimit : GAS.panggilDasar;
      const biaya = Math.min(biayaGasOrk(gasTerpakai), ledger.akun.get(pemanggil).saldo);
      ledger.akun.get(pemanggil).saldo -= biaya;
      ledger.beredar -= biaya;
      const k2 = ledger.kontrak.get(alamatKontrak);
      if (k2) { k2.panggilan++; k2.events.push({ nama: 'Revert', data: { method, pesan: e.message }, waktu: Date.now() }); }
      ledger.totalPanggilanKontrak++;
      const blok = catatBlokKontrak(ledger, 'kontrak-revert', {
        dari: pemanggil, ke: alamatKontrak, template: kontrak.template, method,
        nilaiOrk, gasTerpakai, biayaGasOrk: biaya, pesan: e.message, nonce: bukti.nonce
      });
      ledger._kunciKontrak.delete(alamatKontrak);
      return { sukses: false, revert: true, pesan: e.message, gasTerpakai, biayaGasOrk: biaya, events: [], blok, nonce: bukti.nonce };
    }
  }

  // ---------- Batch paralel lane ala Solana ----------
  // Kunci konflik: alamat kontrak + alamat pemanggil (gas/nilai). Panggilan yang
  // kuncinya tidak bertabrakan masuk gelombang (lane) yang sama.
  function gelombangParalel(panggilan) {
    const gelombang = [];
    for (const p of panggilan) {
      const kunci = new Set([p.alamatKontrak, p.pemanggil]);
      let masuk = false;
      for (const g of gelombang) {
        if (![...kunci].some(k => g.kunci.has(k))) { g.items.push(p); kunci.forEach(k => g.kunci.add(k)); masuk = true; break; }
      }
      if (!masuk) gelombang.push({ kunci, items: [p] });
    }
    return gelombang.map(g => g.items);
  }
  const pesanBatch = (pemanggil, nonceAwal, daftar) =>
    'ORKA-BATCH|' + pemanggil + '|' + nonceAwal + '|' + daftar.length + '|' +
    daftar.map(p => p.alamatKontrak + '.' + p.method + '(' + JSON.stringify(p.args || {}) + ')+' + ((p.opts && p.opts.nilaiOrk) || 0)).join(';');
  function batchKontrak(ledger, panggilan, opts) {
    opts = opts || {}; pastikan(ledger);
    const mulai = Date.now();
    // Satu tanda tangan Dilithium per pemanggil untuk seluruh batch (anti-replay
    // lewat nonce awal + jumlah), bukan 2.420 byte per panggilan.
    const perPemanggil = new Map();
    for (const p of panggilan) {
      if (!perPemanggil.has(p.pemanggil)) perPemanggil.set(p.pemanggil, []);
      perPemanggil.get(p.pemanggil).push(p);
    }
    for (const [pemanggil, daftar] of perPemanggil.entries()) {
      const dompet = daftar[0].opts && daftar[0].opts.dompet;
      const akun = ledger.akun.get(pemanggil);
      if (!akun) throw new Error('ALAMAT_BELUM_TERDAFTAR');
      if (!dompet || dompet.alamat !== pemanggil)
        throw new Error('TANDA_TANGAN_WAJIB: batch harus ditandatangani Dilithium pemanggil');
      const nonceAwal = akun.nonce;
      const sig = global.DQ.ml_dsa44.sign(new TextEncoder().encode(pesanBatch(pemanggil, nonceAwal, daftar)), dompet.dqSk);
      if (!global.DQ.ml_dsa44.verify(sig, new TextEncoder().encode(pesanBatch(pemanggil, nonceAwal, daftar)), akun.dqPk))
        throw new Error('TANDA_TANGAN_PALSU');
      daftar.forEach(p => { p.opts = Object.assign({}, p.opts, { _batchTerverifikasi: true }); });
    }
    const gelombang = gelombangParalel(panggilan);
    const hasil = [];
    for (const g of gelombang)
      for (const p of g)
        hasil.push(panggilKontrak(ledger, p.pemanggil, p.alamatKontrak, p.method, p.args, p.opts));
    const durasiMs = Math.max(1, Date.now() - mulai);
    let checkpoint = null;
    if (opts.dompetCheckpoint && ledger.belumCheckpoint.length)
      checkpoint = ledger.checkpoint(opts.dompetCheckpoint);
    return {
      hasil, jumlahPanggilan: panggilan.length,
      jumlahGelombang: gelombang.length,
      laneTerlebar: gelombang.reduce((m, g) => Math.max(m, g.length), 0),
      gelombang: gelombang.map(g => g.length),
      durasiMs, panggilanPerDetik: Math.round(panggilan.length / durasiMs * 1000),
      checkpoint: checkpoint ? { jumlahTx: checkpoint.jumlahTx, byte: checkpoint.sig.length } : null
    };
  }

  const api = {
    GAS, GAS_LIMIT_BAWAAN, GAS_LIMIT_MAKS, biayaGasOrk, TEMPLATE, CONTOH_KUSTOM,
    buatState, validasiKustom, methodsKontrak, methodBaca, eksekusi,
    pastikan, deployKontrak, panggilKontrak, daftarKontrak, ringkasKontrak,
    pesanDeploy, pesanPanggil, pesanBatch, tandaTanganHex,
    gelombangParalel, batchKontrak
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.DQKontrak = api;
})(typeof window !== 'undefined' ? window : globalThis);
