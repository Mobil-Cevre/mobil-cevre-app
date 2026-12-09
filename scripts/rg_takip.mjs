// Resmî Gazete günlük fihristini tarar; takip listesindeki ve çevre mühendisliğiyle ilgili
// yayınları app/data/guncellemeler.json dosyasına yazar.
// Kullanım: node scripts/rg_takip.mjs [--gun 30]   (ilk çalıştırmada geriye dönük gün sayısı)
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const OUT = join(root, 'app/data/guncellemeler.json');
const LIST = JSON.parse(readFileSync(join(root, 'scripts/takip-listesi.json'), 'utf8'));
const BASE = 'https://www.resmigazete.gov.tr';
const UA = 'Mozilla/5.0 (compatible; mevzuat-takip/1.0)';

const MAP = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
export const norm = (s) =>
  [...String(s).toLocaleLowerCase('tr')].map((c) => MAP[c] || c).join('').replace(/\s+/g, ' ');

const decode = (s) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .replace(/^[–—-]+\s*/, '')
    .trim();

function turu(t) {
  const n = norm(t);
  if (/kanun/.test(n) && !/yonetmelik|teblig/.test(n)) return 'Kanun';
  if (/yonetmeli/.test(n)) return 'Yönetmelik';
  if (/teblig/.test(n)) return 'Tebliğ';
  if (/genelge/.test(n)) return 'Genelge';
  if (/karar/.test(n)) return 'Karar';
  return 'Diğer';
}

/** Fihrist HTML'inden yayın listesini çıkarır */
export function parseFihrist(html) {
  const items = [];
  const re = /<a[^>]*href="([^"]*\/eskiler\/\d{4}\/\d{2}\/\d{8}[^"]*-\d+\.(?:htm|pdf))"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const title = decode(m[2]);
    if (title.length < 8) continue;
    const url = m[1].startsWith('http') ? m[1] : BASE + (m[1].startsWith('/') ? '' : '/') + m[1];
    if (!items.some((x) => x.url === url)) items.push({ url, title });
  }
  return items;
}

/** Yayını sınıflandırır: takip (listede) > ilgili (anahtar kelime) > null */
export function classify(title) {
  const n = norm(title);
  const takip = LIST.takip.filter((t) => n.includes(norm(t.anahtar)));
  if (takip.length) return { seviye: 'takip', takip: takip.map((t) => t.ad) };
  if (LIST.haric_anahtarlar.some((h) => n.includes(h))) return null;
  const kel = LIST.ilgili_anahtarlar.filter((k) => new RegExp('(^|[^a-z])' + norm(k).trim() + '', 'i').test(n));
  if (kel.length) return { seviye: 'ilgili', kelimeler: kel.map((k) => k.trim()) };
  return null;
}

async function get(url) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
      if (r.ok) return await r.text();
      if (r.status === 404) return null;
    } catch (e) {
      if (i === 2) throw e;
    }
    await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
  }
  return null;
}

const ymd = (d) => d.toISOString().slice(0, 10);
function trToday() {
  // Türkiye saati (UTC+3)
  return new Date(Date.now() + 3 * 3600 * 1000);
}

async function main() {
  const gunArg = process.argv.indexOf('--gun');
  const backfill = gunArg > 0 ? +process.argv[gunArg + 1] : 30;
  const state = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { items: [] };
  const today = trToday();
  const start = state.sonTarih ? new Date(state.sonTarih + 'T00:00:00Z') : new Date(today.getTime() - backfill * 86400000);
  // son taranan günü de tekrar tara (mükerrer sayılar sonradan eklenebilir)
  const days = [];
  for (let d = new Date(start); ymd(d) <= ymd(today); d = new Date(d.getTime() + 86400000)) days.push(ymd(d));

  const known = new Set(state.items.map((x) => x.url));
  let yeni = 0, taranan = 0, hata = 0;
  for (const day of days) {
    const pages = [`${BASE}/fihrist?tarih=${day}`];
    try {
      const html = await get(pages[0]);
      if (!html) continue;
      // aynı günün mükerrer sayıları
      for (const mm of html.matchAll(new RegExp(`fihrist\\?tarih=${day}&(?:amp;)?mukerrer=(\\d+)`, 'g'))) {
        const u = `${BASE}/fihrist?tarih=${day}&mukerrer=${mm[1]}`;
        if (!pages.includes(u)) pages.push(u);
      }
      const all = [...parseFihrist(html)];
      for (const u of pages.slice(1)) {
        const h = await get(u);
        if (h) all.push(...parseFihrist(h).map((x) => ({ ...x, mukerrer: true })));
      }
      taranan += all.length;
      for (const it of all) {
        if (known.has(it.url)) continue;
        const c = classify(it.title);
        if (!c) continue;
        known.add(it.url);
        state.items.push({ tarih: day, baslik: it.title, url: it.url, tur: turu(it.title), mukerrer: !!it.mukerrer, ...c });
        yeni++;
      }
    } catch (e) {
      hata++;
      console.error(day, 'taranamadı:', e.message);
    }
  }
  // Son 400 gün, en yeni üstte
  const sinir = ymd(new Date(today.getTime() - 400 * 86400000));
  state.items = state.items.filter((x) => x.tarih >= sinir).sort((a, b) => (a.tarih < b.tarih ? 1 : a.tarih > b.tarih ? -1 : 0));
  if (hata < days.length) state.sonTarih = days[days.length - 1];
  state.taramaZamani = new Date().toISOString();
  state.takipListesi = LIST.takip.map((t) => t.ad);
  mkdirSync(join(root, 'app/data'), { recursive: true });
  writeFileSync(OUT, JSON.stringify(state, null, 1) + '\n');
  console.log(`${days.length} gün, ${taranan} yayın tarandı; ${yeni} yeni ilgili yayın. Hata: ${hata}`);
  if (hata === days.length) process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
