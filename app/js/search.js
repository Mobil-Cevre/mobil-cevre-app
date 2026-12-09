// Tam metin arama (MiniSearch). Türkçe karakter toleranslı: ç=c, ğ=g, ı=i, ö=o, ş=s, ü=u.
import MiniSearch from '../vendor/minisearch/index.js';

const MAP = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };

// Karakter sayısını koruyan normalleştirme (vurgulama için konumlar eşleşir)
export function norm(s) {
  let out = '';
  for (const ch of s) {
    let c = ch.toLocaleLowerCase('tr');
    if (c.length !== 1) c = ch.toLowerCase().length === 1 ? ch.toLowerCase() : ch;
    out += MAP[c] || (c.length === 1 ? c : ch);
  }
  return out;
}

const TOKEN_RE = /[\p{L}\p{N}]+(?:[.,/][\p{N}]+)*/gu;
const tokenize = (s) => s.match(TOKEN_RE) || [];

let ms = null;
const docChunks = new Map(); // docId -> [chunkId]

function newIndex() {
  return new MiniSearch({
    fields: ['title', 'text'],
    storeFields: ['docId', 'page', 'title'],
    tokenize,
    processTerm: (t) => {
      const n = norm(t);
      return n.length < 2 && !/\d/.test(n) ? null : n;
    },
    searchOptions: {
      // Türkçe ünsüz yumuşaması: "çöplük" -> "çöplüğü", "kitap" -> "kitabı".
      // Sorgu terimi k/p/t/ç ile bitiyorsa son harfi atıp önek araması yapılır.
      processTerm: (t) => {
        let n = norm(t);
        if (n.length < 2 && !/\d/.test(n)) return null;
        if (n.length >= 5 && /[kptc]$/.test(n)) n = n.slice(0, -1);
        return n;
      },
      boost: { title: 2 },
      prefix: (t) => t.length >= 3,
      fuzzy: (t) => (t.length > 5 ? 0.15 : 0),
      combineWith: 'AND',
    },
  });
}

function chunksOf(doc) {
  const out = [];
  for (const p of doc.pages || []) {
    const paras = p.text.split(/\n\s*\n|\n(?=(?:MADDE|Madde|madde)\s+\d)/);
    let buf = '';
    let i = 0;
    const flush = () => {
      if (buf.trim()) out.push({ id: `${doc.id}:${p.n}:${i++}`, docId: doc.id, page: p.n, title: doc.title, text: buf.trim() });
      buf = '';
    };
    for (const para of paras) {
      if (buf.length + para.length > 700) flush();
      buf += para + '\n';
    }
    flush();
  }
  return out;
}

export function buildIndex(docs) {
  ms = newIndex();
  docChunks.clear();
  for (const d of docs) addDoc(d);
}

export function addDoc(doc) {
  if (!ms) ms = newIndex();
  removeDoc(doc.id);
  if (!doc.pages || !doc.pages.length) return;
  const ch = chunksOf(doc);
  ms.addAll(ch);
  docChunks.set(doc.id, ch.map((c) => c.id));
  // Metni ayrıca sakla (snippet için)
  for (const c of ch) chunkText.set(c.id, c.text);
}

const chunkText = new Map();

export function removeDoc(id) {
  const ids = docChunks.get(id);
  if (ids && ms) {
    for (const cid of ids) {
      ms.discard(cid);
      chunkText.delete(cid);
    }
  }
  docChunks.delete(id);
}

/**
 * Arama. "tırnak içindeki ifade" tam ifade olarak aranır.
 * filter: { category, docId }
 * Dönen: [{ docId, page, title, snippet(html), score }]
 */
export function search(query, { docFilter = null, limit = 60 } = {}) {
  if (!ms || !query.trim()) return [];
  const phrases = [...query.matchAll(/"([^"]+)"/g)].map((m) => norm(m[1]).trim()).filter(Boolean);
  const words = query.replace(/"[^"]*"/g, ' ');
  const q = (words + ' ' + phrases.join(' ')).trim();
  let res = ms.search(q, { filter: docFilter ? (r) => docFilter(r.docId) : undefined });
  if (phrases.length) {
    res = res.filter((r) => {
      const t = norm(chunkText.get(r.id) || '').replace(/\s+/g, ' ');
      return phrases.every((p) => t.includes(p.replace(/\s+/g, ' ')));
    });
  }
  const terms = [...new Set([...phrases, ...res.flatMap((r) => r.terms)])];
  return res.slice(0, limit).map((r) => ({
    id: r.id,
    docId: r.docId,
    page: r.page,
    title: r.title,
    score: r.score,
    terms,
    snippet: makeSnippet(chunkText.get(r.id) || '', terms),
  }));
}

export function esc(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// Metin içindeki terimleri bulur: [[başlangıç, bitiş], ...]
export function findRanges(text, terms) {
  const n = norm(text);
  const ranges = [];
  for (const t of terms) {
    if (!t) continue;
    let i = 0;
    while ((i = n.indexOf(t, i)) !== -1) {
      // kelime başında eşleşme (önek araması)
      if (i === 0 || !/[\p{L}\p{N}]/u.test(n[i - 1])) ranges.push([i, i + t.length]);
      i += t.length;
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  return merged;
}

export function highlight(text, terms) {
  const ranges = findRanges(text, terms);
  let out = '';
  let pos = 0;
  for (const [a, b] of ranges) {
    out += esc(text.slice(pos, a)) + '<mark>' + esc(text.slice(a, b)) + '</mark>';
    pos = b;
  }
  return out + esc(text.slice(pos));
}

function makeSnippet(text, terms) {
  const flat = text.replace(/\s+/g, ' ');
  const ranges = findRanges(flat, terms);
  const center = ranges.length ? ranges[0][0] : 0;
  const start = Math.max(0, center - 90);
  const end = Math.min(flat.length, start + 240);
  const piece = flat.slice(start, end);
  return (start > 0 ? '… ' : '') + highlight(piece, terms) + (end < flat.length ? ' …' : '');
}
