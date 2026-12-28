/**
 * db.js: Auth & sinkronisasi DompetKu (server SQLite sendiri).
 * Isi API_URL dengan alamat HTTPS server. JANGAN taruh X-API-Key admin di sini.
 */
(function () {
const API_URL = 'https://desktop-5vudehr.tailc29ebc.ts.net';

const AUTH_KEY = 'dompetku_db_auth_v1';   // token per userId
const META_KEY = 'dompetku_db_meta_v1';   // { userId: { rev, syncedAt } }
const USERS_KEY = 'dompetku_local_users_v1';
const stateKey = id => 'dompetku_state_v3_' + id;
const FIELDS = ['wallets', 'transfers', 'categories', 'transactions', 'debts', 'budgets', 'recurring', 'settings', 'updatedAt'];

const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
const put = (k, id, v) => write(k, { ...read(k), [id]: v });
const get = (k, id) => (read(k) || {})[id];

async function call(path, body, token) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15000);
    try {
        const res = await fetch(API_URL.replace(/\/+$/, '') + '/api/dompetku/' + path, {
            method: body ? 'POST' : 'GET',
            headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
            body: body ? JSON.stringify(body) : undefined,
            signal: ctl.signal
        });
        const data = await res.json().catch(() => null);
        return { ok: res.ok && !!data, status: res.status, data };
    } finally { clearTimeout(timer); }
}
const message = (d, fallback) => (d && d.error) || fallback;
const token = userId => get(AUTH_KEY, userId);

async function auth(path, body) {
    const r = await call(path, body);
    if (!r.ok) return { ok: false, status: r.status, error: message(r.data, 'Server tidak merespons dengan benar.') };
    put(AUTH_KEY, r.data.userId, r.data.token);
    return { ok: true, userId: r.data.userId, name: r.data.name };
}

// Antrean: satu operasi sinkron pada satu waktu.
let queue = Promise.resolve();
const inOrder = fn => (queue = queue.then(fn, fn));

async function push(userId, state) {
    const t = await token(userId);
    if (!t) return { ok: false, error: 'Sesi cloud tidak ada. Keluar lalu masuk lagi saat online.' };
    const data = {};
    FIELDS.forEach(f => { if (state[f] !== undefined) data[f] = state[f]; });
    data.updatedAt = data.updatedAt || new Date().toISOString();
    const base = (get(META_KEY, userId) || {}).rev || 0;
    const r = await call('data', { data, baseRev: base }, t);
    if (!r.ok) return { ok: false, error: message(r.data, 'Gagal sinkron (' + r.status + ').') };
    if (!r.data.ok) return { ok: false, error: 'Data cloud lebih baru. Keluar lalu masuk lagi untuk memuatnya.' };
    put(META_KEY, userId, { rev: r.data.rev, syncedAt: data.updatedAt });
    return { ok: true };
}

async function pull(userId) {
    const t = await token(userId);
    if (!t) return null;
    const r = await call('data', null, t);
    if (!r.ok) return null;
    const local = read(stateKey(userId));
    const row = r.data.data && { ...r.data.data, rev: r.data.rev };
    if (!row) {                                   // cloud masih kosong
        if (local) await push(userId, local);
        return null;                              // aplikasi memakai data lokal
    }
    const meta = get(META_KEY, userId);
    const dirty = local && (!meta || local.updatedAt !== meta.syncedAt);
    if (dirty && meta && meta.rev === row.rev) {  // hanya perangkat ini yang berubah
        await push(userId, local);
        return local;
    }
    // Keduanya berubah: cloud dipakai, data lokal disalin dulu agar tidak hilang.
    if (dirty && !write('dompetku_conflict_' + userId + '_' + Date.now(), local)) return local;
    const state = {};
    FIELDS.forEach(f => { if (row[f] !== undefined) state[f] = row[f]; });
    put(META_KEY, userId, { rev: row.rev, syncedAt: state.updatedAt });
    return state;
}

// Sinkron dua arah: kirim perubahan HP, ambil perubahan dari server.
async function sync(userId) {
    const t = await token(userId);
    if (!t) return { ok: false, needLogin: true };
    const r = await call('data', null, t);
    if (r.status === 401) return { ok: false, needLogin: true };
    if (!r.ok) return { ok: false, error: message(r.data, 'Gagal sinkron (' + r.status + ').') };

    // Dibaca setelah respons server, supaya ketikan terbaru ikut terhitung.
    const local = read(stateKey(userId));
    const meta = get(META_KEY, userId);
    const dirty = !!local && (!meta || local.updatedAt !== meta.syncedAt);
    const done = extra => {
        const now = read(stateKey(userId)), m = get(META_KEY, userId);
        return { ok: true, pending: !!now && (!m || now.updatedAt !== m.syncedAt), ...extra };
    };
    const send = async () => { const p = await push(userId, local); return p.ok ? done() : p; };
    const cloud = r.data.data, rev = r.data.rev;

    if (!cloud) {
        put(META_KEY, userId, { rev: 0, syncedAt: null });
        return local ? send() : done();
    }
    if (local && meta && meta.rev === rev) return dirty ? send() : done();
    if (local && local.updatedAt === cloud.updatedAt) {   // sudah sama
        put(META_KEY, userId, { rev, syncedAt: local.updatedAt });
        return done();
    }
    // Server lebih baru. Perubahan HP yang belum terkirim disalin dulu.
    if (dirty && !write('dompetku_conflict_' + userId + '_' + Date.now(), local)) return { ok: false, error: 'Penyimpanan HP penuh.' };
    const state = {};
    FIELDS.forEach(f => { if (cloud[f] !== undefined) state[f] = cloud[f]; });
    if (!write(stateKey(userId), state)) return { ok: false, error: 'Penyimpanan HP penuh.' };
    put(META_KEY, userId, { rev, syncedAt: state.updatedAt });
    return done({ changed: true, conflict: dirty });
}

// Akun yang dibuat saat offline: daftarkan ke cloud pada login online pertama.
async function registerOfflineAccount(email, password) {
    const u = get(USERS_KEY, email);
    if (!u || !u.pendingRegister || !window.crypto || !crypto.subtle) return null;
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('dompetku:' + password));
    const hash = Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
    if (hash !== u.pwHash) return null;
    const r = await window.DompetKuDB.signUp(email, password, u.name);
    if (!r.ok || !get(AUTH_KEY, r.userId)) return null;
    const old = read(stateKey(u.userId));
    if (old && !write(stateKey(r.userId), old)) return null;   // salin, data lama tidak dihapus
    return { ok: true, userId: r.userId, name: u.name };
}

window.DompetKuDB = {
    isConfigured() {
        return /^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)[:/])/.test(API_URL) && !API_URL.includes('ALAMAT-SERVER');
    },
    async signUp(email, password, name) {
        if (!this.isConfigured()) return { ok: false };
        try {
            const r = await auth('register', { email, password, name });
            // Server mati/error: tanpa `error` agar aplikasi lanjut membuat akun offline.
            return r.ok || (r.status >= 400 && r.status < 500 && r.status !== 404) ? r : { ok: false };
        } catch (e) { return { ok: false }; }
    },
    async signIn(email, password) {
        if (!this.isConfigured()) return { ok: false };
        try {
            const r = await auth('login', { email, password });
            if (r.ok) return r;
            return (r.status === 401 && await registerOfflineAccount(email, password)) || r;
        } catch (e) { return { ok: false }; }
    },
    async pushBackup(userId, stateObj) {
        if (!this.isConfigured()) return { ok: false, error: 'Database belum dikonfigurasi.' };
        const snapshot = JSON.parse(JSON.stringify(stateObj));
        return inOrder(() => push(userId, snapshot)).catch(() => ({ ok: false, error: 'Jaringan bermasalah.' }));
    },
    async sync(userId) {
        if (!this.isConfigured()) return { ok: false, error: 'Database belum dikonfigurasi.' };
        return inOrder(() => sync(userId)).catch(() => ({ ok: false, error: 'Server tidak bisa dihubungi.' }));
    },
    async pullBackup(userId) {
        if (!this.isConfigured()) return null;
        return inOrder(() => pull(userId)).catch(() => null);
    }
};
})();
