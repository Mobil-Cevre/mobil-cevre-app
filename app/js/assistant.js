// Asistan: soru, belge ve kayıtlı hesap, Android paylaş menüsüyle Claude uygulamasına aktarılır
// (kullanıcının Claude Pro hesabıyla, API anahtarı gerekmez). Cevap istenirse yapıştırılıp saklanır.
// İnternet yokken yapay zekâ kullanmayan taslak rapor da çıkarılabilir.
import { db, uid } from './db.js';
import { esc, search } from './search.js';
import { mdToHtml } from './md.js';
import { calcMarkdown, savedCalcs } from './calcview.js';
import { quickAnswer } from './quick.js';

export const TEMPLATES = [
  { id: 'serbest', ic: '💬', name: 'Serbest soru', ph: 'Sorunu yaz… (ör. 25.000 kişilik yerleşim için atıksu arıtma tesisi seçeneklerini karşılaştır)' },
  { id: 'ozet', ic: '📝', name: 'Belge özeti', ph: 'İstersen neye odaklanılacağını yaz (ör. yükümlülükler ve süreler)', needDoc: true,
    instr: 'Eklenen belge(ler)in kısa ve sahada kullanılabilir bir özetini çıkar. Belge türünü ve tarihini tespit et; önemli noktaları sayfa/madde numarasıyla ver.' },
  { id: 'mevzuat', ic: '⚖️', name: 'Mevzuat özeti', ph: 'İstersen odak noktası yaz', needDoc: true,
    instr: 'Eklenen mevzuat için "Mevzuat Özeti" şablonunu eksiksiz kullan. Sayısal limitleri yalnızca belgede gördüğün kadarıyla, tablo numarasıyla ver.' },
  { id: 'hesap', ic: '🧮', name: 'Hesap raporu', ph: 'Hesap konusunu ve verileri yaz ya da kayıtlı bir hesap ekle', needCalc: true,
    instr: '"Hesap Raporu" şablonunu (8 bölüm) kullan. Kayıtlı hesap eklendiyse sayıları ondan al, hesabı kontrol et, hata veya makul aralık dışı değer varsa belirt.' },
  { id: 'desarj', ic: '🏭', name: 'Deşarj uygunluk', ph: 'Sektör, alıcı ortam, numune türü ve analiz sonuçlarını yaz ya da analiz raporunu ekle',
    instr: '"Deşarj Uygunluk Değerlendirmesi" şablonunu kullan. Limit sütununu yalnızca kullanıcının verdiği ya da eklenen belgede görünen tablodan doldur; yoksa boş bırak ve hangi tablonun gerektiğini söyle.' },
];
const tpl = (id) => TEMPLATES.find((t) => t.id === id) || TEMPLATES[0];

// ---------------- depolama ----------------
const getQueue = () => db.getMeta('aiQueue', []);
const setQueue = (q) => db.setMeta('aiQueue', q);
async function updateItem(id, patch) {
  const q = await getQueue();
  const it = q.find((x) => x.id === id);
  if (!it) return null;
  Object.assign(it, patch);
  await setQueue(q);
  return it;
}

const pageText = (p) => (typeof p === 'string' ? p : p?.text || '');

// ---------------- Claude uygulamasına gönder (Pro hesabıyla, API'siz) ----------------
// Android paylaş menüsüyle soru + şablon talimatı + ekler Claude uygulamasına aktarılır.
// Cevap uygulamaya otomatik dönmez; kullanıcı yapıştırıp kaydedebilir.
const APP_RULES = `Ben Türkiye'de çalışan bir çevre mühendisiyim. Kurallar:
- Mevzuata tam adı ve madde/tablo numarasıyla atıf yap; eklediğim belgeye dayan.
- Bir değerin hâlâ yürürlükte olduğundan emin değilsen söyle, mevzuat.gov.tr / Resmî Gazete'den doğrulanmasını öner.
- Sayısal mevzuat limitini yalnızca belgede görüyorsan ya da kesin biliyorsan ver; literatür değerini "literatür/tipik değer" diye etiketle.
- Hesaplarda formül, semboller ve birimler, kabuller, yerine koyma ve sonuç; birim kontrolü yap.
- Varsayımları "⚠️ Kabul:" diye işaretle.`;

const TEXT_LIMIT = 60000;

async function shareToClaudeApp(item, toast) {
  const t = tpl(item.template);
  const parts = [APP_RULES];
  if (t.instr) parts.push(`Görev (${t.name}): ${t.instr}`);
  if (item.prompt) parts.push(item.prompt);
  const files = [];
  const docTexts = [];
  const hist = await db.getMeta('calcHistory', []);
  for (const a of item.attachments || []) {
    if (a.type === 'calc') {
      const m = calcMarkdown(hist.find((h) => h.id === a.id) || {});
      if (m) parts.push(`--- Kayıtlı hesap: ${m.title} ---\n${m.md}`);
      continue;
    }
    const doc = await db.getDoc(a.id);
    if (!doc) continue;
    const blob = await db.getFile(a.id);
    if (blob) files.push(new File([blob], doc.fileName || doc.title, { type: blob.type || doc.mime || 'application/octet-stream' }));
    const txt = (doc.pages || []).map(pageText).join('\n\n').trim();
    if (txt) docTexts.push(`--- Belge: ${doc.title} ---\n${txt}`);
  }
  if (files.length) parts.push(`Ekli belge(ler): ${files.map((f) => f.name).join(', ')}`);
  const text = parts.join('\n\n');

  // Paylaşım sırasında metin kaybolabilir diye panoya da kopyalanır.
  try {
    await navigator.clipboard?.writeText(text);
  } catch {}
  if (navigator.share) {
    const withFiles = files.length && navigator.canShare?.({ files, text });
    let payload;
    if (withFiles) payload = { text, files };
    else {
      // Dosya paylaşılamıyorsa belge metni yazının içine eklenir.
      let full = [text, ...docTexts].join('\n\n');
      if (full.length > TEXT_LIMIT) full = full.slice(0, TEXT_LIMIT) + '\n\n[… belge metni uzunluk nedeniyle kısaltıldı]';
      payload = { text: full };
    }
    try {
      await navigator.share(payload);
      toast('Paylaş menüsünden Claude\'u seç. Metin panoya da kopyalandı.', 4000);
      return true;
    } catch (e) {
      if (e.name === 'AbortError') return false;
    }
  }
  toast('Paylaşım desteklenmiyor; soru panoya kopyalandı. Claude uygulamasına yapıştır.', 4500);
  return true;
}


// ---------------- çevrimdışı taslaklar (yapay zekâ kullanılmaz) ----------------
const MADDE_RE = /^\s*(MADDE|Madde)\s+(\d+[A-Za-zÇĞİÖŞÜçğıöşü/]*)\s*[-–—]\s*(.{0,90})/;
async function docOutline(docId) {
  const doc = await db.getDoc(docId);
  if (!doc) return null;
  const pages = (doc.pages || []).map(pageText);
  const full = pages.join('\n');
  const rg = full.match(/Resm[iî]\s+Gazete\s+Tarihi\s*:?\s*([0-9./]+)[^\n]{0,40}?Say[ıi]s[ıi]\s*:?\s*(\d+)/i);
  const maddeler = [];
  const tablolar = new Map();
  pages.forEach((t, i) => {
    const lines = t.split('\n');
    lines.forEach((l, j) => {
      const m = l.match(MADDE_RE);
      if (m) {
        // Başlık genelde MADDE satırından bir önceki satırdadır.
        const prev = (lines[j - 1] || '').trim();
        const head = prev && prev.length < 80 && !/[.;:]$/.test(prev) && !MADDE_RE.test(prev) ? prev : '';
        maddeler.push({ no: m[2], head, page: i + 1, first: m[3].trim().replace(/[.…]+$/, '') });
      }
      const tm = l.match(/\b(Tablo|TABLO)\s*:?\s*(\d+(?:\.\d+)*[A-Za-z]?)\b[\s:.\-–]*(.{0,70})/);
      if (tm && !tablolar.has(tm[2])) tablolar.set(tm[2], { no: tm[2], text: tm[3].trim(), page: i + 1 });
    });
  });
  return { doc, pages, rg, maddeler, tablolar: [...tablolar.values()] };
}

async function offlineDraft(item) {
  const t = tpl(item.template);
  const L = [];
  const docs = (item.attachments || []).filter((a) => a.type === 'doc');
  const calcs = (item.attachments || []).filter((a) => a.type === 'calc');
  const hist = await db.getMeta('calcHistory', []);

  if (item.template === 'hesap' || (item.template === 'desarj' && calcs.length)) {
    for (const a of calcs) {
      const m = calcMarkdown(hist.find((h) => h.id === a.id) || {});
      if (m) L.push(m.md, '');
    }
    if (!L.length) L.push('# Hesap Raporu', '', 'Taslak için **Kayıtlı hesap ekle** ile bir hesap seç. (Hesaplar ekranında 💾 Kaydet ile kaydedebilirsin.)');
    if (item.template === 'desarj') {
      L.unshift('# Deşarj Uygunluk Değerlendirmesi (taslak)', '', '## Tesis / numune bilgisi', item.prompt || '- Sektör, alıcı ortam ve numune türü (anlık / 2 saatlik kompozit / 24 saatlik kompozit) yazılmalı.', '', '## Uygulanan tablo', '- Yönetmelik ve tablo numarası **doğrulanmalı**. Limitler kayıtlı hesaptaki kullanıcı girdisidir.', '', '## Karşılaştırma');
      L.push('## Sonuç ve öneriler', '- Değerlendirme mühendis tarafından tamamlanmalı.');
    }
  } else if (item.template === 'ozet' || item.template === 'mevzuat') {
    if (!docs.length) L.push('Taslak için **Belge ekle** ile kütüphaneden bir belge seç.');
    for (const a of docs) {
      const o = await docOutline(a.id);
      if (!o) continue;
      L.push(`# ${o.doc.title} — ${item.template === 'mevzuat' ? 'Mevzuat Özeti' : 'Belge Özeti'} (çevrimdışı taslak)`, '');
      L.push(`- Dosya: ${o.doc.fileName || '—'} · ${o.pages.length} sayfa${o.doc.category ? ' · ' + o.doc.category : ''}`);
      L.push(`- Resmî Gazete: ${o.rg ? `${o.rg[1]}, Sayı ${o.rg[2]} (belgeden okundu)` : 'belgede bulunamadı — **doğrulanmalı**'}`);
      if (item.template === 'mevzuat') {
        const amac = o.maddeler.find((x) => /amaç/i.test(x.head));
        const kapsam = o.maddeler.find((x) => /kapsam/i.test(x.head));
        L.push('', '## Kapsam', kapsam ? `- Madde ${kapsam.no} (s. ${kapsam.page}): ${kapsam.first}…` : '- Kapsam maddesi otomatik bulunamadı.');
        if (amac) L.push(`- Amaç – Madde ${amac.no} (s. ${amac.page}): ${amac.first}…`);
      }
      L.push('', `## Madde başlıkları (${o.maddeler.length})`);
      if (o.maddeler.length) L.push(...o.maddeler.slice(0, 150).map((x) => `- **Madde ${x.no}**${x.head ? ' – ' + x.head : ''} (s. ${x.page})`));
      else L.push('- "MADDE n –" biçiminde madde bulunamadı (belge mevzuat biçiminde olmayabilir).');
      L.push('', `## Tablolar / ekler (${o.tablolar.length})`);
      if (o.tablolar.length) L.push(...o.tablolar.slice(0, 80).map((x) => `- **Tablo ${x.no}** ${x.text} (s. ${x.page})`));
      else L.push('- Tablo atfı bulunamadı.');
      L.push('', '## Sayısal limitler', '- Çevrimdışı taslakta limit değeri yazılmaz; ilgili tabloyu belgeden aç (Tablolar sekmesi veya belge içinde arama).', '');
    }
  } else {
    const hits = item.prompt ? search(item.prompt, { limit: 8 }) : [];
    L.push('# Çevrimdışı ön bilgi', '', 'Bu bir yapay zekâ cevabı değil; kütüphanende sorunla ilgili bulunan yerler:', '');
    if (hits.length) for (const h of hits) L.push(`- **${h.title}**, s. ${h.page}: ${h.snippet.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').slice(0, 220)}…`);
    else L.push('- Kütüphanede eşleşme bulunamadı.');
  }
  L.push('', '---', '*Bu taslak internet olmadan, yapay zekâ kullanılmadan belge yapısından ve kayıtlı hesaplardan otomatik üretildi. İçeriği mühendis kontrol etmelidir.*');
  return L.join('\n');
}


// ---------------- ekran ----------------
const fmtDate = (t) => (t ? new Date(t).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
const STATUS = {
  hazir: ['🕓', 'Henüz sorulmadı'],
  harici: ['📱', 'Claude uygulamasında soruldu'],
  tamam: ['✅', 'Cevap kaydedildi'],
  taslak: ['📄', 'Çevrimdışı taslak'],
  yerel: ['⚡', 'Uygulamanın cevabı'],
};
const QUICK = new Set(['serbest', 'desarj']); // "Hemen cevapla" bu şablonlarda
// Eski sürümdeki (API'li) durumlar: bekliyor / gönderiliyor / hata → henüz sorulmadı
const normStatus = (s) => (STATUS[s] ? s : 'hazir');

let draft = { template: 'serbest', prompt: '', attachments: [] };

function pickerDialog(title, items, selected, onDone) {
  const dlg = document.createElement('dialog');
  dlg.className = 'dlg';
  dlg.innerHTML = `<h3 style="margin-top:0">${esc(title)}</h3>
    ${items.length ? `<input class="input" id="pf" placeholder="Süz…" style="margin-bottom:8px">` : ''}
    <div class="picklist">${items.length ? items.map((x) => `<label class="pick" data-t="${esc((x.title + ' ' + (x.sub || '')).toLocaleLowerCase('tr'))}"><input type="checkbox" value="${x.id}" ${selected.has(x.id) ? 'checked' : ''}> <span><b>${esc(x.title)}</b>${x.sub ? `<br><span class="small muted">${esc(x.sub)}</span>` : ''}</span></label>`).join('') : '<p class="muted">Liste boş.</p>'}</div>
    <div class="row" style="margin-top:10px;justify-content:flex-end"><button class="btn" value="x" id="pc">Vazgeç</button><button class="btn primary" id="po">Ekle</button></div>`;
  document.body.appendChild(dlg);
  dlg.showModal();
  dlg.querySelector('#pf')?.addEventListener('input', (e) => {
    const v = e.target.value.toLocaleLowerCase('tr');
    dlg.querySelectorAll('.pick').forEach((l) => (l.style.display = l.dataset.t.includes(v) ? '' : 'none'));
  });
  dlg.querySelector('#pc').onclick = () => dlg.close();
  dlg.querySelector('#po').onclick = () => {
    onDone([...dlg.querySelectorAll('input[type=checkbox]:checked')].map((i) => i.value));
    dlg.close();
  };
  dlg.addEventListener('close', () => dlg.remove());
}


function itemCard(it, open) {
  const status = normStatus(it.status);
  const [ic, st] = STATUS[status];
  const t = tpl(it.template);
  const atts = (it.attachments || []).map((a) => `<span class="chip att">${a.type === 'calc' ? '🧮' : '📄'} ${esc(a.title)}</span>`).join(' ');
  const body =
    status === 'tamam' || status === 'taslak' || status === 'yerel'
      ? `<div class="md">${mdToHtml(it.answer)}</div>`
      : status === 'harici'
        ? `<p class="small muted">Claude'un cevabını kopyalayıp <b>📋 Panodan yapıştır</b>'a bas. Ya da cevabı Claude'da paylaş menüsünden <b>Çevre Müh.</b> uygulamasına gönder; bu soruya kendiliğinden kaydedilir (uygulama ana ekrana yüklüyse).</p>
           <textarea class="input" rows="5" data-paste placeholder="Claude'un cevabını yapıştır…"></textarea>
           <div class="row" style="margin-top:6px;gap:6px"><button class="btn small" data-act="pasteClip">📋 Panodan yapıştır</button><button class="btn small primary" data-act="saveAns">💾 Cevabı kaydet</button></div>`
        : `<p class="small muted">Bu istek henüz Claude'a sorulmadı.</p>`;
  return `<div class="card aiitem" data-item="${it.id}">
    <details ${open ? 'open' : ''}><summary>
      <div class="aihead"><span>${ic} <b>${esc(t.name)}</b> <span class="small muted">${st} · ${fmtDate(it.doneAt || it.createdAt)}</span></span></div>
      <div class="small">${esc((it.prompt || '').slice(0, 140)) || '<span class="muted">(yalnızca ek)</span>'}</div>
    </summary>
    ${atts ? `<div style="margin:6px 0">${atts}</div>` : ''}
    <div class="aibody">${body}</div>
    ${status === 'tamam' && it.servedBy === 'app' ? '<p class="small muted">Claude uygulaması (Pro)</p>' : ''}
    <div class="row" style="gap:6px;margin-top:8px">
      ${status === 'tamam' || status === 'taslak' || status === 'yerel' ? `<button class="btn small" data-act="copy">📋 Kopyala</button><button class="btn small" data-act="share">📤 Paylaş</button><button class="btn small" data-act="print">🖨️ PDF</button>` : ''}
      ${status !== 'tamam' ? `<button class="btn small ${status === 'harici' ? '' : 'primary'}" data-act="appShare">📱 ${status === 'harici' ? 'Tekrar paylaş' : status === 'yerel' ? "Claude'a da sor" : 'Claude uygulamasında sor'}</button>` : ''}
      ${status === 'hazir' ? `<button class="btn small" data-act="draftOf">📄 Taslak çıkar</button>` : ''}
      <button class="btn small danger" data-act="del">🗑️</button>
    </div></details></div>`;
}

// ---------------- paylaşım hedefi: Claude uygulamasından gelen cevap ----------------
// manifest share_target ile uygulama "./?title=…&text=…&url=…" adresiyle açılır; app.js bunu buraya verir.
export async function receiveShared(params) {
  // Başlık çoğu zaman yalnızca uygulama adıdır ("Claude"); metin yoksa kullanılır
  const body = (params.get('text') || '').trim() || (params.get('title') || '').trim();
  const url = (params.get('url') || '').trim();
  const text = [body, url && !body.includes(url) ? url : ''].filter(Boolean).join('\n\n');
  if (!text) return false;
  await db.setMeta('aiInbox', { text, at: Date.now() });
  return true;
}

function inboxCard(inbox, queue) {
  const open = queue.filter((x) => normStatus(x.status) === 'harici');
  return `<div class="card" id="inbox" style="border:2px solid var(--brand)">
    <h3 style="margin-top:0">📥 Claude'dan gelen metin</h3>
    <div class="md" style="max-height:220px;overflow:auto">${mdToHtml(inbox.text)}</div>
    <label class="f" style="margin-top:8px">Hangi soruya ait?
      <select class="input" id="inTarget">${open
        .map((x, i) => `<option value="${x.id}" ${i === 0 ? 'selected' : ''}>${esc(tpl(x.template).name)} · ${fmtDate(x.createdAt)} · ${esc((x.prompt || '(yalnızca ek)').slice(0, 60))}</option>`)
        .join('')}<option value="">Yeni kayıt olarak sakla</option></select></label>
    <div class="row" style="gap:6px;margin-top:8px;justify-content:flex-end"><button class="btn small" id="inDrop">Vazgeç</button><button class="btn small primary" id="inSave">💾 Kaydet</button></div>
  </div>`;
}

export async function viewAssistant(view, setTitle, q, toast) {
  setTitle('Asistan');
  const queue = await getQueue();
  const inbox = await db.getMeta('aiInbox', null);
  const allDocs = (await db.allDocs()).filter((d) => d.status !== 'processing');
  const calcs = await savedCalcs();
  const t = tpl(draft.template);

  view.innerHTML = `${inbox?.text ? inboxCard(inbox, queue) : ''}
    <div class="card">
      <div class="row" style="gap:6px">${TEMPLATES.map((x) => `<button class="chip ${x.id === draft.template ? 'on' : ''}" data-tpl="${x.id}">${x.ic} ${x.name}</button>`).join('')}</div>
      <textarea class="input" id="aiPrompt" rows="4" placeholder="${esc(t.ph)}" style="margin-top:8px">${esc(draft.prompt)}</textarea>
      <div id="atts" style="margin:6px 0">${draft.attachments.map((a, i) => `<span class="chip att">${a.type === 'calc' ? '🧮' : '📄'} ${esc(a.title)} <a href="#" data-rm="${i}" aria-label="Kaldır">✕</a></span>`).join(' ')}</div>
      <div class="row" style="gap:6px">
        <button class="btn small" id="addDoc">📄 Belge ekle</button>
        <button class="btn small" id="addCalc">🧮 Kayıtlı hesap ekle</button>
      </div>
      <div class="row" style="gap:6px;margin-top:10px">
        ${QUICK.has(draft.template) ? '<button class="btn primary" id="aiQuick">⚡ Hemen cevapla</button>' : ''}
        <button class="btn ${QUICK.has(draft.template) ? '' : 'primary'}" id="aiApp">📱 Claude'a sor</button>
        ${QUICK.has(draft.template) ? '' : '<button class="btn" id="aiDraft" title="İnternet ve yapay zekâ olmadan">📄 Çevrimdışı taslak</button>'}
      </div>
      <p class="small muted" style="margin:8px 0 0">${QUICK.has(draft.template) ? '⚡ Hemen cevapla: uygulama, resmî tablolardan ve kütüphanendeki belgelerden kaynağıyla cevap verir (internet ve yapay zekâ yok). ' : ''}📱 Claude'a sor: soru ve ekler paylaş menüsüyle Claude uygulamasına gider (Pro hesabın; ekler Anthropic'e gönderilir).</p>
    </div>
    <div id="aiList">${queue.length ? queue.map((it, i) => itemCard(it, i === 0 || it.id === q.get?.('ac'))).join('') : '<p class="muted" style="text-align:center">Henüz istek yok.</p>'}</div>`;

  view.querySelector('#inDrop')?.addEventListener('click', async () => {
    await db.setMeta('aiInbox', null);
    rerender();
  });
  view.querySelector('#inSave')?.addEventListener('click', async () => {
    const target = view.querySelector('#inTarget').value;
    if (target) await updateItem(target, { status: 'tamam', answer: inbox.text, servedBy: 'app', doneAt: Date.now() });
    else await setQueue([{ id: uid(), createdAt: Date.now(), template: 'serbest', prompt: '(Claude uygulamasından paylaşılan metin)', attachments: [], status: 'tamam', answer: inbox.text, servedBy: 'app', doneAt: Date.now() }, ...(await getQueue())]);
    await db.setMeta('aiInbox', null);
    toast('Cevap kaydedildi');
    rerender();
  });

  const ta = view.querySelector('#aiPrompt');
  ta.addEventListener('input', () => (draft.prompt = ta.value));
  const rerender = () => viewAssistant(view, setTitle, new URLSearchParams(), toast);

  view.querySelectorAll('[data-tpl]').forEach((b) =>
    b.addEventListener('click', () => {
      draft.template = b.dataset.tpl;
      rerender();
    })
  );
  view.querySelector('#atts').addEventListener('click', (e) => {
    const a = e.target.closest('[data-rm]');
    if (!a) return;
    e.preventDefault();
    draft.attachments.splice(Number(a.dataset.rm), 1);
    rerender();
  });
  view.querySelector('#addDoc').addEventListener('click', () => {
    const sel = new Set(draft.attachments.filter((a) => a.type === 'doc').map((a) => a.id));
    pickerDialog(
      'Kütüphaneden belge',
      allDocs.map((d) => ({ id: d.id, title: d.title, sub: [d.category, d.pages?.length ? d.pages.length + ' sayfa' : '', d.kind].filter(Boolean).join(' · ') })),
      sel,
      (ids) => {
        draft.attachments = draft.attachments.filter((a) => a.type !== 'doc').concat(ids.map((id) => ({ type: 'doc', id, title: allDocs.find((d) => d.id === id).title })));
        rerender();
      }
    );
  });
  view.querySelector('#addCalc').addEventListener('click', () => {
    const sel = new Set(draft.attachments.filter((a) => a.type === 'calc').map((a) => a.id));
    pickerDialog(
      'Kayıtlı hesaplar',
      calcs.map((c) => ({ id: c.id, title: c.name, sub: `${c.title} · ${fmtDate(c.date)}` })),
      sel,
      (ids) => {
        draft.attachments = draft.attachments.filter((a) => a.type !== 'calc').concat(ids.map((id) => ({ type: 'calc', id, title: calcs.find((c) => c.id === id).name })));
        rerender();
      }
    );
  });

  const newItem = (status) => ({
    id: uid(),
    createdAt: Date.now(),
    template: draft.template,
    prompt: ta.value.trim(),
    attachments: draft.attachments.slice(),
    status,
  });
  const validate = () => {
    if (!ta.value.trim() && !draft.attachments.length) return 'Bir soru yaz ya da ek seç';
    if (t.needDoc && !draft.attachments.some((a) => a.type === 'doc')) return 'Bu şablon için bir belge ekle';
    return '';
  };
  const reset = () => (draft = { template: draft.template, prompt: '', attachments: [] });

  view.querySelector('#aiApp').addEventListener('click', async () => {
    const err = validate();
    if (err) return toast(err);
    const it = newItem('harici');
    if (!(await shareToClaudeApp(it, toast))) return;
    await setQueue([it, ...(await getQueue())]);
    reset();
    rerender();
  });
  view.querySelector('#aiQuick')?.addEventListener('click', async () => {
    if (!ta.value.trim()) return toast('Önce sorunu yaz');
    const it = newItem('yerel');
    it.answer = (await quickAnswer(it.prompt)).md;
    it.doneAt = Date.now();
    await setQueue([it, ...(await getQueue())]);
    reset();
    rerender();
  });
  view.querySelector('#aiDraft')?.addEventListener('click', async () => {
    const err = validate();
    if (err) return toast(err);
    const it = newItem('taslak');
    it.answer = await offlineDraft(it);
    it.doneAt = Date.now();
    await setQueue([it, ...(await getQueue())]);
    reset();
    rerender();
  });

  view.querySelector('#aiList').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = b.closest('[data-item]').dataset.item;
    const qq = await getQueue();
    const it = qq.find((x) => x.id === id);
    if (!it) return;
    switch (b.dataset.act) {
      case 'copy':
        await navigator.clipboard?.writeText(it.answer).then(() => toast('Kopyalandı'), () => toast('Kopyalanamadı'));
        break;
      case 'share':
        if (navigator.share) navigator.share({ title: tpl(it.template).name, text: it.answer }).catch(() => {});
        else navigator.clipboard?.writeText(it.answer).then(() => toast('Paylaşım yok; panoya kopyalandı'));
        break;
      case 'print': {
        let area = document.getElementById('printArea');
        if (!area) {
          area = document.createElement('div');
          area.id = 'printArea';
          document.body.appendChild(area);
        }
        area.innerHTML = mdToHtml(it.answer) + `<p class="foot">Çevre Mühendisliği Cep Asistanı · ${it.status === 'taslak' ? 'çevrimdışı taslak' : 'Claude ile hazırlandı'} · ${new Date(it.doneAt || it.createdAt).toLocaleString('tr-TR')}. İçerik mühendis tarafından kontrol edilmelidir.</p>`;
        window.print();
        break;
      }
      case 'appShare': {
        if (!(await shareToClaudeApp(it, toast))) return;
        if (it.status === 'taslak' || it.status === 'yerel') await setQueue([{ ...it, id: uid(), status: 'harici', answer: undefined, createdAt: Date.now(), doneAt: undefined }, ...qq]);
        else await updateItem(id, { status: 'harici' });
        rerender();
        break;
      }
      case 'pasteClip': {
        try {
          const v = await navigator.clipboard.readText();
          if (!v.trim()) return toast('Pano boş. Önce Claude\'da cevabı kopyala.');
          b.closest('[data-item]').querySelector('[data-paste]').value = v;
          toast('Yapıştırıldı. Kontrol edip 💾 Cevabı kaydet\'e bas.');
        } catch {
          toast('Panoya erişilemedi; kutuya uzun basıp Yapıştır\'ı seç.', 3500);
        }
        break;
      }
      case 'saveAns': {
        const v = b.closest('[data-item]').querySelector('[data-paste]').value.trim();
        if (!v) return toast('Önce cevabı yapıştır');
        await updateItem(id, { status: 'tamam', answer: v, servedBy: 'app', doneAt: Date.now() });
        toast('Cevap kaydedildi');
        rerender();
        break;
      }
      case 'draftOf': {
        const d = { ...it, id: uid(), status: 'taslak', createdAt: Date.now() };
        d.answer = await offlineDraft(d);
        d.doneAt = Date.now();
        await setQueue([d, ...qq]);
        rerender();
        break;
      }
      case 'del':
        if (!confirm('Bu istek ve cevabı silinsin mi?')) return;
        await setQueue(qq.filter((x) => x.id !== id));
        rerender();
        break;
    }
  });
}
