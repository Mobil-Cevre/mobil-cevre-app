// Asistan (Faz 5): çevrimdışı soru kuyruğu, internet gelince Claude API'ye gönderim,
// rapor şablonları ve internet yokken yapay zekâsız taslak rapor.
// API anahtarı yalnızca bu telefonun IndexedDB'sinde durur; başka hiçbir yere gönderilmez
// (yalnızca api.anthropic.com isteklerinin başlığında kullanılır).
import { db, uid } from './db.js';
import { esc, search } from './search.js';
import { mdToHtml } from './md.js';
import { calcMarkdown, savedCalcs } from './calcview.js';
import { SKILL_TEXT } from './ai-skill.js';

export const MODELS = [
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', note: 'en iyi sonuç (önerilen)', inP: 4, outP: 20, fallbacks: true },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', note: 'daha ucuz, hızlı', inP: 2, outP: 10, fallbacks: true },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', note: 'en ucuz, kısa işler için', inP: 0.1, outP: 0.5, fallbacks: false },
];
const DEFAULT_MODEL = MODELS[0].id;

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
export async function aiSettings() {
  return { key: await db.getMeta('aiKey', ''), model: await db.getMeta('aiModel', DEFAULT_MODEL) };
}

// ---------------- API ----------------
let sdkP = null;
const loadSdk = () => (sdkP ||= import('../vendor/anthropic/sdk.mjs').then((m) => m.Anthropic));

async function client(key) {
  const Anthropic = await loadSdk();
  return { Anthropic, c: new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true, maxRetries: 2 }) };
}

export async function testKey(key, model) {
  const { c } = await client(key);
  await c.models.retrieve(model); // ücretsiz: yalnızca anahtarın geçerli olduğunu doğrular
}

const pageText = (p) => (typeof p === 'string' ? p : p?.text || '');
const toB64 = (blob) =>
  new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1]);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });

async function shrinkImage(blob) {
  // 5 MB görsel sınırı için büyük fotoğrafları küçült.
  const bmp = await createImageBitmap(blob);
  const s = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * s);
  cv.height = Math.round(bmp.height * s);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  return new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.85));
}

// Ekleri API içerik bloklarına çevirir. PDF'ler dosyanın kendisiyle gider (taranmış sayfaları
// Claude kendisi okur); diğer belgeler çıkarılmış metinle, kayıtlı hesaplar rapor metniyle.
async function buildContent(item) {
  const blocks = [];
  const notes = [];
  for (const a of item.attachments || []) {
    if (a.type === 'calc') {
      const rec = (await db.getMeta('calcHistory', [])).find((h) => h.id === a.id);
      const m = rec && calcMarkdown(rec);
      if (!m) {
        notes.push(`"${a.title}" hesabı bulunamadı`);
        continue;
      }
      blocks.push({ type: 'document', source: { type: 'text', media_type: 'text/plain', data: m.md }, title: 'Kayıtlı hesap: ' + m.title });
      continue;
    }
    const doc = await db.getDoc(a.id);
    if (!doc) {
      notes.push(`"${a.title}" belgesi silinmiş`);
      continue;
    }
    const blob = await db.getFile(a.id);
    const title = `${doc.title}${doc.category ? ' (' + doc.category + ')' : ''}`;
    if (doc.kind === 'pdf' && blob && blob.size < 24e6 && (doc.pages?.length || 0) <= 600) {
      blocks.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: await toB64(blob) }, title });
    } else if (doc.kind === 'image' && blob) {
      let b = blob;
      if (b.size > 4.5e6 || !/^image\/(jpeg|png|gif|webp)$/.test(b.type)) b = await shrinkImage(b);
      blocks.push({ type: 'image', source: { type: 'base64', media_type: b.type, data: await toB64(b) } });
      blocks.push({ type: 'text', text: `(Yukarıdaki görsel: ${title})` });
    } else {
      const pages = doc.pages || [];
      const text = pages.map((p, i) => (pages.length > 1 ? `[Sayfa ${i + 1}]\n` : '') + pageText(p)).join('\n\n').trim();
      if (!text) {
        notes.push(`"${doc.title}" içinden metin çıkarılamadı`);
        continue;
      }
      blocks.push({ type: 'document', source: { type: 'text', media_type: 'text/plain', data: text }, title });
    }
  }
  const t = tpl(item.template);
  const parts = [];
  if (t.instr) parts.push(`Görev (${t.name}): ${t.instr}`);
  if (item.prompt) parts.push(item.prompt);
  if (!parts.length) parts.push('Eklenen belgeyi incele.');
  blocks.push({ type: 'text', text: parts.join('\n\n') });
  return { blocks, notes };
}

async function buildMessages(item, q) {
  // Devam sorularında önceki soru-cevaplar da gönderilir (zincir).
  const chain = [];
  let p = item.parent && q.find((x) => x.id === item.parent);
  while (p && chain.length < 10) {
    chain.unshift(p);
    p = p.parent && q.find((x) => x.id === p.parent);
  }
  const messages = [];
  const notes = [];
  for (const prev of chain) {
    if (prev.status !== 'tamam' || !prev.answer) continue;
    const c = await buildContent(prev);
    messages.push({ role: 'user', content: c.blocks }, { role: 'assistant', content: prev.answer });
  }
  const c = await buildContent(item);
  notes.push(...c.notes);
  messages.push({ role: 'user', content: c.blocks });
  return { messages, notes };
}

function systemPrompt() {
  const today = new Date().toLocaleDateString('tr-TR', { year: 'numeric', month: 'long', day: 'numeric' });
  return [
    { type: 'text', text: SKILL_TEXT, cache_control: { type: 'ephemeral' } },
    { type: 'text', text: `Bu konuşma kullanıcının telefonundaki "Çevre Mühendisliği Cep Asistanı" uygulamasından geliyor. Cevabın uygulamada Markdown olarak gösterilecek (başlık, liste, tablo, kalın yazı kullanabilirsin; HTML kullanma). Bugünün tarihi: ${today}.` },
  ];
}

const errText = (A, e) => {
  if (e instanceof A.AuthenticationError) return 'API anahtarı geçersiz. Ayarlar\'dan kontrol et.';
  if (e instanceof A.PermissionDeniedError) return 'Bu anahtarın bu modele izni yok (403).';
  if (e instanceof A.RateLimitError) return 'Kullanım sınırına takıldı (429). Biraz sonra tekrar dene.';
  if (e instanceof A.BadRequestError) return 'İstek reddedildi: ' + (e.error?.error?.message || e.message);
  if (e instanceof A.APIError && e.status === 402) return 'Hesapta kredi yok (Console → Billing).';
  if (e instanceof A.APIError && e.status) return `API hatası ${e.status}: ${e.error?.error?.message || e.message}`;
  return e?.message || String(e);
};
const isNetErr = (A, e) => e instanceof A.APIConnectionError || e instanceof A.APIConnectionTimeoutError || !navigator.onLine;

const listeners = new Set(); // açık ekranın canlı güncellenmesi
const emit = (id, data) => listeners.forEach((f) => f(id, data));

let processing = false;
export async function processQueue({ toast } = {}) {
  if (processing || !navigator.onLine) return;
  const { key, model } = await aiSettings();
  if (!key) return;
  processing = true;
  try {
    // Uygulama gönderim sırasında kapandıysa yarım kalan istekleri yeniden kuyruğa al.
    const q0 = await getQueue();
    if (q0.some((x) => x.status === 'gonderiliyor')) await setQueue(q0.map((x) => (x.status === 'gonderiliyor' ? { ...x, status: 'bekliyor' } : x)));
    for (;;) {
      const q = await getQueue();
      const item = q.slice().reverse().find((x) => x.status === 'bekliyor');
      if (!item) break;
      const r = await sendOne(item, q, key, item.model || model);
      emit(item.id, { done: true });
      if (r === 'net') break; // bağlantı koptu: kuyrukta kalsın
      if (r === 'ok') toast?.('🤖 Cevap geldi: ' + (item.prompt || tpl(item.template).name).slice(0, 40));
    }
  } finally {
    processing = false;
  }
}

async function sendOne(item, q, key, modelId) {
  const { Anthropic: A, c } = await client(key);
  const m = MODELS.find((x) => x.id === modelId) || MODELS[0];
  await updateItem(item.id, { status: 'gonderiliyor', model: m.id, error: '', sentAt: Date.now() });
  emit(item.id, {});
  let text = '';
  try {
    const { messages, notes } = await buildMessages(item, q);
    const params = {
      model: m.id,
      max_tokens: 32000,
      thinking: { type: 'adaptive' },
      output_config: { effort: item.template === 'serbest' ? 'medium' : 'high' },
      system: systemPrompt(),
      messages,
    };
    if (m.fallbacks) Object.assign(params, { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
    const stream = c.beta.messages.stream(params);
    stream.on('text', (delta) => {
      text += delta;
      emit(item.id, { partial: text });
    });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === 'refusal') {
      await updateItem(item.id, { status: 'hata', error: 'Model bu isteği güvenlik gerekçesiyle yanıtlamadı' + (msg.stop_details?.explanation ? ': ' + msg.stop_details.explanation : '.') });
      return 'err';
    }
    const answer = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    const u = msg.usage || {};
    const cost = ((u.input_tokens || 0) * m.inP + (u.cache_creation_input_tokens || 0) * m.inP * 1.25 + (u.cache_read_input_tokens || 0) * m.inP * 0.1 + (u.output_tokens || 0) * m.outP) / 1e6;
    await updateItem(item.id, {
      status: 'tamam',
      answer: answer + (msg.stop_reason === 'max_tokens' ? '\n\n> ⚠️ Cevap uzunluk sınırında kesildi. "Devam et" diye devam sorusu sorabilirsin.' : ''),
      notes,
      servedBy: msg.model,
      usage: { in: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0), out: u.output_tokens || 0, cost },
      doneAt: Date.now(),
    });
    return 'ok';
  } catch (e) {
    if (isNetErr(A, e)) {
      await updateItem(item.id, { status: 'bekliyor', error: 'Bağlantı koptu, internet gelince tekrar gönderilecek.' });
      return 'net';
    }
    await updateItem(item.id, { status: 'hata', error: errText(A, e), partial: text || undefined });
    return 'err';
  }
}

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
  bekliyor: ['⏳', 'Kuyrukta'],
  gonderiliyor: ['📡', 'Gönderiliyor'],
  tamam: ['✅', 'Cevaplandı'],
  hata: ['⚠️', 'Hata'],
  taslak: ['📄', 'Çevrimdışı taslak'],
  harici: ['📱', 'Claude uygulamasında soruldu'],
};

let draft = { template: 'serbest', prompt: '', attachments: [], parent: null };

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
  const [ic, st] = STATUS[it.status] || ['', it.status];
  const t = tpl(it.template);
  const atts = (it.attachments || []).map((a) => `<span class="chip att">${a.type === 'calc' ? '🧮' : '📄'} ${esc(a.title)}</span>`).join(' ');
  const body =
    it.status === 'tamam' || it.status === 'taslak'
      ? `<div class="md">${mdToHtml(it.answer)}</div>`
      : it.status === 'harici'
        ? `<p class="small muted">Cevabı Claude uygulamasından kopyalayıp buraya yapıştırırsan uygulamada saklanır (PDF, paylaşım, arama için).</p>
           <textarea class="input" rows="5" data-paste placeholder="Claude'un cevabını yapıştır…"></textarea>
           <div class="row" style="margin-top:6px"><button class="btn small primary" data-act="saveAns">💾 Cevabı kaydet</button></div>`
      : it.status === 'gonderiliyor'
        ? `<div class="md live">${it.partial ? mdToHtml(it.partial) : '<p class="muted">Claude düşünüyor…</p>'}</div>`
        : it.status === 'hata'
          ? `<p class="err">${esc(it.error || '')}</p>${it.partial ? `<details><summary>Yarım kalan cevap</summary><div class="md">${mdToHtml(it.partial)}</div></details>` : ''}`
          : `<p class="small muted">${navigator.onLine ? 'Sırası gelince gönderilecek.' : 'İnternet gelince otomatik gönderilecek.'}${it.error ? ' ' + esc(it.error) : ''}</p>`;
  const meta = [
    it.servedBy ? MODELS.find((m) => m.id === it.servedBy)?.name || (it.servedBy === 'app' ? 'Claude uygulaması (Pro)' : it.servedBy) : '',
    it.usage ? `${it.usage.in.toLocaleString('tr-TR')} + ${it.usage.out.toLocaleString('tr-TR')} token ≈ $${it.usage.cost.toFixed(3)}` : '',
  ].filter(Boolean).join(' · ');
  return `<div class="card aiitem" data-item="${it.id}">
    <details ${open ? 'open' : ''}><summary>
      <div class="aihead"><span>${ic} <b>${esc(t.name)}</b> <span class="small muted">${st} · ${fmtDate(it.doneAt || it.createdAt)}</span></span></div>
      <div class="small">${esc((it.prompt || '').slice(0, 140)) || '<span class="muted">(yalnızca ek)</span>'}</div>
    </summary>
    ${atts ? `<div style="margin:6px 0">${atts}</div>` : ''}
    ${it.notes?.length ? `<p class="small err">${it.notes.map(esc).join('; ')}</p>` : ''}
    <div class="aibody">${body}</div>
    ${meta ? `<p class="small muted">${esc(meta)}</p>` : ''}
    <div class="row" style="gap:6px;margin-top:8px">
      ${it.status === 'tamam' || it.status === 'taslak' ? `<button class="btn small" data-act="copy">📋 Kopyala</button><button class="btn small" data-act="share">📤 Paylaş</button><button class="btn small" data-act="print">🖨️ PDF</button>` : ''}
      ${it.status === 'tamam' ? `<button class="btn small" data-act="follow">↪️ Devam sorusu</button>` : ''}
      ${it.status === 'taslak' || it.status === 'hata' ? `<button class="btn small primary" data-act="send">🤖 Claude'a gönder</button>` : ''}
      ${it.status === 'bekliyor' ? `<button class="btn small" data-act="draftOf">📄 Taslak çıkar</button>` : ''}
      ${['bekliyor', 'hata', 'taslak', 'harici'].includes(it.status) ? `<button class="btn small" data-act="appShare">📱 ${it.status === 'harici' ? 'Tekrar paylaş' : 'Claude uygulamasında sor'}</button>` : ''}
      ${it.status !== 'gonderiliyor' ? `<button class="btn small danger" data-act="del">🗑️</button>` : ''}
    </div></details></div>`;
}

export async function viewAssistant(view, setTitle, q, toast) {
  setTitle('Asistan');
  const { key, model } = await aiSettings();
  const queue = await getQueue();
  const allDocs = (await db.allDocs()).filter((d) => d.status !== 'processing');
  const calcs = await savedCalcs();
  const t = tpl(draft.template);
  const parent = draft.parent && queue.find((x) => x.id === draft.parent);
  const waiting = queue.filter((x) => x.status === 'bekliyor').length;
  const mName = MODELS.find((m) => m.id === model)?.name || model;

  view.innerHTML = `
    ${!key ? `<a class="card banner" href="#/ayarlar"><b>🔑 Claude API anahtarı girilmemiş.</b><br><span class="small">📱 Claude uygulamasında sor düğmesiyle Pro hesabından sorabilirsin. API ile göndermek için Ayarlar'dan anahtar ekle; o zamana kadar sorular kuyrukta bekler.</span></a>` : ''}
    <div class="card">
      <div class="row" style="gap:6px">${TEMPLATES.map((x) => `<button class="chip ${x.id === draft.template ? 'on' : ''}" data-tpl="${x.id}">${x.ic} ${x.name}</button>`).join('')}</div>
      ${parent ? `<p class="small" style="margin:8px 0 0">↪️ Devam sorusu: <b>${esc((parent.prompt || tpl(parent.template).name).slice(0, 60))}</b> <button class="btn small" id="noParent">✕</button></p>` : ''}
      <textarea class="input" id="aiPrompt" rows="4" placeholder="${esc(t.ph)}" style="margin-top:8px">${esc(draft.prompt)}</textarea>
      <div id="atts" style="margin:6px 0">${draft.attachments.map((a, i) => `<span class="chip att">${a.type === 'calc' ? '🧮' : '📄'} ${esc(a.title)} <a href="#" data-rm="${i}" aria-label="Kaldır">✕</a></span>`).join(' ')}</div>
      <div class="row" style="gap:6px">
        <button class="btn small" id="addDoc">📄 Belge ekle</button>
        <button class="btn small" id="addCalc">🧮 Kayıtlı hesap ekle</button>
      </div>
      <div class="row" style="gap:6px;margin-top:10px">
        ${key ? '' : '<button class="btn primary" id="aiApp" title="Pro hesabınla, API anahtarı olmadan">📱 Claude uygulamasında sor</button>'}
        <button class="btn ${key ? 'primary' : ''}" id="aiSend">${navigator.onLine && key ? '🤖 Claude\'a gönder' : '⏳ Kuyruğa ekle'}</button>
        ${key ? '<button class="btn" id="aiApp" title="Pro hesabınla, API anahtarı olmadan">📱 Claude uygulamasında sor</button>' : ''}
        <button class="btn" id="aiDraft" title="İnternet ve yapay zekâ olmadan">📄 Çevrimdışı taslak</button>
      </div>
      <p class="small muted" style="margin:8px 0 0">Model: ${esc(mName)}${waiting ? ` · Kuyrukta ${waiting} istek` : ''}. API anahtarın yoksa 📱 ile Pro hesabından sorabilirsin.</p>
    </div>
    <div id="aiList">${queue.length ? queue.map((it, i) => itemCard(it, i === 0 || it.id === q.ac)).join('') : '<p class="muted" style="text-align:center">Henüz istek yok.</p>'}</div>`;

  const ta = view.querySelector('#aiPrompt');
  ta.addEventListener('input', () => (draft.prompt = ta.value));
  const rerender = () => viewAssistant(view, setTitle, {}, toast);

  view.querySelectorAll('[data-tpl]').forEach((b) =>
    b.addEventListener('click', () => {
      draft.template = b.dataset.tpl;
      rerender();
    })
  );
  view.querySelector('#noParent')?.addEventListener('click', () => {
    draft.parent = null;
    rerender();
  });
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
    parent: draft.parent,
    status,
  });
  const validate = () => {
    if (!ta.value.trim() && !draft.attachments.length) return 'Bir soru yaz ya da ek seç';
    if (t.needDoc && !draft.attachments.some((a) => a.type === 'doc')) return 'Bu şablon için bir belge ekle';
    return '';
  };
  const reset = () => (draft = { template: draft.template, prompt: '', attachments: [], parent: null });

  view.querySelector('#aiSend').addEventListener('click', async () => {
    const err = validate();
    if (err) return toast(err);
    const it = newItem('bekliyor');
    await setQueue([it, ...(await getQueue())]);
    reset();
    toast(navigator.onLine && key ? 'Gönderiliyor…' : 'Kuyruğa eklendi; internet gelince gönderilecek');
    await rerender();
    processQueue({ toast });
  });
  view.querySelector('#aiApp').addEventListener('click', async () => {
    const err = validate();
    if (err) return toast(err);
    const it = newItem('harici');
    if (!(await shareToClaudeApp(it, toast))) return;
    await setQueue([it, ...(await getQueue())]);
    reset();
    rerender();
  });
  view.querySelector('#aiDraft').addEventListener('click', async () => {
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
      case 'follow':
        draft = { template: 'serbest', prompt: '', attachments: [], parent: it.id };
        await rerender();
        view.querySelector('#aiPrompt').focus();
        window.scrollTo(0, 0);
        break;
      case 'send':
        await updateItem(id, { status: 'bekliyor', error: '', partial: undefined, answer: it.status === 'taslak' ? undefined : it.answer });
        await rerender();
        if (!key) toast('Önce Ayarlar\'dan API anahtarını gir');
        processQueue({ toast });
        break;
      case 'draftOf': {
        const d = { ...it, id: uid(), status: 'taslak', createdAt: Date.now() };
        d.answer = await offlineDraft(d);
        d.doneAt = Date.now();
        await setQueue([d, ...qq]);
        rerender();
        break;
      }
      case 'appShare': {
        if (!(await shareToClaudeApp(it, toast))) return;
        if (it.status === 'taslak') await setQueue([{ ...it, id: uid(), status: 'harici', answer: undefined, createdAt: Date.now(), doneAt: undefined }, ...qq]);
        else await updateItem(id, { status: 'harici', error: '', partial: undefined });
        rerender();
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
      case 'del':
        if (!confirm('Bu istek ve cevabı silinsin mi?')) return;
        await setQueue(qq.filter((x) => x.id !== id));
        rerender();
        break;
    }
  });

  // canlı akış: ekran açıkken gelen parçaları göster
  listeners.clear();
  listeners.add(async (id, data) => {
    if (!view.isConnected || !document.querySelector('#aiList')) return listeners.clear();
    const card = view.querySelector(`[data-item="${id}"]`);
    if (data.partial != null && card) {
      const live = card.querySelector('.aibody');
      live.innerHTML = `<div class="md live">${mdToHtml(data.partial)}</div>`;
      return;
    }
    const it = (await getQueue()).find((x) => x.id === id);
    if (card && it) {
      const open = card.querySelector('details')?.open;
      card.outerHTML = itemCard(it, open);
    }
  });
}

// ---------------- ayarlar kartı ----------------
export async function settingsCard(el, toast) {
  const { key, model } = await aiSettings();
  const mask = key ? key.slice(0, 10) + '…' + key.slice(-4) : '';
  el.innerHTML = `<h3>🤖 Claude API</h3>
    <p class="small">Asistanın cevap verebilmesi için Anthropic API anahtarı gerekir. Anahtar <b>yalnızca bu telefonda</b> saklanır; GitHub'a veya başka bir yere gitmez, sadece api.anthropic.com'a yapılan isteklerde kullanılır.</p>
    ${key ? `<p class="small">Kayıtlı anahtar: <code>${esc(mask)}</code></p>` : ''}
    <input class="input" id="aiKey" type="password" autocomplete="off" placeholder="${key ? 'Değiştirmek için yeni anahtar' : 'sk-ant-…'}">
    <label class="small" style="display:block;margin-top:8px">Model
      <select class="input" id="aiModel">${MODELS.map((m) => `<option value="${m.id}" ${m.id === model ? 'selected' : ''}>${m.name} — ${m.note} ($${m.inP}/$${m.outP} / 1M token)</option>`).join('')}</select></label>
    <div class="row" style="gap:6px;margin-top:8px">
      <button class="btn primary" id="aiSave">Kaydet ve dene</button>
      ${key ? '<button class="btn danger" id="aiDel">Anahtarı sil</button>' : ''}
    </div>
    <details class="small" style="margin-top:8px"><summary>Anahtarı nasıl alırım?</summary>
      <ol><li>console.anthropic.com adresinde hesap aç (claude.ai aboneliğinden ayrıdır).</li>
      <li>Billing bölümünden kredi yükle ve <b>aylık harcama limiti</b> koy.</li>
      <li>API Keys → Create Key. Anahtarı kopyalayıp buraya yapıştır.</li>
      <li>Telefon kaybolursa anahtarı Console'dan iptal et.</li></ol></details>`;
  el.querySelector('#aiModel').addEventListener('change', async (e) => {
    await db.setMeta('aiModel', e.target.value);
    toast('Model kaydedildi');
  });
  el.querySelector('#aiDel')?.addEventListener('click', async () => {
    if (!confirm('API anahtarı bu telefondan silinsin mi?')) return;
    await db.setMeta('aiKey', '');
    settingsCard(el, toast);
  });
  el.querySelector('#aiSave').addEventListener('click', async () => {
    const k = el.querySelector('#aiKey').value.trim();
    const m = el.querySelector('#aiModel').value;
    await db.setMeta('aiModel', m);
    if (!k) return toast(key ? 'Model kaydedildi' : 'Anahtar boş');
    if (!/^sk-ant-/.test(k)) return toast('Anahtar "sk-ant-" ile başlamalı');
    if (!navigator.onLine) {
      await db.setMeta('aiKey', k);
      toast('Kaydedildi (internet olmadığı için denenemedi)');
      return settingsCard(el, toast);
    }
    toast('Deneniyor…');
    try {
      await testKey(k, m);
      await db.setMeta('aiKey', k);
      toast('✅ Anahtar çalışıyor, kaydedildi');
      settingsCard(el, toast);
      processQueue({ toast });
    } catch (e) {
      const A = await loadSdk();
      toast('❌ ' + errText(A, e), 5000);
    }
  });
}
