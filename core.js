// DompetKuantum — inti ledger coin ORKA (ORK) testnet percobaan
// Suplai maksimum dikunci 100.000.000 ORK, tidak bisa dicetak melebihi itu.
// Fitur: transfer, checkpoint Dilithium, swap AMM ORK<->tUSDT, staking,
// faucet berbatas waktu, statistik & riwayat. Semua percobaan, tanpa uang asli.
(function (global) {
  'use strict';
  const { ml_dsa44, ed25519, sha256 } = global.DQ;

  const NAMA_COIN = 'ORKA';
  const SIMBOL = 'ORK';
  const SIMBOL_PASANGAN = 'tUSDT'; // coin pasangan percobaan, bukan USDT asli
  const SUPLAI_MAKSIMUM = 100000000; // 100 juta, terkunci selamanya
  const SUPLAI_T_MAKSIMUM = 10000000; // batas coin pasangan percobaan
  const FAUCET_JUMLAH = 100;
  const FAUCET_JEDA_MS = 24 * 60 * 60 * 1000; // 24 jam
  const APR_STAKING = { 7: 5, 30: 12, 90: 25 }; // % per tahun, imbalan percobaan
  const HARI_MS = 24 * 60 * 60 * 1000;

  const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  const dariHex = h => Uint8Array.from(h.match(/../g).map(x => parseInt(x, 16)));
  const alamatDariPk = pk => 'dq1' + hex(sha256(pk).slice(0, 20));
  const alamatValid = a => /^dq1[0-9a-f]{40}$/.test(a || '');

  function buatDompet() {
    const seed = crypto.getRandomValues(new Uint8Array(32));
    const kp = ml_dsa44.keygen(seed);
    const edSk = ed25519.utils.randomSecretKey();
    const edPk = ed25519.getPublicKey(edSk);
    return {
      seed, dqPk: kp.publicKey, dqSk: kp.secretKey, edSk, edPk,
      alamat: alamatDariPk(kp.publicKey)
    };
  }
  function dompetDariSeed(seedHex, edSkHex) {
    const seed = dariHex(seedHex);
    const kp = ml_dsa44.keygen(seed);
    const edSk = dariHex(edSkHex);
    return {
      seed, dqPk: kp.publicKey, dqSk: kp.secretKey, edSk,
      edPk: ed25519.getPublicKey(edSk), alamat: alamatDariPk(kp.publicKey)
    };
  }

  // Transaksi kecil: versi(1)+pengirim(20)+tujuan(20)+jumlah(8)+nonce(4)+hashBlokSebelumnya(16)+tandaTanganRingkas(64) = 133 byte
  function badanTx(dari, tujuan, jumlah, nonce, hashSebelumnya) {
    const isi = new Uint8Array(1 + 20 + 20 + 8 + 4 + 16);
    isi[0] = 1;
    isi.set(dariHex(dari.slice(3)), 1);
    isi.set(dariHex(tujuan.slice(3)), 21);
    new DataView(isi.buffer).setBigUint64(41, BigInt(jumlah));
    new DataView(isi.buffer).setUint32(49, nonce);
    isi.set(hashSebelumnya, 53);
    return isi;
  }

  class Ledger {
    constructor() {
      this.akun = new Map();       // alamat -> {saldo, saldoT, nonce, edPk, dqPk}
      this.blok = [];              // rantai blok
      this.beredar = 0;            // total ORK beredar (termasuk pool & alokasi imbalan)
      this.beredarT = 0;           // total tUSDT percobaan beredar
      this.hashTerakhir = new Uint8Array(16);
      this.belumCheckpoint = [];   // hash tx menunggu checkpoint Dilithium
      this.pool = null;            // {cadanganOrk, cadanganT} pool AMM x*y=k
      this.riwayatHarga = [];      // [{waktu, harga}] harga 1 ORK dalam tUSDT
      this.stakes = [];            // daftar staking
      this.idStakeBerikut = 1;
      this.cadanganImbalan = 0;    // ORK yang sudah dicetak khusus imbalan staking
      this.faucetTerakhir = {};    // alamat -> waktu klaim faucet terakhir
    }
    daftarDompet(dompet) {
      if (!this.akun.has(dompet.alamat)) {
        this.akun.set(dompet.alamat, { saldo: 0, saldoT: 0, nonce: 0, edPk: dompet.edPk, dqPk: dompet.dqPk });
      }
      return dompet.alamat;
    }
    saldo(alamat) { const a = this.akun.get(alamat); return a ? a.saldo : 0; }
    saldoT(alamat) { const a = this.akun.get(alamat); return a ? (a.saldoT || 0) : 0; }
    sisaSuplai() { return SUPLAI_MAKSIMUM - this.beredar; }

    _catatBlok(jenis, data, hashTx) {
      const gabung = new Uint8Array(16 + 32);
      gabung.set(this.hashTerakhir); gabung.set(hashTx, 16);
      const hashBlok = sha256(gabung);
      const blok = Object.assign({ tinggi: this.blok.length, jenis, hash: hex(hashBlok), waktu: Date.now() }, data);
      this.blok.push(blok);
      this.hashTerakhir = hashBlok.slice(0, 16);
      return blok;
    }
    _hashTeks(teks) { return sha256(new TextEncoder().encode(teks + '|' + this.blok.length)); }

    // Cetak coin baru — DITOLAK kalau melewati suplai maksimum 100 juta.
    mint(alamat, jumlah, alasan) {
      if (!Number.isInteger(jumlah) || jumlah <= 0) throw new Error('JUMLAH_TIDAK_VALID');
      if (this.beredar + jumlah > SUPLAI_MAKSIMUM) throw new Error('SUPLAI_MAKSIMUM_TERCAPAI');
      const a = this.akun.get(alamat);
      if (!a) throw new Error('ALAMAT_BELUM_TERDAFTAR');
      a.saldo += jumlah;
      this.beredar += jumlah;
      const hashTx = this._hashTeks('MINT|' + alamat + '|' + jumlah);
      return this._catatBlok('mint', { ke: alamat, jumlah, alasan: alasan || 'faucet', hashTx: hex(hashTx) }, hashTx);
    }
    _mintT(alamat, jumlah) {
      if (this.beredarT + jumlah > SUPLAI_T_MAKSIMUM) throw new Error('SUPLAI_T_MAKSIMUM_TERCAPAI');
      const a = this.akun.get(alamat);
      a.saldoT = (a.saldoT || 0) + jumlah;
      this.beredarT += jumlah;
    }

    // Faucet percobaan: 100 ORK + 100 tUSDT, maksimal sekali per 24 jam per alamat.
    klaimFaucet(alamat, sekarang) {
      sekarang = sekarang === undefined ? Date.now() : sekarang;
      const terakhir = this.faucetTerakhir[alamat];
      if (terakhir !== undefined && sekarang - terakhir < FAUCET_JEDA_MS) throw new Error('FAUCET_BELUM_SIAP');
      const blok = this.mint(alamat, FAUCET_JUMLAH, 'faucet');
      this._mintT(alamat, FAUCET_JUMLAH);
      this.faucetTerakhir[alamat] = sekarang;
      return blok;
    }
    faucetSiapPada(alamat) { return (this.faucetTerakhir[alamat] || 0) + FAUCET_JEDA_MS; }

    buatTransfer(dompet, tujuan, jumlah) {
      const a = this.akun.get(dompet.alamat);
      if (!a) throw new Error('ALAMAT_BELUM_TERDAFTAR');
      const isi = badanTx(dompet.alamat, tujuan, jumlah, a.nonce, this.hashTerakhir);
      const komitmen = sha256(isi);
      const sig = ed25519.sign(komitmen, dompet.edSk);
      const tx = new Uint8Array(isi.length + 64);
      tx.set(isi); tx.set(sig, isi.length);
      return tx;
    }

    // Terima transaksi bertanda tangan. Palsu / double-spend / saldo kurang = ditolak.
    terimaTransfer(tx) {
      if (!(tx instanceof Uint8Array) || tx.length !== 133 || tx[0] !== 1) throw new Error('FORMAT_TX_TIDAK_VALID');
      const dari = 'dq1' + hex(tx.slice(1, 21));
      const tujuan = 'dq1' + hex(tx.slice(21, 41));
      const jumlah = Number(new DataView(tx.buffer, tx.byteOffset).getBigUint64(41));
      const nonce = new DataView(tx.buffer, tx.byteOffset).getUint32(49);
      const sig = tx.slice(69);
      const pengirim = this.akun.get(dari);
      const penerima = this.akun.get(tujuan);
      if (!pengirim || !penerima) throw new Error('ALAMAT_BELUM_TERDAFTAR');
      if (!Number.isInteger(jumlah) || jumlah <= 0) throw new Error('JUMLAH_TIDAK_VALID');
      const komitmen = sha256(tx.slice(0, 69));
      if (!ed25519.verify(sig, komitmen, pengirim.edPk)) throw new Error('TANDA_TANGAN_PALSU');
      if (nonce !== pengirim.nonce) throw new Error('DOUBLE_SPEND_ATAU_REPLAY');
      if (pengirim.saldo < jumlah) throw new Error('SALDO_TIDAK_CUKUP');
      pengirim.saldo -= jumlah;
      penerima.saldo += jumlah;
      pengirim.nonce += 1;
      this.belumCheckpoint.push(komitmen);
      return this._catatBlok('transfer', { dari, ke: tujuan, jumlah, byte: tx.length, hashTx: hex(komitmen), status: 'menunggu' }, komitmen);
    }

    // ---------- Pool swap AMM (x*y=k) ORK <-> tUSDT percobaan ----------
    // Likuiditas awal & alokasi imbalan staking dicetak dari suplai yang sama,
    // jadi total beredar tetap tidak pernah melewati 100.000.000 ORK.
    siapkanPool(cadanganOrk, cadanganT, alokasiImbalan) {
      if (this.pool) return this.pool;
      cadanganOrk = cadanganOrk === undefined ? 100000 : cadanganOrk;
      cadanganT = cadanganT === undefined ? 100000 : cadanganT;
      alokasiImbalan = alokasiImbalan === undefined ? 50000 : alokasiImbalan;
      if (this.beredar + cadanganOrk + alokasiImbalan > SUPLAI_MAKSIMUM) throw new Error('SUPLAI_MAKSIMUM_TERCAPAI');
      if (this.beredarT + cadanganT > SUPLAI_T_MAKSIMUM) throw new Error('SUPLAI_T_MAKSIMUM_TERCAPAI');
      this.beredar += cadanganOrk + alokasiImbalan;
      this.beredarT += cadanganT;
      this.cadanganImbalan += alokasiImbalan;
      this.pool = { cadanganOrk, cadanganT };
      this.riwayatHarga.push({ waktu: Date.now(), harga: this.hargaPool() });
      const hashTx = this._hashTeks('POOL|' + cadanganOrk + '|' + cadanganT + '|' + alokasiImbalan);
      this._catatBlok('pool', { cadanganOrk, cadanganT, alokasiImbalan, hashTx: hex(hashTx) }, hashTx);
      return this.pool;
    }
    hargaPool() { // harga 1 ORK dalam tUSDT
      if (!this.pool || !this.pool.cadanganOrk) return 0;
      return this.pool.cadanganT / this.pool.cadanganOrk;
    }
    // Kuotasi swap. arah: 'ork-ke-t' atau 't-ke-ork'. Biaya pool 0,3% tinggal di pool.
    kuotasiSwap(arah, jumlahMasuk) {
      if (!this.pool) throw new Error('POOL_BELUM_SIAP');
      if (!Number.isInteger(jumlahMasuk) || jumlahMasuk <= 0) throw new Error('JUMLAH_TIDAK_VALID');
      const masukOrk = arah === 'ork-ke-t';
      if (!masukOrk && arah !== 't-ke-ork') throw new Error('ARAH_TIDAK_VALID');
      const cadanganMasuk = masukOrk ? this.pool.cadanganOrk : this.pool.cadanganT;
      const cadanganKeluar = masukOrk ? this.pool.cadanganT : this.pool.cadanganOrk;
      const masukSetelahBiaya = Math.floor(jumlahMasuk * 997 / 1000);
      const keluar = Math.floor(cadanganKeluar * masukSetelahBiaya / (cadanganMasuk + masukSetelahBiaya));
      const hargaSpot = cadanganKeluar / cadanganMasuk; // keluar per 1 masuk, sebelum swap
      const hargaEfektif = keluar / jumlahMasuk;
      const slippagePersen = hargaSpot > 0 ? Math.max(0, (1 - hargaEfektif / hargaSpot) * 100) : 0;
      return { keluar, hargaSpot, hargaEfektif, slippagePersen, biaya: jumlahMasuk - masukSetelahBiaya };
    }
    swap(alamat, arah, jumlahMasuk, minKeluar) {
      const a = this.akun.get(alamat);
      if (!a) throw new Error('ALAMAT_BELUM_TERDAFTAR');
      const q = this.kuotasiSwap(arah, jumlahMasuk);
      if (q.keluar <= 0) throw new Error('JUMLAH_TERLALU_KECIL');
      if (minKeluar && q.keluar < minKeluar) throw new Error('SLIPPAGE_MELEWATI_BATAS');
      if (arah === 'ork-ke-t') {
        if (a.saldo < jumlahMasuk) throw new Error('SALDO_TIDAK_CUKUP');
        a.saldo -= jumlahMasuk; a.saldoT = (a.saldoT || 0) + q.keluar;
        this.pool.cadanganOrk += jumlahMasuk; this.pool.cadanganT -= q.keluar;
      } else {
        if ((a.saldoT || 0) < jumlahMasuk) throw new Error('SALDO_TIDAK_CUKUP');
        a.saldoT -= jumlahMasuk; a.saldo += q.keluar;
        this.pool.cadanganT += jumlahMasuk; this.pool.cadanganOrk -= q.keluar;
      }
      const harga = this.hargaPool();
      this.riwayatHarga.push({ waktu: Date.now(), harga });
      const hashTx = this._hashTeks('SWAP|' + alamat + '|' + arah + '|' + jumlahMasuk + '|' + q.keluar);
      this.belumCheckpoint.push(hashTx);
      const blok = this._catatBlok('swap', {
        dari: alamat, arah, jumlahMasuk, jumlahKeluar: q.keluar,
        slippagePersen: Math.round(q.slippagePersen * 100) / 100, hargaSesudah: harga,
        hashTx: hex(hashTx), status: 'menunggu'
      }, hashTx);
      return { blok, keluar: q.keluar, slippagePersen: q.slippagePersen, hargaSesudah: harga };
    }

    // ---------- Staking ORK (imbalan percobaan dari alokasi terbatas) ----------
    stake(alamat, jumlah, durasiHari, sekarang) {
      sekarang = sekarang === undefined ? Date.now() : sekarang;
      const a = this.akun.get(alamat);
      if (!a) throw new Error('ALAMAT_BELUM_TERDAFTAR');
      if (!Number.isInteger(jumlah) || jumlah <= 0) throw new Error('JUMLAH_TIDAK_VALID');
      if (!APR_STAKING[durasiHari]) throw new Error('DURASI_TIDAK_VALID');
      if (a.saldo < jumlah) throw new Error('SALDO_TIDAK_CUKUP');
      a.saldo -= jumlah;
      const s = {
        id: this.idStakeBerikut++, alamat, jumlah, durasiHari,
        aprPersen: APR_STAKING[durasiHari], mulai: sekarang,
        jatuhTempo: sekarang + durasiHari * HARI_MS, status: 'terkunci', imbalanDibayar: 0
      };
      this.stakes.push(s);
      const hashTx = this._hashTeks('STAKE|' + s.id + '|' + alamat + '|' + jumlah + '|' + durasiHari);
      this.belumCheckpoint.push(hashTx);
      this._catatBlok('stake', { dari: alamat, stakeId: s.id, jumlah, durasiHari, aprPersen: s.aprPersen, hashTx: hex(hashTx), status: 'menunggu' }, hashTx);
      return s;
    }
    // Imbalan terakumulasi sampai waktu tertentu (dibatasi durasi & cadangan imbalan).
    imbalanStake(s, sekarang) {
      sekarang = sekarang === undefined ? Date.now() : sekarang;
      const berjalan = Math.min(Math.max(sekarang - s.mulai, 0), s.durasiHari * HARI_MS);
      const penuh = Math.floor(s.jumlah * s.aprPersen / 100 * (berjalan / (365 * HARI_MS)));
      return Math.min(penuh, this.cadanganImbalan);
    }
    // Buka staking. Sebelum jatuh tempo: pokok kembali, imbalan hangus.
    // Sesudah jatuh tempo: pokok + imbalan dari cadangan alokasi (bukan cetak baru).
    unstake(stakeId, sekarang) {
      sekarang = sekarang === undefined ? Date.now() : sekarang;
      const s = this.stakes.find(x => x.id === stakeId);
      if (!s) throw new Error('STAKE_TIDAK_DITEMUKAN');
      if (s.status !== 'terkunci') throw new Error('STAKE_SUDAH_DIBUKA');
      const a = this.akun.get(s.alamat);
      const matang = sekarang >= s.jatuhTempo;
      const imbalan = matang ? this.imbalanStake(s, sekarang) : 0;
      this.cadanganImbalan -= imbalan;
      a.saldo += s.jumlah + imbalan;
      s.status = 'selesai';
      s.imbalanDibayar = imbalan;
      s.selesaiPada = sekarang;
      const hashTx = this._hashTeks('UNSTAKE|' + s.id + '|' + s.jumlah + '|' + imbalan);
      this.belumCheckpoint.push(hashTx);
      this._catatBlok('unstake', { ke: s.alamat, stakeId: s.id, jumlah: s.jumlah, imbalan, matang, hashTx: hex(hashTx), status: 'menunggu' }, hashTx);
      return { pokok: s.jumlah, imbalan, matang };
    }
    totalTerkunci() {
      return this.stakes.filter(s => s.status === 'terkunci').reduce((t, s) => t + s.jumlah, 0);
    }
    stakesAlamat(alamat) { return this.stakes.filter(s => s.alamat === alamat); }

    // ---------- Statistik & riwayat ----------
    statistik() {
      return {
        tinggiBlok: this.blok.length,
        totalTransaksi: this.blok.filter(b => ['transfer', 'swap', 'stake', 'unstake', 'kontrak-deploy', 'kontrak-panggil', 'kontrak-revert'].includes(b.jenis)).length,
        beredar: this.beredar,
        sisaSuplai: this.sisaSuplai(),
        terkunciStaking: this.totalTerkunci(),
        cadanganImbalan: this.cadanganImbalan,
        cadanganPoolOrk: this.pool ? this.pool.cadanganOrk : 0,
        cadanganPoolT: this.pool ? this.pool.cadanganT : 0,
        hargaOrk: this.hargaPool(),
        jumlahDompet: this.akun.size,
        jumlahKontrak: this.kontrak ? this.kontrak.size : 0,
        totalPanggilanKontrak: this.totalPanggilanKontrak || 0,
        menungguCheckpoint: this.belumCheckpoint.length
      };
    }
    riwayatAlamat(alamat) {
      return this.blok.filter(b => b.dari === alamat || b.ke === alamat);
    }

    akarMerkle(hashes) {
      let lapis = hashes.slice();
      while (lapis.length > 1) {
        const berikut = [];
        for (let i = 0; i < lapis.length; i += 2) {
          const a = lapis[i], b = lapis[i + 1] || a;
          const g = new Uint8Array(64); g.set(a); g.set(b, 32);
          berikut.push(sha256(g));
        }
        lapis = berikut;
      }
      return lapis[0];
    }

    // Satu tanda tangan Dilithium mengesahkan semua transaksi yang menunggu.
    checkpoint(dompet) {
      if (!this.belumCheckpoint.length) throw new Error('TIDAK_ADA_TX_MENUNGGU');
      const akar = this.akarMerkle(this.belumCheckpoint);
      const pesan = new TextEncoder().encode('CHECKPOINT|' + dompet.alamat + '|' + hex(akar) + '|' + this.belumCheckpoint.length);
      const sig = ml_dsa44.sign(pesan, dompet.dqSk);
      const jumlahTx = this.belumCheckpoint.length;
      this.blok.forEach(b => { if (b.status === 'menunggu') b.status = 'final'; });
      this.belumCheckpoint = [];
      this._catatBlok('checkpoint', { oleh: dompet.alamat, jumlahTx, byte: sig.length }, sha256(sig));
      return { pesan, sig, jumlahTx, akar: hex(akar) };
    }
    verifikasiCheckpoint(cp, dqPk) { return ml_dsa44.verify(cp.sig, cp.pesan, dqPk); }

    ekspor() {
      return JSON.stringify({
        beredar: this.beredar, beredarT: this.beredarT, hashTerakhir: hex(this.hashTerakhir),
        akun: [...this.akun.entries()].map(([alamat, a]) => [alamat, { saldo: a.saldo, saldoT: a.saldoT || 0, nonce: a.nonce, edPk: hex(a.edPk), dqPk: hex(a.dqPk) }]),
        blok: this.blok, pool: this.pool, riwayatHarga: this.riwayatHarga,
        stakes: this.stakes, idStakeBerikut: this.idStakeBerikut,
        cadanganImbalan: this.cadanganImbalan, faucetTerakhir: this.faucetTerakhir,
        kontrak: this.kontrak ? [...this.kontrak.entries()] : [],
        idKontrakBerikut: this.idKontrakBerikut || 1,
        totalPanggilanKontrak: this.totalPanggilanKontrak || 0,
        belumCheckpoint: this.belumCheckpoint.map(hex)
      });
    }
    static impor(json) {
      const d = JSON.parse(json);
      const l = new Ledger();
      l.beredar = d.beredar;
      l.beredarT = d.beredarT || 0;
      l.hashTerakhir = dariHex(d.hashTerakhir);
      d.akun.forEach(([alamat, a]) => l.akun.set(alamat, { saldo: a.saldo, saldoT: a.saldoT || 0, nonce: a.nonce, edPk: dariHex(a.edPk), dqPk: dariHex(a.dqPk) }));
      l.blok = d.blok;
      l.pool = d.pool || null;
      l.riwayatHarga = d.riwayatHarga || [];
      l.stakes = d.stakes || [];
      l.idStakeBerikut = d.idStakeBerikut || (l.stakes.length + 1);
      l.cadanganImbalan = d.cadanganImbalan || 0;
      l.faucetTerakhir = d.faucetTerakhir || {};
      l.kontrak = new Map(d.kontrak || []);
      l.idKontrakBerikut = d.idKontrakBerikut || 1;
      l.totalPanggilanKontrak = d.totalPanggilanKontrak || 0;
      l.belumCheckpoint = (d.belumCheckpoint || []).map(dariHex);
      return l;
    }
  }

  global.DQCore = {
    NAMA_COIN, SIMBOL, SIMBOL_PASANGAN, SUPLAI_MAKSIMUM, SUPLAI_T_MAKSIMUM,
    FAUCET_JUMLAH, FAUCET_JEDA_MS, APR_STAKING,
    hex, dariHex, alamatDariPk, alamatValid, buatDompet, dompetDariSeed, Ledger
  };
})(typeof window !== 'undefined' ? window : globalThis);
