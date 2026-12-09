// Mevzuat güncellik takibi: GitHub'daki günlük Resmî Gazete taramasının sonucunu
// (data/guncellemeler.json) okur, okunmamışları ve kütüphanedeki belgelerle eşleşmeleri gösterir.
import { db } from './db.js';
import { esc, norm } from './search.js';

let data = null;

export async function fetchUpdates() {
  try {
    const r = await fetch('data/guncellemeler.json', { cache: 'no-store' });
    if (r.ok) {
      data = await r.json();
      await db.setMeta('rgData', data);
    }
  } catch {}
  if (!data) data = await db.getMeta('rgData', { items: [] });
  return data;
}

// Belge başlığından eşleşme anahtarı: "Su Kirliliği Kontrolü Yönetmeliği" → "su kirliligi kontrolu"
const STOP = /\b(yonetmeligi|yonetmelik|yonetmeligin|tebligi|teblig|kanunu|kanun|hakkinda|dair|iliskin|genelgesi|genelge|sartnamesi|sartname|resmi gazete|rg|son|guncel|degisiklik|pdf|docx?)\b/g;
export function docKey(title) {
  const k = norm(title).replace(/[^a-z0-9 ]/g, ' ').replace(STOP, ' ').replace(/\b\d+\b/g, ' ').replace(/\s+/g, ' ').trim();
  return k.split(' ').length >= 2 && k.length >= 8 ? k : null;
}
export function matchDocs(item, docs) {
  const t = norm(item.baslik).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ');
  return docs.filter((d) => {
    const k = docKey(d.title);
    return k && t.includes(k);
  });
}

export async function unseenCount() {
  const seen = new Set(await db.getMeta('rgSeen', []));
  return (data?.items || []).filter((x) => !seen.has(x.url));
}

export async function homeBanner(el, docs) {
  if (!data) await fetchUpdates();
  const un = await unseenCount();
  if (!un.length) {
    el.innerHTML = '';
    return;
  }
  const takip = un.filter((x) => x.seviye === 'takip').length;
  const kut = un.filter((x) => matchDocs(x, docs).length).length;
  el.innerHTML = `<a class="card banner" href="#/guncellemeler">
    <b>⚠️ ${un.length} yeni mevzuat yayını</b>
    <div class="small">${takip ? `${takip} tanesi takip listendeki mevzuatta değişiklik. ` : ''}${kut ? `<b>${kut} tanesi kütüphanendeki belgeleri etkileyebilir.</b>` : ''} Görmek için dokun.</div></a>`;
}

export async function viewUpdates(view, setTitle, docs, toast) {
  setTitle('Mevzuat güncellemeleri', true);
  await fetchUpdates();
  const seen = new Set(await db.getMeta('rgSeen', []));
  const items = data.items || [];
  const filt = location.hash.includes('tumu=1') ? items : items.filter((x) => x.seviye === 'takip' || !seen.has(x.url) || matchDocs(x, docs).length);
  const byDate = new Map();
  for (const it of filt) {
    if (!byDate.has(it.tarih)) byDate.set(it.tarih, []);
    byDate.get(it.tarih).push(it);
  }
  const fd = (s) => new Date(s + 'T12:00:00').toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'short' });
  view.innerHTML = `
    <div class="card small">
      <div>🗞 Kaynak: Resmî Gazete günlük fihristi (her sabah otomatik taranır).</div>
      <div class="muted">Son tarama: ${data.taramaZamani ? new Date(data.taramaZamani).toLocaleString('tr-TR') : '—'} · ${navigator.onLine ? 'çevrimiçi' : 'çevrimdışı (son indirilen liste)'}</div>
      <div class="row" style="margin-top:8px">
        <button class="btn small" id="allSeen">✓ Tümünü okundu say</button>
        <a class="btn small" href="#/guncellemeler${location.hash.includes('tumu=1') ? '' : '?tumu=1'}">${location.hash.includes('tumu=1') ? 'Sadece yeniler' : 'Tüm geçmiş (' + items.length + ')'}</a>
      </div>
    </div>
    ${
      filt.length
        ? [...byDate.entries()]
            .map(
              ([d, its]) => `<div class="card listcard"><h3 style="padding:12px 12px 0">${fd(d)}</h3><ul class="list">${its
                .map((it) => {
                  const md = matchDocs(it, docs);
                  return `<li class="item ${seen.has(it.url) ? 'seen' : ''}">
                  <div class="ic">${it.seviye === 'takip' ? '🔴' : '🟡'}</div>
                  <div class="body">
                    <div class="t">${esc(it.baslik)}</div>
                    <div class="s">${it.seviye === 'takip' ? `<span class="badge warn">takipte: ${esc((it.takip || []).join(', '))}</span>` : `<span class="badge">ilgili: ${esc((it.kelimeler || []).join(', '))}</span>`}<span class="badge">${esc(it.tur)}</span>${it.mukerrer ? '<span class="badge">mükerrer</span>' : ''}</div>
                    ${md.length ? `<div class="small" style="margin-top:4px">📚 Kütüphanende: ${md.map((x) => `<a href="#/belge/${x.id}">${esc(x.title)}</a>`).join(', ')} — güncel metni yüklemeyi unutma.</div>` : ''}
                    <div class="row" style="margin-top:6px"><a class="btn small" href="${esc(it.url)}" target="_blank" rel="noopener">Resmî Gazete'de aç ↗</a>
                    ${seen.has(it.url) ? '' : `<button class="btn small" data-seen="${esc(it.url)}">✓ Okundu</button>`}</div>
                  </div></li>`;
                })
                .join('')}</ul></div>`
            )
            .join('')
        : `<div class="empty"><div class="big">✅</div>Yeni yayın yok.${items.length ? '' : '<br><span class="small">Tarama verisi henüz yok; internete bağlıyken tekrar aç.</span>'}</div>`
    }
    <p class="muted small">Takip listesi: ${esc((data.takipListesi || []).join(' · '))}</p>`;
  const mark = async (urls) => {
    const s = new Set(await db.getMeta('rgSeen', []));
    urls.forEach((u) => s.add(u));
    await db.setMeta('rgSeen', [...s].slice(-2000));
  };
  view.querySelectorAll('[data-seen]').forEach((b) =>
    b.addEventListener('click', async () => {
      await mark([b.dataset.seen]);
      b.closest('.item').classList.add('seen');
      b.remove();
    })
  );
  view.querySelector('#allSeen').addEventListener('click', async () => {
    await mark(items.map((x) => x.url));
    toast('Tümü okundu olarak işaretlendi');
    viewUpdates(view, setTitle, docs, toast);
  });
}

// Belge ekranı için: bu belgeyle eşleşen yayınlar
export async function docUpdates(doc) {
  if (!data) data = await db.getMeta('rgData', { items: [] });
  const k = docKey(doc.title);
  if (!k || !data?.items) return [];
  return data.items.filter((it) => matchDocs(it, [doc]).length);
}
