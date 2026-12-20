// ORKA Agen AI — API key AI luar, KEAMANAN EKSTRA.
// Key hanya disimpan TERENKRIPSI di perangkat pengguna (WebCrypto AES-GCM,
// kunci diturunkan dari PIN/password lokal lewat PBKDF2). Key tidak pernah
// dikirim ke server ORKA, tidak masuk ledger/blockchain, tidak dicatat di
// log/riwayat. Panggilan AI langsung dari browser pengguna ke penyedia resmi.
(function (global) {
  'use strict';

  const KUNCI_SIMPAN = 'dq-agen-apikey-v1';
  const ITERASI = 310000; // PBKDF2-SHA256

  const PENYEDIA = {
    openai:    { nama: 'OpenAI', modelBawaan: 'gpt-4o-mini', endpoint: 'https://api.openai.com/v1/chat/completions' },
    gemini:    { nama: 'Google Gemini', modelBawaan: 'gemini-2.0-flash', endpoint: 'https://generativelanguage.googleapis.com/v1beta/models/' },
    anthropic: { nama: 'Anthropic Claude', modelBawaan: 'claude-3-5-haiku-20241022', endpoint: 'https://api.anthropic.com/v1/messages' },
    custom:    { nama: 'OpenAI-compatible (endpoint sendiri)', modelBawaan: '', endpoint: '' }
  };

  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = buf => { let s = ''; new Uint8Array(buf).forEach(b => s += String.fromCharCode(b)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const kripto = () => {
    if (!global.crypto || !global.crypto.subtle) throw new Error('WEBCRYPTO_TIDAK_ADA');
    return global.crypto.subtle;
  };

  function validasiEndpoint(url) {
    let u;
    try { u = new URL(String(url || '').trim()); } catch (e) { throw new Error('ENDPOINT_TIDAK_VALID'); }
    if (u.protocol !== 'https:') throw new Error('ENDPOINT_HARUS_HTTPS');
    if (u.username || u.password) throw new Error('ENDPOINT_TIDAK_VALID');
    if (u.search) throw new Error('ENDPOINT_TANPA_QUERY'); // key tidak boleh di URL
    return u.toString();
  }

  function normalisasi({ penyedia, model, endpoint }) {
    if (!PENYEDIA[penyedia]) throw new Error('PENYEDIA_TIDAK_VALID');
    model = String(model || '').trim() || PENYEDIA[penyedia].modelBawaan;
    if (!model || model.length > 120 || /[\s<>"']/.test(model)) throw new Error('MODEL_TIDAK_VALID');
    endpoint = penyedia === 'custom' ? validasiEndpoint(endpoint) : PENYEDIA[penyedia].endpoint;
    return { penyedia, model, endpoint };
  }

  async function kunciDariPin(pin, salt) {
    pin = String(pin || '');
    if (pin.length < 6) throw new Error('PIN_TERLALU_PENDEK');
    const bahan = await kripto().importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveKey']);
    return kripto().deriveKey(
      { name: 'PBKDF2', salt, iterations: ITERASI, hash: 'SHA-256' },
      bahan, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  // Simpan key terenkripsi. Mengembalikan metadata aman (tanpa key).
  async function simpanKey(storage, { penyedia, model, endpoint, apiKey, pin }) {
    const cfg = normalisasi({ penyedia, model, endpoint });
    apiKey = String(apiKey || '').trim();
    if (apiKey.length < 8 || apiKey.length > 512 || /\s/.test(apiKey)) throw new Error('APIKEY_TIDAK_VALID');
    const salt = global.crypto.getRandomValues(new Uint8Array(16));
    const iv = global.crypto.getRandomValues(new Uint8Array(12));
    const kunci = await kunciDariPin(pin, salt);
    // AAD mengikat ciphertext ke penyedia+model+endpoint: tidak bisa ditukar diam-diam.
    const aad = enc.encode(cfg.penyedia + '|' + cfg.model + '|' + cfg.endpoint);
    const cipher = await kripto().encrypt({ name: 'AES-GCM', iv, additionalData: aad }, kunci, enc.encode(apiKey));
    const rekaman = {
      v: 1, penyedia: cfg.penyedia, model: cfg.model,
      endpoint: cfg.penyedia === 'custom' ? cfg.endpoint : undefined,
      petunjuk: '••••' + apiKey.slice(-4), // hanya 4 karakter terakhir
      salt: b64(salt), iv: b64(iv), cipher: b64(cipher), dibuat: Date.now()
    };
    storage.setItem(KUNCI_SIMPAN, JSON.stringify(rekaman));
    return metadata(storage);
  }

  function metadata(storage) {
    try {
      const r = JSON.parse(storage.getItem(KUNCI_SIMPAN) || 'null');
      if (!r || r.v !== 1 || !PENYEDIA[r.penyedia]) return null;
      return { penyedia: r.penyedia, namaPenyedia: PENYEDIA[r.penyedia].nama, model: r.model,
               endpoint: r.endpoint || PENYEDIA[r.penyedia].endpoint, petunjuk: r.petunjuk };
    } catch (e) { return null; }
  }

  // Buka key dengan PIN. Hasil hanya hidup di memori sesi pemanggil.
  async function bukaKey(storage, pin) {
    let r;
    try { r = JSON.parse(storage.getItem(KUNCI_SIMPAN) || 'null'); } catch (e) { r = null; }
    if (!r) throw new Error('APIKEY_BELUM_ADA');
    const cfg = normalisasi(r);
    const kunci = await kunciDariPin(pin, unb64(r.salt));
    const aad = enc.encode(cfg.penyedia + '|' + cfg.model + '|' + cfg.endpoint);
    let polos;
    try {
      polos = await kripto().decrypt({ name: 'AES-GCM', iv: unb64(r.iv), additionalData: aad }, kunci, unb64(r.cipher));
    } catch (e) { throw new Error('PIN_SALAH'); }
    return { penyedia: cfg.penyedia, namaPenyedia: PENYEDIA[cfg.penyedia].nama,
             model: cfg.model, endpoint: cfg.endpoint, apiKey: dec.decode(polos) };
  }

  function hapusKey(storage) { storage.removeItem(KUNCI_SIMPAN); }

  // Buang key dari teks error apa pun sebelum ditampilkan/dicatat.
  function bersihkan(teks, apiKey) {
    let t = String(teks == null ? '' : teks);
    if (apiKey) t = t.split(apiKey).join('[KEY DISEMBUNYIKAN]');
    return t.replace(/(sk-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{8,})/g, '[KEY DISEMBUNYIKAN]').slice(0, 300);
  }

  // Panggil AI langsung dari browser ke penyedia. fetchFn bisa disuntik untuk uji.
  async function panggilAI(sesi, { namaAgen, keahlian, tugas }, fetchFn) {
    const f = fetchFn || global.fetch;
    if (!f) throw new Error('FETCH_TIDAK_ADA');
    const sistem = 'Kamu adalah agen AI "' + namaAgen + '" (' + keahlian + ') di jaringan ORKA. ' +
      'Kerjakan tugas pengguna dengan jelas dan ringkas dalam bahasa yang sama dengan tugasnya.';
    const opsi = { method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' };
    let url, badan;
    if (sesi.penyedia === 'gemini') {
      url = validasiEndpoint(sesi.endpoint + encodeURIComponent(sesi.model) + ':generateContent');
      opsi.headers = { 'Content-Type': 'application/json', 'x-goog-api-key': sesi.apiKey };
      badan = { system_instruction: { parts: [{ text: sistem }] },
                contents: [{ role: 'user', parts: [{ text: tugas }] }] };
    } else if (sesi.penyedia === 'anthropic') {
      url = validasiEndpoint(sesi.endpoint);
      opsi.headers = { 'Content-Type': 'application/json', 'x-api-key': sesi.apiKey,
                       'anthropic-version': '2023-06-01',
                       'anthropic-dangerous-direct-browser-access': 'true' };
      badan = { model: sesi.model, max_tokens: 1024, system: sistem,
                messages: [{ role: 'user', content: tugas }] };
    } else { // openai + custom OpenAI-compatible
      url = validasiEndpoint(sesi.endpoint);
      opsi.headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + sesi.apiKey };
      badan = { model: sesi.model, messages: [
        { role: 'system', content: sistem }, { role: 'user', content: tugas }] };
    }
    opsi.body = JSON.stringify(badan);
    let resp;
    try { resp = await f(url, opsi); }
    catch (e) { throw new Error('AI_TIDAK_TERHUBUNG: ' + bersihkan(e && e.message, sesi.apiKey)); }
    let data = null;
    try { data = await resp.json(); } catch (e) { /* badan bukan JSON */ }
    if (!resp.ok) {
      const pesan = data && ((data.error && (data.error.message || data.error.type)) || data.message);
      throw new Error('AI_GAGAL_' + resp.status + (pesan ? ': ' + bersihkan(pesan, sesi.apiKey) : ''));
    }
    let teks = '';
    if (sesi.penyedia === 'gemini') {
      const parts = data && data.candidates && data.candidates[0] &&
        data.candidates[0].content && data.candidates[0].content.parts;
      teks = (parts || []).map(p => p.text || '').join('');
    } else if (sesi.penyedia === 'anthropic') {
      teks = ((data && data.content) || []).filter(b => b.type === 'text').map(b => b.text).join('');
    } else {
      teks = data && data.choices && data.choices[0] && data.choices[0].message &&
        data.choices[0].message.content || '';
    }
    teks = bersihkan(String(teks || '').trim(), sesi.apiKey);
    if (!teks) throw new Error('AI_JAWABAN_KOSONG');
    return teks.slice(0, 8000);
  }

  global.DQApiKey = { PENYEDIA, KUNCI_SIMPAN, validasiEndpoint, simpanKey, metadata, bukaKey, hapusKey, panggilAI, bersihkan };
})(typeof window !== 'undefined' ? window : globalThis);
