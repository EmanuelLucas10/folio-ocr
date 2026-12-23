// Biblioteca guardada no próprio aparelho (IndexedDB).
import JSZip from 'jszip';
let dbp;
const open = () => (dbp ||= new Promise((ok, no) => {
  const r = indexedDB.open('folio-ocr', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('projects', { keyPath: 'id' });
    r.result.createObjectStore('pages', { keyPath: 'id' }).createIndex('pid', 'pid');
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => { dbp = null; no(r.error); };
}));
const run = async (store, mode, fn) => {
  const tx = (await open()).transaction(store, mode), r = fn(tx.objectStore(store));
  return new Promise((ok, no) => { tx.oncomplete = () => ok(r?.result); tx.onabort = tx.onerror = () => no(tx.error || r?.error); });
};
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const subs = new Set();
export const onChange = (f) => { subs.add(f); return () => subs.delete(f); };
const ping = () => subs.forEach((f) => f());

export const projects = async () => (await run('projects', 'readonly', (s) => s.getAll())).sort((a, b) => b.updated - a.updated);
export const project = (id) => run('projects', 'readonly', (s) => s.get(id));
export const page = (id) => run('pages', 'readonly', (s) => s.get(id));
export const pages = async (pid) => (await run('pages', 'readonly', (s) => s.index('pid').getAll(pid))).sort((a, b) => a.pos - b.pos);
export async function saveProject(p) { p.updated = Date.now(); await run('projects', 'readwrite', (s) => s.put(p)); ping(); return p; }
export async function savePage(p) { await run('pages', 'readwrite', (s) => s.put(p)); ping(); return p; }
export async function dropPage(id) { await run('pages', 'readwrite', (s) => s.delete(id)); ping(); }
export async function dropProject(id) {
  for (const p of await pages(id)) await run('pages', 'readwrite', (s) => s.delete(p.id));
  await run('projects', 'readwrite', (s) => s.delete(id));
  ping();
}
export const newProject = (o) => saveProject({ id: uid(), title: '', author: '', kind: 'livro', created: Date.now(), width: 14, math: false, view: 'recriada', ...o });

// Cópia de segurança: um ZIP com os dados e as imagens de um projeto.
export async function backup(id) {
  const z = new JSZip(), pr = await project(id), out = [];
  let n = 0;
  const strip = (v) => {
    if (v instanceof Blob) { const f = `b/${n++}`; z.file(f, v); return { $blob: f, type: v.type }; }
    if (Array.isArray(v)) return v.map(strip);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, strip(x)]));
    return v;
  };
  for (const p of await pages(id)) out.push(strip(p));
  z.file('folio.json', JSON.stringify({ version: 1, project: pr, pages: out }));
  return z.generateAsync({ type: 'blob', compression: 'STORE' });
}
export async function restore(file) {
  let data, z;
  try { z = await JSZip.loadAsync(file); data = JSON.parse(await z.file('folio.json').async('string')); }
  catch { throw new Error('Este arquivo não é uma cópia de segurança do Fólio.'); }
  const fill = async (v) => {
    if (Array.isArray(v)) return Promise.all(v.map(fill));
    if (v && typeof v === 'object') {
      if (v.$blob) return new Blob([await z.file(v.$blob).async('arraybuffer')], { type: v.type });
      return Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await fill(x)])));
    }
    return v;
  };
  const pr = await saveProject({ ...data.project, id: uid() });
  for (const p of data.pages) await savePage({ ...(await fill(p)), id: uid(), pid: pr.id });
  return pr;
}
