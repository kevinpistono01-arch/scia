// Archivio locale (IndexedDB): giri e tratti restano sul dispositivo
let db;
const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
export const STORES = ['trips', 'tracks', 'segs', 'runs', 'vehs', 'live', 'cells'];
export async function open() {
  const r = indexedDB.open('scia', 2);
  r.onupgradeneeded = () => STORES.filter(s => !r.result.objectStoreNames.contains(s)).forEach(s => r.result.createObjectStore(s, { keyPath: 'id' }));
  db = await req(r); db.onversionchange = () => db.close();
}
const tx = (s, m = 'readonly') => db.transaction(s, m).objectStore(s);
export const all = s => req(tx(s).getAll());
export const get = (s, id) => req(tx(s).get(id));
export function write(ops) { // ops: [store, 'put'|'delete'|'clear', valore] in un'unica transazione
  return new Promise((ok, no) => {
    const t = db.transaction([...new Set(ops.map(o => o[0]))], 'readwrite');
    for (const [s, k, x] of ops) k === 'clear' ? t.objectStore(s).clear() : t.objectStore(s)[k](x);
    t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error);
  });
}
export const put = (s, x) => write([[s, 'put', x]]);
