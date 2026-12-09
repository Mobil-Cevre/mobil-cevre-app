// IndexedDB: tüm veriler sadece telefonda saklanır.
// docs  : belge bilgisi + sayfa metinleri
// files : orijinal dosya (Blob)
// meta  : ayarlar, son açılanlar vb.

const DB_NAME = 'cevre-muh';
const DB_VER = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, DB_VER);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('docs')) db.createObjectStore('docs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbp;
}

function req2p(r) {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function store(name, mode = 'readonly') {
  const db = await open();
  return db.transaction(name, mode).objectStore(name);
}

export const db = {
  async allDocs() {
    return req2p((await store('docs')).getAll());
  },
  async getDoc(id) {
    return req2p((await store('docs')).get(id));
  },
  async putDoc(doc) {
    return req2p((await store('docs', 'readwrite')).put(doc));
  },
  async deleteDoc(id) {
    await req2p((await store('docs', 'readwrite')).delete(id));
    await req2p((await store('files', 'readwrite')).delete(id));
  },
  async putFile(id, blob) {
    return req2p((await store('files', 'readwrite')).put({ id, blob }));
  },
  async getFile(id) {
    const r = await req2p((await store('files')).get(id));
    return r ? r.blob : null;
  },
  async getMeta(key, def = null) {
    const r = await req2p((await store('meta')).get(key));
    return r ? r.value : def;
  },
  async allMeta() {
    return req2p((await store('meta')).getAll());
  },
  async allFileIds() {
    return req2p((await store('files')).getAllKeys());
  },
  async clearAll() {
    for (const n of ['docs', 'files', 'meta']) await req2p((await store(n, 'readwrite')).clear());
  },
  async setMeta(key, value) {
    return req2p((await store('meta', 'readwrite')).put({ key, value }));
  },
};

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
