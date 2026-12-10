// Hesaplar ekranları: liste, form, sonuç, rapor, kayıtlı hesaplar
import { db, uid } from './db.js';
import { fmt } from './calc/core.js';
import { esc } from './search.js';
import { pickLimits } from './tables.js';
import icmesuyu from './calc/icmesuyu.js';
import kanalizasyon from './calc/kanalizasyon.js';
import genel from './calc/genel.js';
import atiksu from './calc/atiksu.js';
import yagmursuyu from './calc/yagmursuyu.js';
import katiatik from './calc/katiatik.js';

export const GROUPS = [
  { id: 'icmesuyu', name: 'İçme Suyu', ic: '💧' },
  { id: 'kanalizasyon', name: 'Kanalizasyon', ic: '🚽' },
  { id: 'yagmursuyu', name: 'Yağmursuyu', ic: '🌧️' },
  { id: 'atiksu', name: 'Atıksu Arıtma', ic: '🏭' },
  { id: 'katiatik', name: 'Katı Atık', ic: '🗑️' },
  { id: 'genel', name: 'Genel', ic: '🔧' },
];
export const CALCS = [...icmesuyu, ...kanalizasyon, ...yagmursuyu, ...atiksu, ...katiatik, ...genel];
const byId = (id) => CALCS.find((c) => c.id === id);

const parseNum = (s) => {
  if (typeof s === 'number') return s;
  const t = String(s).trim().replace(/\s/g, '');
  // "1.234,5" → 1234.5 ; "0,6" → 0.6 ; "1234.5" → 1234.5
  const n = /,/.test(t) ? t.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.') : t;
  return n === '' ? NaN : Number(n);
};
const showNum = (n) => (isFinite(n) ? String(n).replace('.', ',') : '');

function defaults(c) {
  return Object.fromEntries(c.inputs.map((i) => [i.id, i.type === 'select' ? i.def : Number(i.def)]));
}

export async function viewCalcList(view, setTitle) {
  setTitle('Hesaplar');
  const hist = await db.getMeta('calcHistory', []);
  view.innerHTML = `
    ${GROUPS.map((g) => {
      const list = CALCS.filter((c) => c.group === g.id);
      return `<div class="card listcard"><h3 style="padding:12px 12px 0">${g.ic} ${g.name} ${g.soon ? '<span class="badge warn">yakında</span>' : ''}</h3>
        ${list.length ? `<ul class="list">${list.map((c) => `<li class="item" data-calc="${c.id}"><div class="body"><div class="t">${esc(c.title)}</div><div class="s">${esc(c.desc)}</div></div><div>›</div></li>`).join('')}</ul>` : '<p class="muted small" style="padding:0 12px 12px">Faz 2\'nin sonraki paketinde eklenecek.</p>'}
      </div>`;
    }).join('')}
    <div class="card listcard"><h3 style="padding:12px 12px 0">💾 Kayıtlı hesaplar</h3>
      ${hist.length ? `<ul class="list">${hist.map((h) => `<li class="item" data-hist="${h.id}"><div class="body"><div class="t">${esc(h.name)}</div><div class="s">${esc(byId(h.calcId)?.title || '')} · ${new Date(h.date).toLocaleDateString('tr-TR')}</div></div><button class="btn small danger" data-delhist="${h.id}" aria-label="Sil">🗑</button></li>`).join('')}</ul>` : '<p class="muted small" style="padding:0 12px 12px">Henüz kayıt yok. Bir hesabın altındaki "Kaydet" ile eklenir.</p>'}
    </div>`;
  view.querySelectorAll('[data-calc]').forEach((el) => el.addEventListener('click', () => (location.hash = '#/hesap/' + el.dataset.calc)));
  view.querySelectorAll('[data-hist]').forEach((el) =>
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-delhist]')) return;
      const h = hist.find((x) => x.id === el.dataset.hist);
      location.hash = `#/hesap/${h.calcId}?kayit=${h.id}`;
    })
  );
  view.querySelectorAll('[data-delhist]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm('Kayıt silinsin mi?')) return;
      await db.setMeta('calcHistory', hist.filter((x) => x.id !== b.dataset.delhist));
      viewCalcList(view, setTitle);
    })
  );
}

export async function viewCalc(view, setTitle, id, q, toast) {
  const c = byId(id);
  if (!c) {
    view.innerHTML = '<div class="empty">Hesap bulunamadı.</div>';
    return;
  }
  setTitle(c.title, true);
  const hist = await db.getMeta('calcHistory', []);
  const kayit = q.get('kayit') ? hist.find((h) => h.id === q.get('kayit')) : null;
  const last = await db.getMeta('calcLast:' + id, null);
  let vals = { ...defaults(c), ...(kayit ? kayit.vals : last || {}) };
  let projName = kayit ? kayit.name : '';

  const inputHtml = (i) => {
    const lab = `${esc(i.label)}${i.unit ? ` <span class="muted">[${esc(i.unit)}]</span>` : ''}${i.kabul ? ' <span class="badge warn">kabul</span>' : ''}`;
    let field;
    if (i.type === 'select') {
      field = `<select data-in="${i.id}">${i.options.map(([v, l]) => `<option value="${esc(v)}" ${String(vals[i.id]) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    } else {
      field = `<input data-in="${i.id}" inputmode="decimal" autocomplete="off" value="${esc(showNum(vals[i.id]))}">`;
    }
    const presets = i.presets ? `<div class="chips" style="margin:6px 0 0">${i.presets.map(([l, v]) => `<button type="button" class="chip" data-preset="${i.id}" data-v="${v}">${esc(l)}: ${showNum(v)}</button>`).join('')}</div>` : '';
    return `<label class="f" data-wrap="${i.id}">${lab}${field}${i.help ? `<span class="small muted">${esc(i.help)}</span>` : ''}${presets}</label>`;
  };

  view.innerHTML = `
    <p class="muted small" style="margin-top:0">${esc(c.desc)}</p>
    <div class="card"><h3>Girdiler</h3><form id="cform" onsubmit="return false">${c.inputs.map(inputHtml).join('')}</form>
      <div class="row"><button class="btn small" id="reset">↺ Varsayılanlar</button>${c.id === 'desarj' ? '<button class="btn small primary" id="fromTable">📊 Limitleri tablodan al</button>' : ''}</div></div>
    <div class="card" id="out"></div>
    <div class="card">
      <label class="f">Proje / kayıt adı <input id="pname" value="${esc(projName)}" placeholder="ör. X Köyü içme suyu isale hattı"></label>
      <div class="row">
        <button class="btn primary" id="save">💾 Kaydet</button>
        <button class="btn" id="report">📄 Rapor (PDF)</button>
        <button class="btn" id="share">📤 Paylaş</button>
      </div>
    </div>`;

  const form = view.querySelector('#cform');
  let result = null;

  const applyShow = () => {
    for (const i of c.inputs) {
      const w = form.querySelector(`[data-wrap="${i.id}"]`);
      if (w) w.hidden = i.show ? !i.show(vals) : false;
    }
  };

  const run = () => {
    applyShow();
    const out = view.querySelector('#out');
    const bad = c.inputs.filter((i) => (!i.show || i.show(vals)) && i.type !== 'select' && !isFinite(vals[i.id]));
    if (bad.length) {
      out.innerHTML = `<p class="muted">Geçerli sayı girin: ${bad.map((b) => esc(b.label)).join(', ')}</p>`;
      result = null;
      return;
    }
    try {
      result = c.compute(vals);
    } catch (e) {
      out.innerHTML = `<p style="color:var(--danger)">⚠️ ${esc(e.message)}</p>`;
      result = null;
      return;
    }
    out.innerHTML = resultHtml(result);
    db.setMeta('calcLast:' + id, vals);
  };

  form.addEventListener('input', (e) => {
    const el = e.target.closest('[data-in]');
    if (!el) return;
    vals[el.dataset.in] = el.tagName === 'SELECT' ? el.value : parseNum(el.value);
    run();
  });
  form.addEventListener('change', (e) => {
    const el = e.target.closest('select[data-in]');
    if (el) {
      vals[el.dataset.in] = el.value;
      run();
    }
  });
  form.addEventListener('click', (e) => {
    const b = e.target.closest('[data-preset]');
    if (!b) return;
    vals[b.dataset.preset] = Number(b.dataset.v);
    form.querySelector(`[data-in="${b.dataset.preset}"]`).value = showNum(Number(b.dataset.v));
    run();
  });
  view.querySelector('#reset').addEventListener('click', () => {
    vals = defaults(c);
    for (const i of c.inputs) {
      const el = form.querySelector(`[data-in="${i.id}"]`);
      el.value = i.type === 'select' ? vals[i.id] : showNum(vals[i.id]);
    }
    run();
  });
  view.querySelector('#save').addEventListener('click', async () => {
    const name = view.querySelector('#pname').value.trim() || `${c.title} – ${new Date().toLocaleString('tr-TR')}`;
    const h = await db.getMeta('calcHistory', []);
    const rec = kayit && h.find((x) => x.id === kayit.id);
    if (rec) Object.assign(rec, { name, vals: { ...vals }, date: Date.now() });
    else h.unshift({ id: uid(), calcId: id, name, vals: { ...vals }, date: Date.now() });
    await db.setMeta('calcHistory', h);
    toast('Hesap kaydedildi');
  });
  view.querySelector('#report').addEventListener('click', () => {
    if (!result) return toast('Önce geçerli girdi girin');
    printReport(c, vals, result, view.querySelector('#pname').value.trim());
  });
  view.querySelector('#share').addEventListener('click', async () => {
    if (!result) return;
    const text = plainText(c, vals, result, view.querySelector('#pname').value.trim());
    if (navigator.share) {
      try {
        await navigator.share({ title: c.title, text });
      } catch {}
    } else {
      await navigator.clipboard?.writeText(text);
      toast('Panoya kopyalandı');
    }
  });
  view.querySelector('#fromTable')?.addEventListener('click', () =>
    pickLimits((lim, src) => {
      for (const [k, val] of Object.entries(lim)) {
        vals[k + 'l'] = val;
        const el = form.querySelector(`[data-in="${k}l"]`);
        if (el) el.value = showNum(val);
      }
      run();
      toast(`${Object.values(lim).filter((v) => v > 0).length} limit aktarıldı: ${src}`, 3500);
    }, toast)
  );
  run();
}

function resultHtml(r) {
  const rows = r.results
    .filter((x) => x.value != null)
    .map((x) => `<tr class="${x.main ? 'main' : ''}"><td>${esc(x.label)}</td><td class="num">${fmt(x.value, x.d)}</td><td class="unit">${esc(x.unit || '')}</td></tr>`)
    .join('');
  const checks = (r.checks || [])
    .map((k) => `<div class="check ${k.ok === true ? 'ok' : k.ok === false ? 'bad' : ''}">${k.ok === true ? '✅' : k.ok === false ? '❌' : 'ℹ️'} ${esc(k.label)} <span class="muted">— ${esc(k.text)}</span></div>`)
    .join('');
  const table = r.table
    ? `<div style="overflow-x:auto"><table class="rtab"><thead><tr>${r.table.head.map((h) => `<th>${esc(String(h))}</th>`).join('')}</tr></thead><tbody>${r.table.rows.map((row) => `<tr>${row.map((x) => `<td>${esc(String(x))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    : '';
  return `<h3>Sonuçlar</h3><table class="res">${rows}</table>
    ${checks ? `<div style="margin-top:10px">${checks}</div>` : ''}
    ${table}
    ${r.steps?.length ? `<details style="margin-top:10px" open><summary><b>Adım adım çözüm</b></summary><ol class="steps">${r.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></details>` : ''}
    ${r.notes?.length ? `<div class="notes">${r.notes.map((n) => `<p>⚠️ ${esc(n)}</p>`).join('')}</div>` : ''}`;
}

function inputRows(c, vals) {
  return c.inputs
    .filter((i) => !i.show || i.show(vals))
    .map((i) => {
      const v = i.type === 'select' ? (i.options.find(([k]) => String(k) === String(vals[i.id])) || [, vals[i.id]])[1] : fmt(vals[i.id], 6);
      return [i.label + (i.kabul ? ' (kabul)' : ''), v, i.unit || ''];
    });
}

function plainText(c, vals, r, name) {
  const L = [`${c.title}${name ? ' – ' + name : ''}`, `Tarih: ${new Date().toLocaleString('tr-TR')}`, '', 'GİRDİLER'];
  for (const [a, b, u] of inputRows(c, vals)) L.push(`• ${a}: ${b} ${u}`);
  L.push('', 'SONUÇLAR');
  for (const x of r.results.filter((x) => x.value != null)) L.push(`• ${x.label}: ${fmt(x.value, x.d)} ${x.unit || ''}`);
  if (r.checks?.length) {
    L.push('', 'KONTROLLER');
    for (const k of r.checks) L.push(`${k.ok === true ? '✔' : k.ok === false ? '✘' : '•'} ${k.label}: ${k.text}`);
  }
  if (r.steps?.length) {
    L.push('', 'HESAP ADIMLARI');
    r.steps.forEach((s, i) => L.push(`${i + 1}. ${s}`));
  }
  if (r.notes?.length) L.push('', ...r.notes.map((n) => 'Not: ' + n));
  return L.join('\n');
}

function printReport(c, vals, r, name) {
  let area = document.getElementById('printArea');
  if (!area) {
    area = document.createElement('div');
    area.id = 'printArea';
    document.body.appendChild(area);
  }
  area.innerHTML = `
    <h1>${esc(c.title)}</h1>
    <p>${name ? `<b>${esc(name)}</b><br>` : ''}Tarih: ${new Date().toLocaleString('tr-TR')}</p>
    <h2>1. Amaç</h2><p>${esc(c.desc)}</p>
    <h2>2. Girdiler ve kabuller</h2>
    <table>${inputRows(c, vals).map(([a, b, u]) => `<tr><td>${esc(a)}</td><td class="num">${esc(String(b))}</td><td>${esc(u)}</td></tr>`).join('')}</table>
    <h2>3. Hesap</h2><ol>${(r.steps || []).map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    ${r.table ? `<table><tr>${r.table.head.map((h) => `<th>${esc(String(h))}</th>`).join('')}</tr>${r.table.rows.map((row) => `<tr>${row.map((x) => `<td>${esc(String(x))}</td>`).join('')}</tr>`).join('')}</table>` : ''}
    <h2>4. Sonuçlar</h2>
    <table>${r.results.filter((x) => x.value != null).map((x) => `<tr${x.main ? ' style="font-weight:bold"' : ''}><td>${esc(x.label)}</td><td class="num">${fmt(x.value, x.d)}</td><td>${esc(x.unit || '')}</td></tr>`).join('')}</table>
    ${r.checks?.length ? `<h2>5. Kontroller</h2><ul>${r.checks.map((k) => `<li>${k.ok === true ? '✔ Uygun' : k.ok === false ? '✘ Uygun değil' : '•'} – ${esc(k.label)}: ${esc(k.text)}</li>`).join('')}</ul>` : ''}
    ${r.notes?.length ? `<h2>Notlar</h2><ul>${r.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
    <p class="foot">Bu rapor Çevre Mühendisliği Cep Asistanı ile hazırlanmıştır. "Kabul" olarak işaretli değerler ilgili mevzuat ve şartnameye göre kontrol edilmelidir.</p>`;
  window.print();
}

// Kayıtlı bir hesabı (calcHistory kaydı) Hesap Raporu şablonunda Markdown metne çevirir.
// Hem çevrimdışı taslak raporda hem de Claude'a ek olarak gönderilirken kullanılır.
export function calcMarkdown(rec) {
  const c = byId(rec.calcId);
  if (!c) return null;
  const vals = { ...defaults(c), ...rec.vals };
  let r;
  try {
    r = c.compute(vals);
  } catch {
    return null;
  }
  const cell = (s) => String(s).replace(/\|/g, '/');
  const L = [`# ${c.title} Hesap Raporu`, '', `**${rec.name}** · ${new Date(rec.date).toLocaleString('tr-TR')}`, ''];
  L.push('## 1. Amaç', c.desc, '');
  L.push('## 2. Girdiler', '| Parametre | Değer | Birim |', '|---|---|---|');
  for (const [a, b, u] of inputRows(c, vals)) L.push(`| ${cell(a)} | ${cell(b)} | ${cell(u)} |`);
  const kab = c.inputs.filter((i) => i.kabul && (!i.show || i.show(vals)));
  L.push('', '## 3. Kabuller');
  L.push(...(kab.length ? kab.map((i) => `- ⚠️ Kabul: ${i.label} = ${fmt(vals[i.id], 6)} ${i.unit || ''}${i.help ? ' — ' + i.help : ''}`) : ['- Hesapta "kabul" olarak işaretli girdi yok.']));
  L.push('', '## 4–5. Formüller ve hesap', ...(r.steps || []).map((s, i) => `${i + 1}. ${s}`));
  if (r.table) {
    L.push('', `| ${r.table.head.map(cell).join(' | ')} |`, `|${r.table.head.map(() => '---').join('|')}|`);
    for (const row of r.table.rows) L.push(`| ${row.map(cell).join(' | ')} |`);
  }
  L.push('', '## 6. Sonuç', '| Sonuç | Değer | Birim |', '|---|---|---|');
  for (const x of r.results.filter((x) => x.value != null)) L.push(`| ${x.main ? '**' + cell(x.label) + '**' : cell(x.label)} | ${fmt(x.value, x.d)} | ${cell(x.unit || '')} |`);
  if (r.checks?.length) {
    L.push('', '**Kontroller**');
    for (const k of r.checks) L.push(`- ${k.ok === true ? '✅' : k.ok === false ? '❌' : 'ℹ️'} ${k.label} — ${k.text}`);
  }
  L.push('', '## 7. Mevzuat uygunluğu', '- İlgili yönetmelik/şartname maddeleriyle karşılaştırma **doğrulanmalı**. Uygulama mevzuat limiti uydurmaz; limitler kullanıcı girdisidir.');
  if (r.notes?.length) L.push(...r.notes.map((n) => `- ⚠️ ${n}`));
  L.push('', '## 8. Kaynaklar', '- Çevre Mühendisliği Cep Asistanı hesap modülü (formüller adım adım çözümde).');
  return { title: `${c.title} – ${rec.name}`, calcId: c.id, md: L.join('\n') };
}

export async function savedCalcs() {
  return (await db.getMeta('calcHistory', [])).filter((h) => byId(h.calcId)).map((h) => ({ ...h, title: byId(h.calcId).title }));
}
