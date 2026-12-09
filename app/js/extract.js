// Belgelerden metin çıkarma: PDF (pdf.js), Word (mammoth), TXT, fotoğraf.
// Metni olmayan (taranmış) PDF sayfaları ve fotoğraflar Türkçe OCR'dan (tesseract.js) geçer.
import * as pdfjsLib from '../vendor/pdfjs/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
const PDF_OPTS = {
  cMapUrl: new URL('../vendor/pdfjs/cmaps/', import.meta.url).href,
  cMapPacked: true,
  standardFontDataUrl: new URL('../vendor/pdfjs/standard_fonts/', import.meta.url).href,
};

const MIN_TEXT = 25; // bu kadar karakterden azsa sayfa "taranmış" kabul edilir

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Yüklenemedi: ' + src));
    document.head.appendChild(s);
  });
}

// ---------- OCR ----------
let ocrWorkerP = null;
let ocrProgress = null;
async function ocrWorker() {
  if (!ocrWorkerP) {
    ocrWorkerP = (async () => {
      if (!window.Tesseract) await loadScript(new URL('../vendor/tesseract/tesseract.min.js', import.meta.url).href);
      const base = new URL('../vendor/tesseract/', import.meta.url).href;
      return window.Tesseract.createWorker('tur', 1, {
        workerPath: base + 'worker.min.js',
        corePath: base + 'core',
        langPath: base + 'lang',
        gzip: true,
        workerBlobURL: false,
        logger: (m) => ocrProgress && m.status === 'recognizing text' && ocrProgress(m.progress),
      });
    })();
    ocrWorkerP.catch(() => (ocrWorkerP = null));
  }
  return ocrWorkerP;
}

export async function ocrImage(source, onPageProgress) {
  const w = await ocrWorker();
  ocrProgress = onPageProgress || null;
  try {
    const { data } = await w.recognize(source);
    return cleanText(data.text);
  } finally {
    ocrProgress = null;
  }
}

// ---------- PDF ----------
export async function openPdf(blob) {
  const data = new Uint8Array(await blob.arrayBuffer());
  return pdfjsLib.getDocument({ data, ...PDF_OPTS }).promise;
}

async function pdfPageText(page) {
  const tc = await page.getTextContent();
  let out = '';
  for (const it of tc.items) {
    out += it.str;
    if (it.hasEOL) out += '\n';
    else if (it.str && !it.str.endsWith(' ')) out += ' ';
  }
  return cleanText(out);
}

export async function renderPdfPage(pdf, n, canvas, targetWidth) {
  const page = await pdf.getPage(n);
  const vp1 = page.getViewport({ scale: 1 });
  const scale = targetWidth / vp1.width;
  const vp = page.getViewport({ scale });
  canvas.width = Math.floor(vp.width);
  canvas.height = Math.floor(vp.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return canvas;
}

/**
 * Belgeyi işler. doc.pages dizisini sayfa sayfa doldurur, her sayfadan sonra onSave çağrılır
 * (böylece uygulama kapanırsa kalınan yerden devam edilebilir).
 * onProgress(mesaj, 0..1)
 */
export async function processDoc(doc, blob, { onProgress = () => {}, onSave = async () => {}, ocr = true } = {}) {
  const kind = doc.kind;
  if (kind === 'pdf') {
    const pdf = await openPdf(blob);
    doc.pageCount = pdf.numPages;
    doc.pages = doc.pages || [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const existing = doc.pages[n - 1];
      if (existing && (existing.text.length >= MIN_TEXT || existing.ocr || !ocr)) continue;
      onProgress(`Sayfa ${n}/${pdf.numPages} okunuyor`, (n - 1) / pdf.numPages);
      let text = existing ? existing.text : await pdfPageText(await pdf.getPage(n));
      let isOcr = false;
      if (text.length < MIN_TEXT && ocr) {
        onProgress(`Sayfa ${n}/${pdf.numPages}: taranmış sayfa, OCR yapılıyor`, (n - 1) / pdf.numPages);
        const canvas = document.createElement('canvas');
        await renderPdfPage(pdf, n, canvas, 1800);
        text = await ocrImage(canvas, (p) =>
          onProgress(`Sayfa ${n}/${pdf.numPages}: OCR %${Math.round(p * 100)}`, (n - 1 + p) / pdf.numPages)
        );
        isOcr = true;
        canvas.width = canvas.height = 0;
      }
      doc.pages[n - 1] = { n, text, ocr: isOcr };
      await onSave(doc);
    }
    pdf.destroy();
  } else if (kind === 'image') {
    onProgress('Fotoğraf OCR ile okunuyor', 0);
    const text = await ocrImage(blob, (p) => onProgress(`OCR %${Math.round(p * 100)}`, p));
    doc.pages = [{ n: 1, text, ocr: true }];
    doc.pageCount = 1;
  } else if (kind === 'docx') {
    onProgress('Word belgesi okunuyor', 0);
    if (!window.mammoth) await loadScript(new URL('../vendor/mammoth/mammoth.browser.min.js', import.meta.url).href);
    const r = await window.mammoth.extractRawText({ arrayBuffer: await blob.arrayBuffer() });
    doc.pages = splitSections(cleanText(r.value));
    doc.pageCount = doc.pages.length;
  } else {
    onProgress('Metin okunuyor', 0);
    doc.pages = splitSections(cleanText(await readText(blob)));
    doc.pageCount = doc.pages.length;
  }
  doc.status = 'ready';
  doc.ocrPages = doc.pages.filter((p) => p.ocr).length;
  doc.charCount = doc.pages.reduce((a, p) => a + p.text.length, 0);
  onProgress('Tamamlandı', 1);
  await onSave(doc);
  return doc;
}

async function readText(blob) {
  const buf = await blob.arrayBuffer();
  let t = new TextDecoder('utf-8').decode(buf);
  if ((t.match(/�/g) || []).length > 3) t = new TextDecoder('windows-1254').decode(buf); // eski Türkçe kodlama
  return t;
}

// Uzun metni ~4000 karakterlik "bölüm"lere ayır (paragraf sınırlarından)
function splitSections(text) {
  const paras = text.split(/\n/);
  const pages = [];
  let cur = '';
  for (const p of paras) {
    if (cur.length + p.length > 4000 && cur) {
      pages.push(cur);
      cur = '';
    }
    cur += p + '\n';
  }
  if (cur.trim() || !pages.length) pages.push(cur);
  return pages.map((t, i) => ({ n: i + 1, text: t.trim(), ocr: false }));
}

function cleanText(t) {
  return (t || '')
    .replace(/\r/g, '')
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function kindOf(file) {
  const n = file.name.toLowerCase();
  if (file.type === 'application/pdf' || n.endsWith('.pdf')) return 'pdf';
  if (n.endsWith('.docx')) return 'docx';
  if (/^image\//.test(file.type) || /\.(jpe?g|png|webp|bmp|gif)$/.test(n)) return 'image';
  if (n.endsWith('.txt') || n.endsWith('.md') || file.type.startsWith('text/')) return 'text';
  return null;
}
