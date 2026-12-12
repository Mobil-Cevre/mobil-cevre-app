import { db, uid } from './db.js';
import { processDoc, kindOf, openPdf, renderPdfPage } from './extract.js';
import { viewCalcList, viewCalc } from './calcview.js';
import { fetchUpdates, homeBanner, viewUpdates, docUpdates } from './updates.js';
import { viewTables, viewTable, loadTables, searchTables } from './tables.js';
import { viewAssistant, receiveShared } from './assistant.js';
import { backupCard } from './backup.js';
import { buildIndex, addDoc, removeDoc, search, highlight, esc, norm, findRanges } from './search.js';

export const CATEGORIES = [
  { id: 'icmesuyu', name: 'İçme Suyu', ic: '💧' },
  { id: 'kanalizasyon', name: 'Kanalizasyon', ic: '🚽' },
  { id: 'yagmursuyu', name: 'Yağmursuyu', ic: '🌧️' },
  { id: 'atiksu', name: 'Atıksu Arıtma', ic: '🏭' },
  { id: 'katiatik', name: 'Katı Atık', ic: '🗑️' },
  { id: 'genel', name: 'Genel / Çevre', ic: '🌿' },
  { id: 'diger', name: 'Diğer', ic: '📁' },
];
export const TYPES = ['Kanun', 'Yönetmelik', 'Tebliğ', 'Genelge', 'Şartname', 'Standart', 'Kitap / Not', 'Diğer'];
const KIND_IC = { pdf: '📕', docx: '📘', text: '📄', image: '🖼️' };

const $ = (s, el = document) => el.querySelector(s);
const view = $('#view');
let docs = []; // metinsiz özet (sayfalar hariç) bellekte
const cat = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 1];

// ---------------- yardımcılar ----------------
function toast(msg, ms = 2500) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), ms);
}
function setTitle(t, back = false) {
  $('#pageTitle').textContent = t;
  $('#backBtn').hidden = !back;
}
function fmtSize(b) {
  if (b > 1e6) return (b / 1e6).toFixed(1) + ' MB';
  return Math.max(1, Math.round(b / 1e3)) + ' KB';
}
function fmtDate(ts) {
  return new Date(ts).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
function summary(d) {
  const { pages, ...rest } = d;
  return rest;
}
function parseHash() {
  const h = location.hash.slice(1) || '/';
  const [path, qs] = h.split('?');
  return { parts: path.split('/').filter(Boolean), q: new URLSearchParams(qs || '') };
}
function go(h) {
  location.hash = h;
}

// ---------------- işlem kuyruğu (metin çıkarma / OCR) ----------------
const queue = [];
let running = false;
function enqueue(id) {
  if (!queue.includes(id)) queue.push(id);
  runQueue();
}
async function runQueue() {
  if (running) return;
  running = true;
  const bar = $('#jobBar');
  try {
    while (queue.length) {
      const id = queue[0];
      const doc = await db.getDoc(id);
      const blob = doc && (await db.getFile(id));
      if (!doc || !blob) {
        queue.shift();
        continue;
      }
      bar.hidden = false;
      const left = queue.length > 1 ? ` (+${queue.length - 1} sırada)` : '';
      try {
        await processDoc(doc, blob, {
          onProgress: (msg, f) => {
            $('#jobText').textContent = `${doc.title}: ${msg}${left}`;
            $('#jobProg').style.width = Math.round(f * 100) + '%';
          },
          onSave: async (d) => {
            await db.putDoc(d);
          },
        });
        doc.error = null;
      } catch (e) {
        console.error(e);
        doc.status = 'error';
        doc.error = String(e.message || e);
        await db.putDoc(doc);
        toast('Hata: ' + doc.title);
      }
      addDoc(doc);
      updateCache(doc);
      queue.shift();
      if (doc.status === 'ready') toast(`✓ ${doc.title} hazır${doc.ocrPages ? ` (${doc.ocrPages} sayfa OCR)` : ''}`);
      refreshIfVisible();
    }
  } finally {
    running = false;
    bar.hidden = true;
  }
}
function updateCache(doc) {
  const i = docs.findIndex((d) => d.id === doc.id);
  const s = summary(doc);
  if (i >= 0) docs[i] = s;
  else docs.push(s);
}
function refreshIfVisible() {
  const { parts } = parseHash();
  if (!parts.length || parts[0] === 'kutuphane') route();
}

// ---------------- dosya ekleme ----------------
async function addFiles(files, { category, type }) {
  let n = 0;
  for (const f of files) {
    const kind = kindOf(f);
    if (!kind) {
      toast('Desteklenmeyen dosya: ' + f.name);
      continue;
    }
    const id = uid();
    const doc = {
      id,
      title: f.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' '),
      fileName: f.name,
      mime: f.type,
      kind,
      size: f.size,
      category,
      type,
      addedAt: Date.now(),
      status: 'processing',
      pages: [],
      fav: false,
      note: '',
    };
    await db.putFile(id, f);
    await db.putDoc(doc);
    updateCache(doc);
    enqueue(id);
    n++;
  }
  if (n) toast(`${n} dosya eklendi, işleniyor…`);
  route();
}

function uploadDialog(files) {
  const dlg = document.createElement('dialog');
  const curCat = parseHash().q.get('k') || 'genel';
  dlg.innerHTML = `
    <h3 style="margin-top:0">${files.length} dosya ekleniyor</h3>
    <p class="muted small">${[...files].map((f) => esc(f.name)).join('<br>')}</p>
    <label class="f">Konu
      <select name="cat">${CATEGORIES.map((c) => `<option value="${c.id}" ${c.id === curCat ? 'selected' : ''}>${c.ic} ${c.name}</option>`).join('')}</select>
    </label>
    <label class="f">Tür
      <select name="type">${TYPES.map((t) => `<option ${t === 'Yönetmelik' ? 'selected' : ''}>${t}</option>`).join('')}</select>
    </label>
    <p class="muted small">Taranmış sayfalar otomatik olarak OCR ile okunur. Bu, sayfa başına birkaç saniye sürebilir.</p>
    <div class="row" style="justify-content:flex-end">
      <button class="btn" value="cancel">Vazgeç</button>
      <button class="btn primary" value="ok">Ekle</button>
    </div>`;
  document.body.appendChild(dlg);
  dlg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.value === 'ok') addFiles(files, { category: dlg.querySelector('[name=cat]').value, type: dlg.querySelector('[name=type]').value });
    dlg.close();
    dlg.remove();
  });
  dlg.showModal();
}

$('#fileInput').addEventListener('change', (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (files.length) uploadDialog(files);
});
function pickFiles() {
  $('#fileInput').click();
}

// ---------------- görünümler ----------------
function docItem(d, extra = '') {
  const c = cat(d.category);
  const st =
    d.status === 'processing'
      ? '<span class="badge warn">işleniyor…</span>'
      : d.status === 'error'
        ? '<span class="badge warn">hata</span>'
        : '';
  return `<li class="item" data-doc="${d.id}">
    <div class="ic">${KIND_IC[d.kind] || '📄'}</div>
    <div class="body">
      <div class="t">${d.fav ? '⭐ ' : ''}${esc(d.title)}</div>
      <div class="s">${st}<span class="badge">${c.ic} ${c.name}</span>${esc(d.type || '')} · ${d.pageCount || 0} sf · ${fmtSize(d.size || 0)}${d.ocrPages ? ` · ${d.ocrPages} sf OCR` : ''}</div>
      ${extra}
    </div></li>`;
}
function bindDocClicks(root) {
  root.querySelectorAll('[data-doc]').forEach((el) =>
    el.addEventListener('click', () => go(`#/belge/${el.dataset.doc}${el.dataset.page ? `?p=${el.dataset.page}&q=${encodeURIComponent(el.dataset.q || '')}` : ''}`))
  );
}

async function viewHome() {
  setTitle('Çevre Mühendisliği');
  const recent = await db.getMeta('recent', []);
  const favs = docs.filter((d) => d.fav);
  const rec = recent.map((id) => docs.find((d) => d.id === id)).filter(Boolean).slice(0, 5);
  view.innerHTML = `
    <form class="searchbox" id="homeSearch"><input type="search" name="q" placeholder="Tüm mevzuatta ara… (ör. deşarj KOİ)" autocomplete="off" enterkeyhint="search"></form>
    <div id="updates"></div>
    <div class="grid2" style="margin-bottom:12px">
      ${CATEGORIES.slice(0, 6).map((c) => `<a class="tile" href="#/kutuphane?k=${c.id}"><span>${c.ic}</span>${c.name}<div class="muted small">${docs.filter((d) => d.category === c.id).length} belge</div></a>`).join('')}
    </div>
    ${favs.length ? `<div class="card listcard"><h3 style="padding:12px 12px 0">⭐ Favoriler</h3><ul class="list">${favs.map((d) => docItem(d)).join('')}</ul></div>` : ''}
    ${rec.length ? `<div class="card listcard"><h3 style="padding:12px 12px 0">🕘 Son açılanlar</h3><ul class="list">${rec.map((d) => docItem(d)).join('')}</ul></div>` : ''}
    ${!docs.length ? `<div class="card empty"><div class="big">📚</div><p>Kütüphanen henüz boş.</p><button class="btn primary" id="addFirst">＋ Belge yükle</button><p class="muted small">PDF, Word (.docx), TXT veya fotoğraf yükleyebilirsin.</p></div>` : ''}
    <div class="row" style="justify-content:center;margin-top:8px"><a class="btn" href="#/ayarlar">⚙️ Ayarlar ve depolama</a></div>`;
  $('#homeSearch').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = e.target.q.value.trim();
    if (q) go('#/ara?q=' + encodeURIComponent(q));
  });
  $('#addFirst')?.addEventListener('click', pickFiles);
  bindDocClicks(view);
  homeBanner($('#updates'), docs);
}

async function viewSearch(q) {
  const query = q.get('q') || '';
  const k = q.get('k') || '';
  setTitle('Arama', true);
  view.innerHTML = `
    <form class="searchbox" id="sForm"><input type="search" name="q" value="${esc(query)}" placeholder="Ara…" autocomplete="off" enterkeyhint="search"></form>
    <div class="chips">${[{ id: '', name: 'Tümü', ic: '' }, ...CATEGORIES].map((c) => `<button class="chip ${c.id === k ? 'on' : ''}" data-k="${c.id}">${c.ic} ${c.name}</button>`).join('')}</div>
    <p class="muted small">İpucu: tam ifade için tırnak kullan, ör. <b>"tablo 21"</b>. Türkçe karakter gerekmez.</p>
    <div id="results"></div>`;
  const run = () => {
    const t0 = performance.now();
    const allowed = k ? new Set(docs.filter((d) => d.category === k).map((d) => d.id)) : null;
    const res = search(query, { docFilter: allowed ? (id) => allowed.has(id) : null });
    const ms = Math.round(performance.now() - t0);
    const box = $('#results');
    if (!query) return (box.innerHTML = '');
    if (!res.length) {
      box.innerHTML = `<div class="empty"><div class="big">🔎</div>Belgelerde sonuç bulunamadı.</div>`;
      renderTableHits(query);
      return;
    }
    // belgeye göre grupla
    const groups = new Map();
    for (const r of res) {
      if (!groups.has(r.docId)) groups.set(r.docId, []);
      groups.get(r.docId).push(r);
    }
    box.innerHTML =
      `<p class="muted small">${res.length} eşleşme, ${groups.size} belge (${ms} ms)</p>` +
      [...groups.entries()]
        .map(([docId, rs]) => {
          const d = docs.find((x) => x.id === docId) || { title: rs[0].title };
          return `<div class="card listcard"><div style="padding:10px 12px 0"><b>${esc(d.title)}</b> <span class="muted small">${rs.length} yer</span></div><ul class="list">
          ${rs.slice(0, 8).map((r) => `<li class="item" data-doc="${docId}" data-page="${r.page}" data-q="${esc(query)}"><div class="body"><div class="s">Sayfa ${r.page}</div><div class="snip">${r.snippet}</div></div></li>`).join('')}
          </ul></div>`;
        })
        .join('');
    bindDocClicks(box);
    renderTableHits(query);
  };
  const renderTableHits = async (qq) => {
    if (k) return;
    const hits = searchTables(await loadTables(), qq, 8);
    const el = document.createElement('div');
    if (!hits.length) return;
    el.className = 'card listcard';
    el.innerHTML = `<div style="padding:10px 12px 0"><b>📊 Tablolarda</b> <span class="muted small">${hits.length} satır</span></div><ul class="list">${hits
      .map((h) => `<li class="item" data-tr="${esc(h.table.id)}" data-row="${h.row}"><div class="body"><div class="s">${esc(h.table.title)}</div><div class="snip">${highlight(h.table.rows[h.row].filter(Boolean).join(' · '), h.terms)}</div></div></li>`)
      .join('')}</ul>`;
    $('#results').prepend(el);
    el.querySelectorAll('[data-tr]').forEach((li) => li.addEventListener('click', () => go(`#/tablo/${encodeURIComponent(li.dataset.tr)}?row=${li.dataset.row}&q=${encodeURIComponent(qq)}`)));
  };
  run();
  $('#sForm').addEventListener('submit', (e) => {
    e.preventDefault();
    go(`#/ara?q=${encodeURIComponent(e.target.q.value.trim())}${k ? '&k=' + k : ''}`);
  });
  view.querySelectorAll('.chip').forEach((b) =>
    b.addEventListener('click', () => go(`#/ara?q=${encodeURIComponent(query)}${b.dataset.k ? '&k=' + b.dataset.k : ''}`))
  );
}

async function viewLibrary(q) {
  const k = q.get('k') || '';
  setTitle('Kütüphane');
  const list = docs
    .filter((d) => !k || d.category === k)
    .sort((a, b) => (b.fav - a.fav) || a.title.localeCompare(b.title, 'tr'));
  view.innerHTML = `
    <form class="searchbox" id="lSearch"><input type="search" name="q" placeholder="${k ? cat(k).name + ' içinde ara…' : 'Kütüphanede ara…'}" autocomplete="off" enterkeyhint="search"></form>
    <div class="chips">${[{ id: '', name: 'Tümü', ic: '' }, ...CATEGORIES].map((c) => `<a class="chip ${c.id === k ? 'on' : ''}" href="#/kutuphane${c.id ? '?k=' + c.id : ''}">${c.ic} ${c.name} <span class="muted small">${c.id ? docs.filter((d) => d.category === c.id).length : docs.length}</span></a>`).join('')}</div>
    ${list.length ? `<div class="card listcard"><ul class="list">${list.map((d) => docItem(d)).join('')}</ul></div>` : `<div class="empty"><div class="big">📂</div>Bu bölümde belge yok.<br><br><button class="btn primary" id="addHere">＋ Belge yükle</button></div>`}
    <button class="fab" id="fab" aria-label="Belge ekle">＋</button>`;
  $('#fab').addEventListener('click', pickFiles);
  $('#addHere')?.addEventListener('click', pickFiles);
  $('#lSearch').addEventListener('submit', (e) => {
    e.preventDefault();
    const s = e.target.q.value.trim();
    if (s) go(`#/ara?q=${encodeURIComponent(s)}${k ? '&k=' + k : ''}`);
  });
  bindDocClicks(view);
}

async function viewDoc(id, q) {
  const doc = await db.getDoc(id);
  if (!doc) {
    view.innerHTML = '<div class="empty">Belge bulunamadı.</div>';
    return;
  }
  setTitle(doc.title, true);
  // son açılanlar
  const recent = (await db.getMeta('recent', [])).filter((x) => x !== id);
  recent.unshift(id);
  db.setMeta('recent', recent.slice(0, 15));

  const startPage = parseInt(q.get('p') || '0', 10);
  const initialQ = q.get('q') || '';
  const c = cat(doc.category);
  view.innerHTML = `
    <div class="card">
      <div class="row between"><div><span class="badge">${c.ic} ${c.name}</span><span class="badge">${esc(doc.type || '')}</span>
        ${doc.status === 'processing' ? '<span class="badge warn">işleniyor…</span>' : ''}${doc.status === 'error' ? `<span class="badge warn">hata: ${esc(doc.error || '')}</span>` : ''}</div>
        <button class="btn" id="favBtn">${doc.fav ? '⭐' : '☆'}</button></div>
      <div class="muted small" style="margin-top:6px">${esc(doc.fileName)} · ${doc.pageCount || 0} sayfa${doc.ocrPages ? ` (${doc.ocrPages} OCR)` : ''} · eklendi ${fmtDate(doc.addedAt)}</div>
      <details style="margin-top:8px"><summary class="muted small">Düzenle / not / dosya</summary>
        <div style="margin-top:10px">
          <label class="f">Başlık <input name="title" value="${esc(doc.title)}"></label>
          <div class="grid2">
            <label class="f">Konu <select name="category">${CATEGORIES.map((x) => `<option value="${x.id}" ${x.id === doc.category ? 'selected' : ''}>${x.ic} ${x.name}</option>`).join('')}</select></label>
            <label class="f">Tür <select name="type">${TYPES.map((t) => `<option ${t === doc.type ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          </div>
          <label class="f">Not <textarea name="note" rows="3" placeholder="Bu belgeyle ilgili notun…">${esc(doc.note || '')}</textarea></label>
          <div class="row">
            <button class="btn primary" id="saveMeta">Kaydet</button>
            <button class="btn" id="openOrig">📎 Orijinali aç</button>
            ${doc.kind === 'pdf' ? '<button class="btn" id="reocr">🔁 Tüm sayfaları OCR yap</button>' : ''}
            <button class="btn danger" id="delDoc">🗑 Sil</button>
          </div>
        </div>
      </details>
      ${doc.note ? `<p class="small" style="margin:8px 0 0">📝 ${esc(doc.note)}</p>` : ''}
    </div>
    <div id="docUpd"></div>
    <div class="reader-tools">
      <div class="row" style="flex-wrap:nowrap">
        <input type="search" id="inDoc" placeholder="Bu belgede ara…" value="${esc(initialQ)}" enterkeyhint="search">
        <button class="btn" id="prevHit" aria-label="Önceki">↑</button>
        <button class="btn" id="nextHit" aria-label="Sonraki">↓</button>
      </div>
      <div class="muted small" id="hitInfo" style="margin-top:4px"></div>
    </div>
    <div id="pages"></div>`;

  docUpdates(doc).then((u) => {
    if (!u.length) return;
    $('#docUpd').innerHTML = `<a class="card banner" href="#/guncellemeler?tumu=1"><b>⚠️ Resmî Gazete'de bu mevzuatla ilgili ${u.length} yayın</b>
      <div class="small">Son: ${new Date(u[0].tarih + 'T12:00:00').toLocaleDateString('tr-TR')} – ${esc(u[0].baslik)}. Bu belge daha eski tarihli olabilir; güncel metni kontrol et.</div></a>`;
  });

  // sayfalar
  const pagesEl = $('#pages');
  const renderPages = (terms) => {
    pagesEl.innerHTML = (doc.pages || [])
      .map(
        (p) => `<section class="page" id="pg-${p.n}" style="content-visibility:auto;contain-intrinsic-size:auto 600px">
        <div class="ph"><span>${doc.kind === 'pdf' || doc.kind === 'image' ? 'Sayfa' : 'Bölüm'} ${p.n}${p.ocr ? ' · <span class="badge warn">OCR</span>' : ''}</span>
        ${doc.kind === 'pdf' ? `<button class="btn small" data-orig="${p.n}">🖼 Orijinal sayfa</button>` : ''}</div>
        <div class="pt">${p.text ? (terms.length ? highlight(p.text, terms) : esc(p.text)) : '<span class="muted">(Bu sayfada metin yok)</span>'}</div></section>`
      )
      .join('');
    if (!doc.pages?.length) pagesEl.innerHTML = '<div class="empty">Belge henüz işleniyor. Birazdan tekrar aç.</div>';
  };

  let hits = [];
  let cur = -1;
  const doFind = (s, jumpPage = 0) => {
    const terms = s.trim()
      ? [...new Set([...s.matchAll(/"([^"]+)"/g)].map((m) => norm(m[1])).concat(norm(s.replace(/"[^"]*"/g, ' ')).split(/\s+/)).filter((t) => t.length >= 2))]
      : [];
    renderPages(terms);
    hits = [...pagesEl.querySelectorAll('mark')];
    $('#hitInfo').textContent = terms.length ? (hits.length ? `${hits.length} eşleşme` : 'Eşleşme yok') : '';
    cur = -1;
    if (jumpPage) {
      const idx = hits.findIndex((m) => m.closest('.page').id === 'pg-' + jumpPage);
      if (idx >= 0) return step(0, idx);
      document.getElementById('pg-' + jumpPage)?.scrollIntoView();
    } else if (hits.length) step(1);
  };
  const step = (d, abs) => {
    if (!hits.length) return;
    hits[cur]?.classList.remove('cur');
    cur = abs != null ? abs : (cur + d + hits.length) % hits.length;
    const m = hits[cur];
    m.classList.add('cur');
    m.scrollIntoView({ block: 'center' });
    $('#hitInfo').textContent = `${cur + 1} / ${hits.length} eşleşme`;
  };
  doFind(initialQ, startPage);
  $('#inDoc').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      doFind(e.target.value);
    }
  });
  $('#inDoc').addEventListener('search', (e) => doFind(e.target.value));
  $('#nextHit').addEventListener('click', () => step(1));
  $('#prevHit').addEventListener('click', () => step(-1));

  // orijinal sayfa görüntüsü
  let pdfP = null;
  pagesEl.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-orig]');
    if (!b) return;
    const sec = b.closest('.page');
    const old = sec.querySelector('canvas');
    if (old) return old.remove();
    b.disabled = true;
    try {
      pdfP = pdfP || openPdf(await db.getFile(id));
      const canvas = document.createElement('canvas');
      await renderPdfPage(await pdfP, +b.dataset.orig, canvas, Math.min(1600, sec.clientWidth * devicePixelRatio));
      sec.appendChild(canvas);
    } catch (err) {
      toast('Sayfa gösterilemedi');
    }
    b.disabled = false;
  });

  // düzenleme
  $('#favBtn').addEventListener('click', async () => {
    doc.fav = !doc.fav;
    await db.putDoc(doc);
    updateCache(doc);
    $('#favBtn').textContent = doc.fav ? '⭐' : '☆';
  });
  $('#saveMeta').addEventListener('click', async () => {
    doc.title = view.querySelector('[name=title]').value.trim() || doc.title;
    doc.category = view.querySelector('[name=category]').value;
    doc.type = view.querySelector('[name=type]').value;
    doc.note = view.querySelector('[name=note]').value;
    await db.putDoc(doc);
    updateCache(doc);
    addDoc(doc);
    toast('Kaydedildi');
    route();
  });
  $('#openOrig').addEventListener('click', async () => {
    const blob = await db.getFile(id);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.fileName;
    a.target = '_blank';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  });
  $('#reocr')?.addEventListener('click', async () => {
    if (!confirm('Tüm sayfalar OCR ile yeniden okunsun mu? Uzun sürebilir.')) return;
    doc.pages = (doc.pages || []).map((p) => ({ ...p, text: '', ocr: false }));
    doc.status = 'processing';
    await db.putDoc(doc);
    updateCache(doc);
    enqueue(id);
    route();
  });
  $('#delDoc').addEventListener('click', async () => {
    if (!confirm(`"${doc.title}" silinsin mi?`)) return;
    await db.deleteDoc(id);
    removeDoc(id);
    docs = docs.filter((d) => d.id !== id);
    toast('Silindi');
    go('#/kutuphane');
  });
}

async function viewSettings() {
  setTitle('Ayarlar', true);
  let est = {};
  try {
    est = (await navigator.storage?.estimate?.()) || {};
  } catch {}
  const persisted = (await navigator.storage?.persisted?.()) || false;
  const total = docs.reduce((a, d) => a + (d.size || 0), 0);
  view.innerHTML = `
    <div class="card"><h3>💾 Depolama</h3>
      <p class="small">${docs.length} belge, toplam ${fmtSize(total)}.${est.usage ? ` Kullanılan alan: ${fmtSize(est.usage)} / ${fmtSize(est.quota || 0)}` : ''}</p>
      <p class="small">Kalıcı depolama: <b>${persisted ? '✅ açık' : '⚠️ kapalı'}</b>. Açık olduğunda telefon yer açmak için belgelerini silemez.</p>
      ${persisted ? '' : '<button class="btn primary" id="persist">Kalıcı depolamayı iste</button>'}
    </div>
    <div class="card"><h3>🗞 Mevzuat takibi</h3>
      <p class="small">Resmî Gazete her sabah otomatik taranır; takip listesindeki mevzuatta değişiklik olursa ana sayfada uyarı görürsün.</p>
      <a class="btn" href="#/guncellemeler?tumu=1">Güncellemeleri gör</a>
    </div>
    <div class="card"><h3>📲 Uygulama</h3>
      <p class="small">Sürüm: <code id="ver">…</code></p>
      <button class="btn" id="checkUpd">Güncelleme kontrol et</button>
    </div>
    <div class="card" id="bkCard"></div>`;
  backupCard($('#bkCard'), toast);
  $('#persist')?.addEventListener('click', async () => {
    const ok = await navigator.storage.persist();
    toast(ok ? 'Kalıcı depolama açıldı' : 'Tarayıcı izin vermedi. Uygulamayı ana ekrana yükleyince tekrar dene.');
    route();
  });
  const reg = await navigator.serviceWorker?.getRegistration();
  try {
    const t = await (await fetch('sw-manifest.js')).text();
    $('#ver').textContent = (t.match(/APP_VERSION = "([^"]+)"/) || [])[1] || '?';
  } catch {
    $('#ver').textContent = '?';
  }
  $('#checkUpd').addEventListener('click', async () => {
    if (!navigator.onLine) return toast('İnternet yok');
    await reg?.update();
    toast(reg?.waiting || reg?.installing ? 'Yeni sürüm indiriliyor…' : 'Uygulama güncel');
  });
}

function viewSoon(title, phase, items) {
  setTitle(title);
  view.innerHTML = `<div class="soon"><div style="font-size:2.4rem">🚧</div><h3>${title}</h3><p>Bu bölüm <b>${phase}</b>'te eklenecek.</p>
    <ul style="text-align:left;display:inline-block">${items.map((i) => `<li>${i}</li>`).join('')}</ul></div>`;
}

// ---------------- yönlendirme ----------------
async function route() {
  const { parts, q } = parseHash();
  const tab = { '': 'home', ara: 'home', kutuphane: 'lib', belge: 'lib', tablolar: 'tables', tablo: 'tables', hesaplar: 'calc', hesap: 'calc', asistan: 'ai', ayarlar: 'home', guncellemeler: 'home' }[parts[0] || ''];
  document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  switch (parts[0]) {
    case undefined:
      return viewHome();
    case 'ara':
      return viewSearch(q);
    case 'kutuphane':
      return viewLibrary(q);
    case 'belge':
      return viewDoc(parts[1], q);
    case 'ayarlar':
      return viewSettings();
    case 'guncellemeler':
      return viewUpdates(view, setTitle, docs, toast);
    case 'tablolar':
      return viewTables(view, setTitle, q, toast);
    case 'tablo':
      return viewTable(view, setTitle, decodeURIComponent(parts[1] || ''), q, toast);
    case 'hesaplar':
      return viewCalcList(view, setTitle);
    case 'hesap':
      return viewCalc(view, setTitle, parts[1], q, toast);
    case 'asistan':
      return viewAssistant(view, setTitle, q, toast);
    default:
      return viewHome();
  }
}
window.addEventListener('hashchange', () => {
  route();
  window.scrollTo(0, 0);
});
$('#backBtn').addEventListener('click', () => (history.length > 1 ? history.back() : go('#/')));

// ---------------- bağlantı durumu ----------------
function netBadge() {
  const b = $('#netBadge');
  b.textContent = navigator.onLine ? 'çevrimiçi' : 'çevrimdışı';
  b.classList.toggle('off', !navigator.onLine);
}
window.addEventListener('online', () => {
  netBadge();
  fetchUpdates().then(() => !parseHash().parts.length && homeBanner($('#updates'), docs));
});
window.addEventListener('offline', netBadge);

// ---------------- başlangıç ----------------
async function init() {
  netBadge();
  const all = await db.allDocs();
  buildIndex(all.filter((d) => d.pages?.length));
  docs = all.map(summary);
  // Paylaşım hedefi: başka uygulamadan (ör. Claude) paylaşılan metin "./?text=…" ile gelir
  const sp = new URLSearchParams(location.search);
  if (['text', 'title', 'url'].some((k) => sp.has(k))) {
    const got = await receiveShared(sp);
    history.replaceState(null, '', location.pathname + (got ? '#/asistan' : location.hash));
  }
  route();
  fetchUpdates().then(() => !parseHash().parts.length && $('#updates') && homeBanner($('#updates'), docs));
  db.setMeta('aiKey', '').catch(() => {}); // eski sürümden kalan API anahtarını telefondan sil
  // yarım kalan işlemleri sürdür
  for (const d of all) if (d.status === 'processing') enqueue(d.id);

  if ('serviceWorker' in navigator) {
    const hadController = !!navigator.serviceWorker.controller; // ilk kurulumda yeniden yükleme yapma
    // updateViaCache 'none': sw-manifest.js tarayıcı önbelleğinden (GitHub Pages 10 dk) okunmasın,
    // yeni sürüm yayınlanır yayınlanmaz görülsün.
    const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
    // Uygulama arka plandan öne gelince de yeni sürüm var mı bakılır (telefonda uygulama günlerce açık kalabiliyor).
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && navigator.onLine && reg.update().catch(() => {}));
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) {
          toast('Yeni sürüm hazır, yeniden başlatılıyor…', 2000);
          w.postMessage('skipWaiting');
        }
      });
    });
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded || running) return;
      reloaded = true;
      location.reload();
    });
  }
  // Kalıcı depolamayı sessizce iste (yüklü uygulamada genelde onaylanır)
  navigator.storage?.persist?.().catch(() => {});
}
init();
