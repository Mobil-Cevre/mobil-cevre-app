// Tablolar: resmî (uygulamayla gelen, data/tables) + kullanıcının eklediği tablolar.
// Tablo biçimi:
// { id, title, group, kind: 'genel'|'limit', source: { mevzuat, tablo, rg, sayfa, not },
//   columns: [..], rows: [[..], ..], notes: [..], builtin: bool, verified: 'YYYY-AA-GG' }
// kind 'limit': 1. sütun parametre adı, 2. sütun birim, sonraki sütunlar limit değerleri.
import { db, uid } from './db.js';
import { esc, norm, highlight } from './search.js';

export const TGROUPS = [
  { id: 'icmesuyu', name: 'İçme Suyu', ic: '💧' },
  { id: 'atiksu', name: 'Atıksu / Deşarj', ic: '🏭' },
  { id: 'kanalizasyon', name: 'Kanalizasyon / Yağmursuyu', ic: '🚽' },
  { id: 'katiatik', name: 'Katı Atık', ic: '🗑️' },
  { id: 'genel', name: 'Genel', ic: '🌿' },
];

let builtinCache = null;
export async function loadTables() {
  if (!builtinCache) {
    try {
      const idx = await (await fetch('data/tables/index.json')).json();
      builtinCache = (
        await Promise.all(
          idx.map(async (f) => {
            const d = await (await fetch('data/tables/' + f)).json();
            // Bir dosyada tek tablo ya da tablo dizisi olabilir (ör. bir yönetmeliğin tüm ek tabloları)
            return (Array.isArray(d) ? d : [d]).map((t) => ({ ...t, builtin: true }));
          })
        )
      ).flat();
    } catch (e) {
      console.warn('Yerleşik tablolar yüklenemedi', e);
      builtinCache = [];
    }
  }
  const user = await db.getMeta('userTables', []);
  return [...builtinCache, ...user];
}

// ---------- yapıştırılan metni ayrıştır ----------
export function parsePasted(text) {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim());
  if (!lines.length) return [];
  // Ayraç: sekme (Excel) > noktalı virgül > virgül (Türkçe ondalık virgülü nedeniyle en son)
  const sep = lines.some((l) => l.includes('\t')) ? '\t' : lines.some((l) => l.includes(';')) ? ';' : lines.every((l) => l.includes(',')) ? ',' : null;
  const rows = lines.map((l) => (sep ? splitLine(l, sep) : [l.trim()]));
  const w = Math.max(...rows.map((r) => r.length));
  return rows.map((r) => [...r, ...Array(w - r.length).fill('')]);
}
function splitLine(line, sep) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (q && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else q = !q;
    } else if (ch === sep && !q) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

// "1.234,5" / "0,6" / "≤ 125" / "6-9" → sayı (aralıklarda üst değer) ya da NaN
export function cellNum(s) {
  if (s == null) return NaN;
  let t = String(s).replace(/\s/g, '').replace(/^[<≤≦]=?/, '').replace(/\*+$/, ''); // "100*": dipnot işareti
  if (/^\d+([.,]\d+)?[-–]\d+([.,]\d+)?$/.test(t)) t = t.split(/[-–]/)[1];
  t = /,/.test(t) ? t.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.') : t;
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}

// Deşarj hesabı parametreleri ve tablodaki olası adları
export const LIMIT_PARAMS = [
  { key: 'KOI', names: ['koi', 'kimyasal oksijen ihtiyaci', 'cod'] },
  { key: 'BOI', names: ['boi5', 'boi', 'biyokimyasal oksijen ihtiyaci', 'bod'] },
  { key: 'AKM', names: ['akm', 'askida katı madde', 'askida kati madde', 'tss'] },
  { key: 'TN', names: ['toplam azot', 'toplam n', 'tn', 'toplam kjeldahl azotu'] },
  { key: 'TP', names: ['toplam fosfor', 'toplam p', 'tp'] },
];
export function matchLimitRows(table, colIdx) {
  const out = {};
  for (const p of LIMIT_PARAMS) {
    const row = table.rows.find((r) => {
      const n = norm(String(r[0] || '')).replace(/[(),₅\[\]]/g, ' ').replace(/\s+/g, ' ').trim();
      return p.names.some((nm) => n === nm || n.startsWith(nm + ' ') || n.startsWith(norm(nm) + ' '));
    });
    if (row) {
      const val = cellNum(row[colIdx]);
      out[p.key] = { label: row[0], unit: row[1], raw: row[colIdx], value: val };
    }
  }
  return out;
}

// ---------- tablolarda arama ----------
export function searchTables(tables, query, limit = 30) {
  const terms = norm(query).split(/\s+/).filter((t) => t.length >= 2);
  if (!terms.length) return [];
  const hits = [];
  for (const t of tables) {
    const head = norm([t.title, t.source?.mevzuat, t.source?.tablo].join(' '));
    t.rows.forEach((r, i) => {
      const line = norm(r.join(' '));
      if (terms.every((x) => line.includes(x) || head.includes(x))) hits.push({ table: t, row: i, terms });
    });
  }
  return hits.slice(0, limit);
}

// ---------- görünümler ----------
const srcLine = (t) =>
  [t.source?.mevzuat, t.source?.tablo, t.source?.rg ? `RG ${t.source.rg}` : '', t.source?.sayfa ? `s. ${t.source.sayfa}` : ''].filter(Boolean).map(esc).join(' · ');

export async function viewTables(view, setTitle, q, toast) {
  setTitle('Tablolar');
  const tables = await loadTables();
  const k = q.get('k') || '';
  const s = q.get('q') || '';
  const list = tables.filter((t) => !k || t.group === k);
  view.innerHTML = `
    <form class="searchbox" id="tSearch"><input type="search" name="q" value="${esc(s)}" placeholder="Tablolarda ara… (ör. KOİ, gıda sanayi)" autocomplete="off" enterkeyhint="search"></form>
    <div class="chips">${[{ id: '', name: 'Tümü', ic: '' }, ...TGROUPS].map((g) => `<a class="chip ${g.id === k ? 'on' : ''}" href="#/tablolar${g.id ? '?k=' + g.id : ''}">${g.ic} ${g.name}</a>`).join('')}</div>
    <div id="tRes"></div>
    ${
      list.length
        ? `<div class="card listcard"><ul class="list">${list
            .map(
              (t) => `<li class="item" data-t="${esc(t.id)}"><div class="ic">${t.kind === 'limit' ? '📏' : '📊'}</div><div class="body">
          <div class="t">${esc(t.title)}</div><div class="s">${t.builtin ? '<span class="badge">resmî</span>' : '<span class="badge warn">kendi tablom</span>'}${srcLine(t)} · ${t.rows.length} satır</div></div></li>`
            )
            .join('')}</ul></div>`
        : `<div class="card empty"><div class="big">📊</div><p>${tables.length ? 'Bu grupta tablo yok.' : 'Henüz tablo yok.'}</p>
          <p class="muted small">Resmî yönetmelik tabloları, mevzuat metinlerinden doğrulanarak eklenecek. Şimdiden Excel'den kopyalayıp kendi tablolarını ekleyebilirsin.</p></div>`
    }
    <button class="btn primary block" id="addT">＋ Kendi tablonu ekle (Excel'den yapıştır)</button>`;
  view.querySelector('#tSearch').addEventListener('submit', (e) => {
    e.preventDefault();
    location.hash = `#/tablolar?q=${encodeURIComponent(e.target.q.value.trim())}${k ? '&k=' + k : ''}`;
  });
  view.querySelectorAll('[data-t]').forEach((el) => el.addEventListener('click', () => (location.hash = '#/tablo/' + encodeURIComponent(el.dataset.t))));
  view.querySelector('#addT').addEventListener('click', () => tableDialog(null, toast));
  if (s) {
    const hits = searchTables(list, s);
    view.querySelector('#tRes').innerHTML = hits.length
      ? `<div class="card listcard"><h3 style="padding:12px 12px 0">🔎 ${hits.length} satır bulundu</h3><ul class="list">${hits
          .map((h) => `<li class="item" data-tr="${esc(h.table.id)}" data-row="${h.row}"><div class="body"><div class="s">${esc(h.table.title)}</div><div class="snip">${highlight(h.table.rows[h.row].filter(Boolean).join(' · '), h.terms)}</div></div></li>`)
          .join('')}</ul></div>`
      : '<p class="muted">Tablolarda sonuç yok.</p>';
    view.querySelectorAll('[data-tr]').forEach((el) =>
      el.addEventListener('click', () => (location.hash = `#/tablo/${encodeURIComponent(el.dataset.tr)}?row=${el.dataset.row}&q=${encodeURIComponent(s)}`))
    );
  }
}

export async function viewTable(view, setTitle, id, q, toast) {
  const tables = await loadTables();
  const t = tables.find((x) => x.id === id);
  if (!t) {
    view.innerHTML = '<div class="empty">Tablo bulunamadı.</div>';
    return;
  }
  setTitle(t.title, true);
  const hiRow = q.has('row') ? +q.get('row') : -1;
  const q0 = q.get('q') || '';
  view.innerHTML = `
    <div class="card">
      <div class="small">${t.builtin ? '<span class="badge">resmî</span>' : '<span class="badge warn">kendi tablom</span>'}${t.kind === 'limit' ? '<span class="badge">limit tablosu</span>' : ''}</div>
      ${srcLine(t) ? `<p class="small" style="margin:8px 0 0">📖 ${srcLine(t)}</p>` : ''}
      ${t.verified ? `<p class="muted small" style="margin:4px 0 0">Kaynakla son karşılaştırma: ${esc(t.verified)}</p>` : ''}
      ${t.source?.not ? `<p class="muted small" style="margin:4px 0 0">${esc(t.source.not)}</p>` : ''}
    </div>
    <div class="reader-tools"><input type="search" id="rowFilter" placeholder="Satırları süz…" value="${esc(q0)}"></div>
    <div class="tablewrap" id="tw"></div>
    ${t.notes?.length ? `<div class="notes" style="margin-top:10px">${t.notes.map((n) => `<p>${esc(n)}</p>`).join('')}</div>` : ''}
    ${t.builtin ? '' : '<div class="row" style="margin-top:12px"><button class="btn" id="editT">✏️ Düzenle</button><button class="btn danger" id="delT">🗑 Sil</button></div>'}`;
  const tw = view.querySelector('#tw');
  const render = (f) => {
    const terms = norm(f).split(/\s+/).filter((x) => x.length >= 2);
    const rows = t.rows.map((r, i) => ({ r, i })).filter(({ r }) => !terms.length || terms.every((x) => norm(r.join(' ')).includes(x)));
    tw.innerHTML = `<table class="dtab"><thead><tr>${t.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows
      .map(({ r, i }) => `<tr id="r${i}" class="${i === hiRow ? 'hi' : ''}">${r.map((c, j) => `<td${j === 0 ? ' class="first"' : ''}>${terms.length ? highlight(String(c), terms) : esc(String(c))}</td>`).join('')}</tr>`)
      .join('')}</tbody></table>${rows.length ? '' : '<p class="muted" style="padding:10px">Eşleşen satır yok.</p>'}`;
  };
  render(q0);
  view.querySelector('#rowFilter').addEventListener('input', (e) => render(e.target.value));
  if (hiRow >= 0) document.getElementById('r' + hiRow)?.scrollIntoView({ block: 'center' });
  view.querySelector('#editT')?.addEventListener('click', () => tableDialog(t, toast));
  view.querySelector('#delT')?.addEventListener('click', async () => {
    if (!confirm(`"${t.title}" silinsin mi?`)) return;
    const u = await db.getMeta('userTables', []);
    await db.setMeta('userTables', u.filter((x) => x.id !== t.id));
    toast('Tablo silindi');
    location.hash = '#/tablolar';
  });
}

function tableDialog(t, toast) {
  const dlg = document.createElement('dialog');
  const pasted = t ? [t.columns, ...t.rows].map((r) => r.join('\t')).join('\n') : '';
  dlg.innerHTML = `
    <h3 style="margin-top:0">${t ? 'Tabloyu düzenle' : 'Kendi tablonu ekle'}</h3>
    <label class="f">Başlık <input name="title" value="${esc(t?.title || '')}" placeholder="ör. Deşarj izni limitlerim – X OSB"></label>
    <div class="grid2">
      <label class="f">Konu <select name="group">${TGROUPS.map((g) => `<option value="${g.id}" ${g.id === (t?.group || 'atiksu') ? 'selected' : ''}>${g.ic} ${g.name}</option>`).join('')}</select></label>
      <label class="f">Tür <select name="kind"><option value="genel">Genel tablo</option><option value="limit" ${t?.kind === 'limit' ? 'selected' : ''}>Limit tablosu</option></select></label>
    </div>
    <label class="f">Kaynak (isteğe bağlı) <input name="src" value="${esc(t?.source?.mevzuat || '')}" placeholder="ör. SKKY Tablo 19.1 / deşarj izni"></label>
    <label class="f">Tablo (Excel'den kopyala-yapıştır; ilk satır başlık)
      <textarea name="data" rows="7" placeholder="Parametre&#9;Birim&#9;2 saatlik&#9;24 saatlik&#10;KOİ&#9;mg/L&#9;…&#9;…">${esc(pasted)}</textarea></label>
    <p class="muted small">Limit tablosunda 1. sütun parametre adı, 2. sütun birim, sonraki sütunlar limit değerleri olmalı. Böylece deşarj kontrolünde kullanılabilir.</p>
    <div id="pv" class="small muted"></div>
    <div class="row" style="justify-content:flex-end">
      <button class="btn" value="cancel">Vazgeç</button>
      <button class="btn primary" value="ok">Kaydet</button>
    </div>`;
  document.body.appendChild(dlg);
  const ta = dlg.querySelector('[name=data]');
  const pv = () => {
    const rows = parsePasted(ta.value);
    dlg.querySelector('#pv').textContent = rows.length ? `${rows.length - 1} satır × ${rows[0].length} sütun algılandı` : '';
  };
  ta.addEventListener('input', pv);
  pv();
  dlg.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.value === 'ok') {
      const rows = parsePasted(ta.value);
      const title = dlg.querySelector('[name=title]').value.trim();
      if (!title || rows.length < 2) return toast('Başlık ve en az bir başlık + bir veri satırı gerekli');
      const rec = {
        id: t?.id || 'u-' + uid(),
        title,
        group: dlg.querySelector('[name=group]').value,
        kind: dlg.querySelector('[name=kind]').value,
        source: { mevzuat: dlg.querySelector('[name=src]').value.trim() },
        columns: rows[0],
        rows: rows.slice(1),
        notes: [],
      };
      const u = await db.getMeta('userTables', []);
      const i = u.findIndex((x) => x.id === rec.id);
      if (i >= 0) u[i] = rec;
      else u.push(rec);
      await db.setMeta('userTables', u);
      toast('Tablo kaydedildi');
      dlg.close();
      dlg.remove();
      location.hash = '#/tablo/' + encodeURIComponent(rec.id);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      return;
    }
    dlg.close();
    dlg.remove();
  });
  dlg.showModal();
}

// Seçim listesi: kaynağa (mevzuat / kendi tablolarım) göre gruplanmış seçenekler
function optGroups(tables) {
  const groups = new Map();
  tables.forEach((t, i) => {
    const g = t.builtin ? t.source?.mevzuat || 'Resmî tablolar' : 'Kendi tablolarım';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(`<option value="${i}">${esc(t.title)}</option>`);
  });
  return [...groups].map(([g, o]) => `<optgroup label="${esc(g)}">${o.join('')}</optgroup>`).join('');
}

// Deşarj hesabı için: limit tablosundan değer seçme diyaloğu. onApply({KOI: 125, ...})
export async function pickLimits(onApply, toast) {
  const tables = (await loadTables()).filter((t) => t.kind === 'limit');
  if (!tables.length) return toast('Henüz limit tablosu yok. Tablolar ekranından ekleyebilirsin.', 3500);
  const dlg = document.createElement('dialog');
  dlg.innerHTML = `
    <h3 style="margin-top:0">📊 Limitleri tablodan al</h3>
    <label class="f">Tablo <select name="t">${optGroups(tables)}</select></label>
    <label class="f">Sütun <select name="c"></select></label>
    <div id="pv"></div>
    <div class="row" style="justify-content:flex-end;margin-top:10px">
      <button class="btn" value="cancel">Vazgeç</button>
      <button class="btn primary" value="ok">Uygula</button>
    </div>`;
  document.body.appendChild(dlg);
  const selT = dlg.querySelector('[name=t]');
  const selC = dlg.querySelector('[name=c]');
  let matched = {};
  const fillCols = () => {
    const t = tables[+selT.value];
    selC.innerHTML = t.columns.map((c, i) => (i >= 2 ? `<option value="${i}">${esc(c)}</option>` : '')).join('');
    preview();
  };
  const preview = () => {
    const t = tables[+selT.value];
    matched = matchLimitRows(t, +selC.value);
    const rows = LIMIT_PARAMS.map((p) => {
      const m = matched[p.key];
      return `<tr><td>${p.key}</td><td>${m ? esc(m.label) : '<span class="muted">bulunamadı</span>'}</td><td class="num">${m ? esc(String(m.raw)) : '—'}</td></tr>`;
    }).join('');
    const starred = Object.values(matched).some((m) => /\*/.test(String(m.raw) + m.label));
    const notes = starred && t.notes?.length ? `<div class="notes small">${t.notes.map((n) => `<p>${esc(n)}</p>`).join('')}</div>` : '';
    dlg.querySelector('#pv').innerHTML = `<table class="rtab"><tr><th>Hesap</th><th>Tablodaki satır</th><th>Değer</th></tr>${rows}</table>${notes}<p class="muted small">Tabloda bulunmayan ya da sayı olmayan değerler (ör. "—") 0 yapılır, yani o parametre kontrol edilmez.</p>`;
  };
  selT.addEventListener('change', fillCols);
  selC.addEventListener('change', preview);
  fillCols();
  dlg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.value === 'ok') {
      const vals = {};
      // Önceki tablodan kalan değer karışmasın: eşleşmeyenler 0 (= kontrol yok)
      for (const p of LIMIT_PARAMS) vals[p.key] = isFinite(matched[p.key]?.value) ? matched[p.key].value : 0;
      const t = tables[+selT.value];
      onApply(vals, `${t.title} – ${t.columns[+selC.value]}`);
    }
    dlg.close();
    dlg.remove();
  });
  dlg.showModal();
}
