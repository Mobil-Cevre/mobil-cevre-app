// Hızlı cevap: yapay zekâ ve internet kullanmadan, uygulamadaki resmî tablolardan, kütüphanedeki
// belgelerden ve hesaplardan cevap üretir. Yorum yapmaz; bulduğunu kaynağıyla gösterir.
// Dönen: { md, found } — md, md.js ile gösterilen Markdown.
import { loadTables, cellNum, searchTables } from './tables.js';
import { norm, search } from './search.js';
import { CALCS } from './calcview.js';
import { db } from './db.js';

// Normalleştirme: küçük harf, Türkçe karakter sadeleştirme, alt simge rakamı
const N = (s) => norm(String(s ?? '')).replace(/₅/g, '5').replace(/\s+/g, ' ').trim();
// Tablo satırı adı için: parantez, virgül, yıldız kaldırılır
const rowName = (s) => ' ' + N(s).replace(/[()[\],;:*]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
const words = (s) => N(s).split(/[^a-z0-9.]+/).filter(Boolean);

// Parametre sözlüğü: ad ve sorudaki / tablodaki olası yazımları (normalleştirilmiş)
export const PARAMS = [
  ['KOİ', ['koi', 'kimyasal oksijen ihtiyaci', 'cod']],
  ['BOİ₅', ['boi5', 'boi', 'biyokimyasal oksijen ihtiyaci', 'bod']],
  ['AKM', ['akm', 'askida kati madde', 'tss']],
  ['pH', ['ph']],
  ['Toplam azot', ['toplam azot', 'toplam n', 'tn']],
  ['Toplam fosfor', ['toplam fosfor', 'toplam p', 'tp']],
  ['Amonyum azotu', ['amonyum azotu', 'amonyum', 'nh4 n', 'nh4']],
  ['Yağ ve gres', ['yag ve gres', 'yag gres', 'yag-gres']],
  ['Sıcaklık', ['sicaklik']],
  ['Renk', ['renk']],
  ['Balık biyodeneyi (ZSF)', ['balik biyodeneyi', 'zsf', 'biyodeney']],
  ['Krom (Cr⁶⁺)', ['krom +6', 'krom cr+6', 'cr+6', 'cr6']],
  ['Toplam krom', ['toplam krom', 'krom']],
  ['Kurşun', ['toplam kursun', 'kursun']],
  ['Kadmiyum', ['toplam kadmiyum', 'kadmiyum']],
  ['Cıva', ['toplam civa', 'civa']],
  ['Bakır', ['toplam bakir', 'bakir']],
  ['Çinko', ['toplam cinko', 'cinko']],
  ['Nikel', ['toplam nikel', 'nikel']],
  ['Demir', ['toplam demir', 'demir']],
  ['Arsenik', ['arsenik']],
  ['Siyanür', ['toplam siyanur', 'serbest siyanur', 'siyanur']],
  ['Bor', ['bor']],
  ['Florür', ['florur']],
  ['Sülfür', ['toplam sulfur', 'sulfur']],
  ['Sülfat', ['sulfat']],
  ['Sülfit', ['sulfit']],
  ['Fenol', ['fenol', 'fenoller', 'toplam fenol']],
  ['Klorür', ['klorur']],
  ['Serbest klor', ['serbest klor', 'aktif klor']],
  ['Yüzey aktif maddeler', ['yuzey aktif', 'mbas', 'deterjan']],
  ['Alüminyum', ['aluminyum']],
  ['Mangan', ['mangan']],
  ['Kalay', ['kalay']],
  ['Gümüş', ['gumus']],
  ['Baryum', ['baryum']],
  ['Kobalt', ['kobalt']],
  ['Selenyum', ['selenyum']],
  ['Petrol kökenli yağlar', ['petrol kokenli', 'katran ve petrol', 'hidrokarbon']],
];
const aliasRe = (a) => new RegExp(`(^|[^a-z0-9+])${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`);

// Sorudaki parametreler ve varsa yanlarındaki ölçüm değerleri ("KOİ 300", "pH=7,5")
export function parseParams(question) {
  const q = N(question);
  const out = [];
  const taken = [];
  for (const [name, aliases] of PARAMS) {
    for (const a of aliases) {
      const m = aliasRe(a).exec(q);
      if (!m) continue;
      const start = m.index + m[1].length;
      if (taken.some(([s, e]) => start >= s && start < e)) continue; // "toplam krom" içindeki "krom" ikinci kez sayılmaz
      const end = start + a.length;
      taken.push([start, end]);
      const v = q.slice(end).match(/^\s*(?:\(?\s*mg\/l\s*\)?)?\s*[:=]?\s*(-?\d+(?:[.,]\d+)?)(?![\d.,]*\s*(?:m3|m³|kisi|nufus))/);
      out.push({ name, aliases, value: v ? cellNum(v[1]) : undefined });
      break;
    }
  }
  return out;
}

export function rowMatches(row, aliases) {
  const r = rowName(row[0]);
  return aliases.some((a) => r.startsWith(' ' + a + ' ') || r.includes(' ' + a + ' '));
}

// Soruda geçen sektör / konu kelimeleriyle tablo başlıkları arasındaki ortak kelime sayısı
const STOP = new Set(
  'tablo tablosu tablodaki limit limiti limitleri deger degeri degerleri sinir siniri nedir nedır kac kactir ne nasil hangi hangisi icin olan olarak ile ve veya mi mu midir mudur uygun uygunmu gore deşarj desarj desarji atiksu atiksuyu atiksulari standart standarti standartlari mg saatlik kompozit numune parametre yonetmelik yonetmeligi skky sanayi sanayii sanayisi tesis tesisi tesisleri su suyu sulari sular suyun suyunun genel'.split(' ')
);
const PARAM_WORDS = new Set(PARAMS.flatMap(([, a]) => a.flatMap((x) => x.split(' '))));
function topicWords(question) {
  return words(question).filter((w) => w.length >= 3 && !STOP.has(w) && !PARAM_WORDS.has(w) && !/^\d/.test(w));
}
function sharePrefix(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}
function wordHit(qw, tw) {
  if (qw === tw) return true;
  const p = sharePrefix(qw, tw);
  return p >= 5 || (p >= 4 && p === Math.min(qw.length, tw.length));
}
function titleScore(t, tw) {
  const title = words(t.title);
  return tw.filter((w) => title.some((x) => wordHit(w, x))).length;
}

// "≤ 50", "51-200", ">10000", "≥100000" aralığı içinde mi?
function inRange(cell, v) {
  const s = String(cell).replace(/\s/g, '').replace(/\./g, '');
  let m;
  if ((m = s.match(/^(?:≤|<=)(\d+)/))) return v <= +m[1];
  if ((m = s.match(/^<(\d+)/))) return v < +m[1];
  if ((m = s.match(/^(?:≥|>=)(\d+)/))) return v >= +m[1];
  if ((m = s.match(/^>(\d+)/))) return v > +m[1];
  if ((m = s.match(/^(\d+)[-–](\d+)/))) return v >= +m[1] && v <= +m[2];
  return false;
}

// Limit hücresiyle ölçüm karşılaştırması: "6-9" aralık, diğerleri üst sınır
function compare(raw, v) {
  const s = String(raw).replace(/\s/g, '').replace(/\*+$/, '');
  const r = s.match(/^(\d+(?:[.,]\d+)?)[-–](\d+(?:[.,]\d+)?)$/);
  if (r) {
    const a = cellNum(r[1]), b = cellNum(r[2]);
    return v >= a && v <= b ? '✅ uygun' : '❌ aralık dışı';
  }
  const lim = cellNum(s);
  if (!isFinite(lim)) return '— (sayısal değil)';
  return v <= lim ? '✅ uygun' : `❌ aşıyor (${Math.round((v / lim) * 100)} %)`;
}

const star = (s) => String(s).replace(/\*/g, '\\*'); // dipnot yıldızları italik sanılmasın
const cell = (s) => star(String(s ?? '').replace(/\|/g, '/').replace(/\n/g, ' ').trim() || '—');
const link = (t) => `[${t.source?.tablo || 'Tabloyu aç'} – aç](#/tablo/${encodeURIComponent(t.id)})`;
const srcOf = (t) => [t.source?.mevzuat, t.source?.tablo, t.source?.rg ? 'RG ' + t.source.rg : ''].filter(Boolean).join(' · ');

function tableMd(t, rows, maxRows = 40) {
  const L = ['| ' + t.columns.map(cell).join(' | ') + ' |', '|' + t.columns.map(() => '---|').join('')];
  for (const r of rows.slice(0, maxRows)) L.push('| ' + r.map(cell).join(' | ') + ' |');
  if (rows.length > maxRows) L.push('', `*… ${rows.length - maxRows} satır daha — tablonun tamamı için aç.*`);
  return L.join('\n');
}
function notesMd(t, rows) {
  // Gösterilen satırlarda dipnot işareti varsa (ya da başlıkta) tablo notları da verilir
  const starred = /\*/.test(t.title) || rows.some((r) => r.some((c) => /\*/.test(String(c))));
  return starred && t.notes?.length ? t.notes.map((n) => '> ' + star(n)).join('\n\n') : '';
}

function tableAnswer(t, params, intro) {
  const L = [];
  if (intro) L.push(intro, '');
  L.push(`### ${star(t.title)}`, `*${srcOf(t)}*`, '');
  const rows = params.length ? t.rows.filter((r) => params.some((p) => rowMatches(r, p.aliases))) : t.rows;
  const measured = params.filter((p) => p.value !== undefined && isFinite(p.value));
  if (measured.length && t.kind === 'limit') {
    const vcols = t.columns.map((c, i) => i).filter((i) => i >= 2);
    L.push('| Parametre | Ölçüm | ' + vcols.map((i) => cell(t.columns[i])).join(' | ') + ' | Sonuç |', '|---|---|' + vcols.map(() => '---|').join('') + '---|');
    for (const p of measured) {
      const r = t.rows.find((x) => rowMatches(x, p.aliases));
      if (!r) {
        L.push(`| ${p.name} | ${p.value} | ${vcols.map(() => '—').join(' | ')} | tabloda yok |`);
        continue;
      }
      const res = vcols.map((i) => compare(r[i], p.value));
      L.push(`| ${cell(r[0])} (${cell(r[1]).replace(/^\((.*)\)$/, '$1')}) | ${p.value} | ${vcols.map((i) => cell(r[i])).join(' | ')} | ${[...new Set(res)].join(' / ')} |`);
    }
    L.push('', '*Karşılaştırma tek ölçüme göredir; numune türünün (2 saatlik / 24 saatlik kompozit, anlık) tablodaki sütunla aynı olduğundan emin ol.*');
  } else if (rows.length) {
    L.push(tableMd(t, rows));
  } else {
    L.push(`Bu tabloda ${params.map((p) => p.name).join(', ')} satırı yok. Tablodaki parametreler: ${t.rows.map((r) => cell(r[0])).slice(0, 30).join(', ')}.`);
  }
  const nm = notesMd(t, rows.length ? rows : t.rows);
  if (nm) L.push('', nm);
  L.push('', link(t));
  return L.join('\n');
}

// ---------------- numune alma sıklığı ----------------
function samplingAnswer(q, tables) {
  if (!/numune/.test(q) || !/(sikli|siklik|kac (kez|kere|defa)|ne zaman|periyo|araligi)/.test(q)) return null;
  const ta = tables.find((t) => t.id === 'skky-iut-1.a');
  const tb = tables.find((t) => t.id === 'skky-iut-1.b');
  if (!ta || !tb) return null;
  const evsel = /(evsel|kentsel|esdeger|nufus|\ben\b|kisi)/.test(q) && !/endustri/.test(q);
  const t = evsel ? tb : ta;
  const num = q.match(/(\d[\d.,]*)\s*(m3|m³|m 3|ton|kisi|en\b|esdeger|nufus)?/);
  let v = num ? cellNum(num[1].replace(/\.(?=\d{3}\b)/g, '')) : NaN;
  if (isFinite(v)) {
    const r = t.rows.find((x) => inRange(x[0], v));
    if (r) {
      const L = [
        `**${evsel ? 'Eşdeğer nüfus' : 'Debi'} ${v.toLocaleString('tr-TR')} ${evsel ? 'EN' : 'm³/gün'}** için:`,
        '',
        `- İç izleme (işletmenin kendisi): **${r[1]}**`,
        `- İl Müdürlüğü denetimi (asgari): **${r[2]}**`,
        '',
        `### ${t.title}`,
        `*${srcOf(t)}*`,
        '',
        tableMd(t, [r]),
      ];
      const nm = t.notes?.length ? t.notes.map((n) => '> ' + star(n)).join('\n\n') : '';
      if (nm) L.push('', nm);
      if (evsel && v < 2000) L.push('', '*2000 EN altı için tabloda satır yok.*');
      L.push('', link(t));
      return L.join('\n');
    }
  }
  return [
    `Numune alma sıklığı ${evsel ? 'eşdeğer nüfusa' : 'debiye'} göre değişir. Değeri de yazarsan satırı bulurum (ör. "numune alma sıklığı 800 m³/gün").`,
    '',
    tableAnswer(t, []),
    '',
    evsel ? link(ta) : link(tb),
  ].join('\n');
}

// ---------------- madde metni ----------------
async function articleAnswer(question) {
  const m = N(question).match(/madde\s*(\d+)/);
  if (!m) return null;
  const no = m[1];
  const tw = topicWords(question).filter((w) => w !== 'madde' && w !== 'maddesi');
  const re = new RegExp(`(?:^|\\n)\\s*(?:MADDE|Madde)\\s+${no}\\s*[-–—]`, '');
  const hits = [];
  for (const d of await db.allDocs()) {
    if (!d.pages?.length) continue;
    const titleW = words(d.title + ' ' + (d.fileName || ''));
    const score = tw.filter((w) => titleW.some((x) => wordHit(w, x))).length + (/skky|su kirlili/.test(N(question)) && /su kirlili|skky/.test(N(d.title)) ? 2 : 0);
    for (let i = 0; i < d.pages.length; i++) {
      const text = d.pages[i].text || '';
      const mm = re.exec(text);
      if (!mm) continue;
      let body = text.slice(mm.index);
      // madde sonraki sayfaya taşabilir
      if (d.pages[i + 1]) body += '\n' + d.pages[i + 1].text;
      const end = body.slice(5).search(/\n\s*(?:MADDE|Madde)\s+\d+\s*[-–—]/);
      body = (end > 0 ? body.slice(0, end + 5) : body).trim().slice(0, 3000);
      hits.push({ d, page: i + 1, body, score });
      break;
    }
  }
  if (!hits.length) return `Kütüphanendeki belgelerde "MADDE ${no}" bulunamadı. Mevzuatın metnini Kütüphane'ye eklediysen adını da yaz (ör. "SKKY madde ${no}").`;
  hits.sort((a, b) => b.score - a.score);
  const best = hits.filter((h) => h.score === hits[0].score).slice(0, 2);
  const L = [];
  for (const h of best) {
    L.push(`### ${h.d.title} – Madde ${no}`, `*s. ${h.page}* · [Belgede aç](#/belge/${encodeURIComponent(h.d.id)}?p=${h.page})`, '');
    L.push(h.body.split('\n').map((l) => l.trim()).filter(Boolean).join('\n\n'));
    L.push('');
  }
  const others = hits.filter((h) => !best.includes(h)).slice(0, 5);
  if (others.length) L.push('Aynı madde numarası şu belgelerde de var: ' + others.map((h) => `[${h.d.title}](#/belge/${encodeURIComponent(h.d.id)}?p=${h.page})`).join(', '));
  return L.join('\n');
}

// ---------------- hesap önerisi ----------------
function calcSuggestions(question) {
  const tw = topicWords(question);
  const q = N(question);
  const want = /(hesap|hesapla|boyutlandir|tasarla|kac m3|kac m³|ne kadar|cap|hacim|debi|projeksiyon)/.test(q);
  return CALCS.map((c) => ({ c, s: tw.filter((w) => words(c.title + ' ' + (c.desc || '')).some((x) => wordHit(w, x))).length }))
    .filter((x) => x.s >= (want ? 1 : 2))
    .sort((a, b) => b.s - a.s)
    .slice(0, 3)
    .map((x) => x.c);
}

// ---------------- ana fonksiyon ----------------
export async function quickAnswer(question) {
  const q = N(question);
  const tables = await loadTables();
  const parts = [];

  const samp = samplingAnswer(q, tables);
  if (samp) parts.push(samp);

  const art = await articleAnswer(question);
  if (art) parts.push(art);

  const params = parseParams(question);
  const tw = topicWords(question);

  // Tablo numarası açıkça yazıldıysa
  const tn = q.match(/tablo\s*[-:]?\s*(\d+(?:\.\d+)*(?:\.?[a-z])?)\b/);
  let shown = [];
  if (!samp && tn) {
    const want = 'tablo ' + tn[1].replace(/\s/g, '');
    const cand = tables.filter((t) => N(t.source?.tablo || '') === want || N(t.title).startsWith(want + ':') || N(t.title).startsWith(want + ' '));
    // Aynı numara birden çok mevzuatta olabilir: konu kelimesiyle daralt
    const pick = cand.length > 1 && tw.length ? cand.filter((t) => words(t.source?.mevzuat || '').some((x) => tw.some((w) => wordHit(w, x)))) : cand;
    shown = (pick.length ? pick : cand).slice(0, 3);
    for (const t of shown) parts.push(tableAnswer(t, params));
    if (!cand.length) parts.push(`"${want.replace('tablo', 'Tablo')}" uygulamadaki resmî tablolarda yok.`);
  }

  // Sektör / konu + parametre
  if (!samp && !shown.length && (params.length || tw.length)) {
    const scored = tables
      .map((t) => ({ t, s: titleScore(t, tw) + (params.length && t.rows.some((r) => params.some((p) => rowMatches(r, p.aliases))) ? 0.5 : 0) }))
      .filter((x) => x.s >= 1)
      .sort((a, b) => b.s - a.s);
    const top = scored.filter((x) => x.s === scored[0]?.s).map((x) => x.t);
    if (top.length && top.length <= 3) {
      shown = top;
      for (const t of top) parts.push(tableAnswer(t, params));
      const near = scored.filter((x) => !top.includes(x.t)).slice(0, 4).map((x) => x.t);
      if (near.length) parts.push('Benzer tablolar: ' + near.map((t) => `[${t.title}](#/tablo/${encodeURIComponent(t.id)})`).join(' · '));
    } else if (top.length > 3) {
      parts.push(
        `Sorun ${top.length} tabloyla eşleşti; hangisi olduğunu daraltmak için sektörü ya da tablo numarasını yaz. Eşleşenler:\n\n` +
          top.slice(0, 12).map((t) => `- [${t.title}](#/tablo/${encodeURIComponent(t.id)})`).join('\n')
      );
      shown = top;
    } else if (params.length) {
      const withP = tables.filter((t) => t.kind === 'limit' && t.rows.some((r) => params.some((p) => rowMatches(r, p.aliases))));
      if (withP.length) {
        const common = ['skky-21.1', 'skky-19', 'skky-22'].map((id) => withP.find((t) => t.id === id)).filter(Boolean);
        parts.push(
          `**${params.map((p) => p.name).join(', ')}** limiti sektöre ve alıcı ortama göre değişir (${withP.length} tabloda var). Sektörü de yaz, ör. "süt sanayi ${params[0].name} limiti" ya da "Tablo 21.1 ${params[0].name}".`
        );
        const show = withP.length <= 3 ? withP : common;
        for (const t of show) parts.push(tableAnswer(t, params));
        if (withP.length > 3) parts.push('Bu parametrenin geçtiği diğer tablolar: ' + withP.filter((t) => !show.includes(t)).slice(0, 15).map((t) => `[${t.source?.tablo || t.title}](#/tablo/${encodeURIComponent(t.id)})`).join(' · ') + (withP.length - show.length > 15 ? ' …' : ''));
        shown = show;
      }
    }
  }

  // Hesap önerileri
  const calcs = calcSuggestions(question);
  if (calcs.length) parts.push('**İlgili hesaplar:** ' + calcs.map((c) => `[🧮 ${c.title}](#/hesap/${c.id})`).join(' · '));

  // Kütüphane
  const hits = question.trim() ? search(question, { limit: 4 }) : [];
  const tHits = !shown.length && !samp ? searchTables(tables, question, 5) : [];
  if (!parts.length && tHits.length)
    parts.push('**Tablolarda geçen satırlar:**\n\n' + tHits.map((h) => `- [${h.table.title}](#/tablo/${encodeURIComponent(h.table.id)}?row=${h.row}): ${h.table.rows[h.row].map(cell).join(' · ')}`).join('\n'));
  if (hits.length && !art)
    parts.push(
      '**Kütüphanende geçtiği yerler:**\n\n' +
        hits.map((h) => `- [${h.title}, s. ${h.page}](#/belge/${encodeURIComponent(h.docId)}?p=${h.page}): ${h.snippet.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').slice(0, 200)}…`).join('\n')
    );

  const found = parts.length > 0;
  if (!found) parts.push('Uygulamadaki tablolarda, belgelerde ve hesaplarda bu soruya uyan bir şey bulamadım. Yorum gerektiren sorular için **📱 Claude\'a sor** düğmesini kullan.');
  parts.push('---', '*Bu cevap yapay zekâ kullanılmadan, uygulamadaki resmî tablolardan ve kütüphanendeki belgelerden derlendi. Değerleri kaynak tablodan kontrol et.*');
  return { md: parts.join('\n\n'), found };
}
