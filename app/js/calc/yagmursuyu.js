import { R, C, fmt, G, bisect, manningPartial, DN_KANAL } from './core.js';

// Literatür akış katsayıları (orta değerler)
const CPRE = [['Çatı', 0.9], ['Asfalt', 0.85], ['Beton', 0.88], ['Parke/kilit taş', 0.7], ['Çakıl', 0.3], ['Park/çim (düz)', 0.15], ['Çim (eğimli/killi)', 0.3], ['Orman', 0.15]];
const ALAN = [
  ['Çatılar', 2, 0.9],
  ['Asfalt yollar', 3, 0.85],
  ['Kaldırım / parke', 1.5, 0.7],
  ['Yeşil alan', 3, 0.15],
  ['Diğer', 0, 0.3],
];

export default [
  {
    id: 'akis-katsayisi',
    group: 'yagmursuyu',
    title: 'Ağırlıklı akış katsayısı',
    desc: 'Farklı yüzey türlerinden oluşan havza için alan ağırlıklı C.',
    inputs: ALAN.flatMap(([ad, a, c], i) => [
      { id: 'A' + i, label: `${ad} – alan`, unit: 'ha', def: a },
      { id: 'C' + i, label: `${ad} – C`, def: c, presets: CPRE },
    ]),
    compute(v) {
      let A = 0, CA = 0;
      const rows = [];
      ALAN.forEach(([ad], i) => {
        const a = v['A' + i], c = v['C' + i];
        A += a;
        CA += a * c;
        if (a > 0) rows.push([ad, fmt(a), fmt(c), fmt(a * c)]);
      });
      return {
        results: [R('Toplam alan', A, 'ha'), R('Σ C·A', CA, 'ha'), R('Ağırlıklı C', CA / A, '', { main: true, d: 3 })],
        table: { head: ['Yüzey', 'A (ha)', 'C', 'C·A'], rows },
        steps: [`Cw = Σ(Ci·Ai)/ΣAi = ${fmt(CA)}/${fmt(A)} = ${fmt(CA / A, 3)}`],
        notes: ['Hazır C değerleri literatür orta değerleridir; eğim, zemin ve tekerrür süresine göre değişir.'],
      };
    },
  },
  {
    id: 'rasyonel',
    group: 'yagmursuyu',
    title: 'Rasyonel metot (Q = C·i·A)',
    desc: 'Yağmursuyu pik debisi. Yağış şiddetini doğrudan veya kendi şiddet-süre-tekerrür (IDF) katsayılarınla gir.',
    inputs: [
      { id: 'C', label: 'Akış katsayısı C', def: 0.55, presets: CPRE },
      { id: 'A', label: 'Havza alanı', unit: 'ha', def: 10 },
      { id: 'mod', label: 'Yağış şiddeti', type: 'select', def: 'direkt', options: [['direkt', 'Doğrudan gir'], ['idf', 'IDF formülü: i = a/(t + b)^c']] },
      { id: 'birim', label: 'Şiddet birimi', type: 'select', def: 'mm', options: [['mm', 'mm/saat'], ['ls', 'L/s·ha']] },
      { id: 'i', label: 'Yağış şiddeti i', def: 80, show: (v) => v.mod === 'direkt', help: 'Toplanma süresi ve tekerrür süresine karşılık gelen değer' },
      { id: 'a', label: 'IDF katsayısı a', def: 1500, show: (v) => v.mod === 'idf' },
      { id: 'b', label: 'IDF katsayısı b', unit: 'dk', def: 10, show: (v) => v.mod === 'idf' },
      { id: 'c', label: 'IDF üssü c', def: 0.8, show: (v) => v.mod === 'idf' },
      { id: 't', label: 'Yağış süresi = toplanma süresi tc', unit: 'dk', def: 15, show: (v) => v.mod === 'idf' },
      { id: 'cf', label: 'Tekerrür düzeltme katsayısı', def: 1.0, help: 'Yüksek tekerrürlerde C artırımı (ör. 1,1–1,25)' },
    ],
    compute(v) {
      let i = v.mod === 'idf' ? v.a / Math.pow(v.t + v.b, v.c) : v.i;
      const imm = v.birim === 'ls' ? i / 2.7778 : i;
      const Ce = Math.min(1, v.C * v.cf);
      const Q = (Ce * imm * v.A) / 360;
      return {
        results: [
          R('Yağış şiddeti', imm, 'mm/saat'),
          R('Yağış şiddeti', imm * 2.7778, 'L/s·ha'),
          R('Kullanılan C', Ce, '', { d: 3 }),
          R('Pik debi Q', Q * 1000, 'L/s', { main: true }),
          R('Pik debi Q', Q, 'm³/s'),
          R('Birim debi', (Q * 1000) / v.A, 'L/s·ha'),
        ],
        steps: [
          v.mod === 'idf' ? `i = a/(t + b)^c = ${fmt(v.a)}/(${fmt(v.t)} + ${fmt(v.b)})^${fmt(v.c)} = ${fmt(i)} ${v.birim === 'ls' ? 'L/s·ha' : 'mm/saat'}` : `i = ${fmt(i)} ${v.birim === 'ls' ? 'L/s·ha' : 'mm/saat'}`,
          `Q = C·i·A/360 = ${fmt(Ce, 3)}·${fmt(imm)}·${fmt(v.A)}/360 = ${fmt(Q)} m³/s  (i: mm/saat, A: ha)`,
        ],
        notes: ['Rasyonel metot küçük havzalar için uygundur (genelde < 80–200 ha). Büyük havzalarda hidrograf yöntemleri kullanın.'],
      };
    },
  },
  {
    id: 'toplanma',
    group: 'yagmursuyu',
    title: 'Toplanma süresi (tc)',
    desc: 'Yüzeyde akış (Kirpich veya giriş süresi) + kanalda akış süresi.',
    inputs: [
      { id: 'mod', label: 'Yüzeyde akış süresi', type: 'select', def: 'kirpich', options: [['kirpich', 'Kirpich formülü'], ['giris', 'Giriş süresini doğrudan gir']] },
      { id: 'L', label: 'En uzun akış yolu', unit: 'm', def: 800, show: (v) => v.mod === 'kirpich' },
      { id: 'H', label: 'Kot farkı (yol boyunca)', unit: 'm', def: 12, show: (v) => v.mod === 'kirpich' },
      { id: 'tg', label: 'Giriş süresi', unit: 'dk', def: 10, kabul: true, show: (v) => v.mod === 'giris', help: 'Kentsel alanlarda genelde 5–15 dk' },
      { id: 'Lk', label: 'Kanal/boru boyu', unit: 'm', def: 600 },
      { id: 'vk', label: 'Kanalda akış hızı', unit: 'm/s', def: 1.5 },
      { id: 'tmin', label: 'Minimum tc', unit: 'dk', def: 5, kabul: true },
    ],
    compute(v) {
      let ty, steps = [];
      if (v.mod === 'kirpich') {
        const S = v.H / v.L;
        ty = 0.0195 * Math.pow(v.L, 0.77) * Math.pow(S, -0.385);
        steps.push(`S = H/L = ${fmt(v.H)}/${fmt(v.L)} = ${fmt(S, 4)};  ty = 0,0195·L^0,77·S^(−0,385) = ${fmt(ty)} dk`);
      } else {
        ty = v.tg;
        steps.push(`Giriş süresi = ${fmt(ty)} dk`);
      }
      const tk = v.Lk / v.vk / 60;
      const tc = Math.max(v.tmin, ty + tk);
      steps.push(`tk = Lk/v = ${fmt(v.Lk)}/${fmt(v.vk)}/60 = ${fmt(tk)} dk;  tc = max(${fmt(v.tmin)} ; ${fmt(ty)} + ${fmt(tk)}) = ${fmt(tc)} dk`);
      return {
        results: [R('Yüzeyde akış süresi', ty, 'dk'), R('Kanalda akış süresi', tk, 'dk'), R('Toplanma süresi tc', tc, 'dk', { main: true })],
        steps,
        notes: ['Kirpich formülü kırsal küçük havzalar için geliştirilmiştir; kaplamalı yüzeylerde genelde 0,4 ile çarpılarak azaltılır.'],
      };
    },
  },
  {
    id: 'yagmur-boru',
    group: 'yagmursuyu',
    title: 'Yağmursuyu borusu boyutlandırma',
    desc: 'Debi ve eğime göre doluluk ve hız şartlarını sağlayan en küçük standart boru (Manning).',
    inputs: [
      { id: 'Q', label: 'Tasarım debisi', unit: 'L/s', def: 800 },
      { id: 'S', label: 'Eğim', unit: '‰ (binde)', def: 5 },
      { id: 'n', label: 'Manning n', def: 0.013, presets: [['PVC/PE', 0.010], ['Koruge PE', 0.011], ['Beton', 0.013], ['Eski beton', 0.015]] },
      { id: 'hD', label: 'Maks. doluluk h/D', def: 0.85, kabul: true },
      { id: 'vmin', label: 'Min. hız', unit: 'm/s', def: 0.9, kabul: true },
      { id: 'vmax', label: 'Maks. hız', unit: 'm/s', def: 5.0, kabul: true },
      { id: 'Dmin', label: 'Min. çap', unit: 'mm', def: 300, kabul: true },
    ],
    compute(v) {
      const rows = DN_KANAL.filter((d) => d >= v.Dmin).map((dn) => ({ dn, ...manningPartial(dn / 1000, v.S / 1000, v.n, v.Q / 1000) }));
      const ok = (r) => r.ok && r.hD <= v.hD && r.v <= v.vmax;
      const best = rows.find(ok);
      return {
        results: best
          ? [R('Seçilen çap', best.dn, 'mm', { main: true, d: 0 }), R('Doluluk h/D', best.hD, '', { d: 3 }), R('Hız', best.v, 'm/s'), R('Tam dolu kapasite', best.Qfull * 1000, 'L/s')]
          : [R('Seçilen çap', NaN, 'mm', { main: true })],
        checks: best
          ? [C(`Min. hız ≥ ${fmt(v.vmin)} m/s`, best.v >= v.vmin, `${fmt(best.v)} m/s`), C(`Maks. hız ≤ ${fmt(v.vmax)} m/s`, best.v <= v.vmax, `${fmt(best.v)} m/s`), C(`h/D ≤ ${fmt(v.hD)}`, best.hD <= v.hD, fmt(best.hD, 3))]
          : [C('Uygun çap', false, 'Listede uygun çap yok — eğimi değiştirin veya kutu kesit kullanın')],
        table: { head: ['Çap', 'h/D', 'v (m/s)', 'Qd (L/s)', 'Uygun'], rows: rows.slice(0, 8).map((r) => [r.dn, r.ok ? fmt(r.hD, 3) : '>1', r.ok ? fmt(r.v) : '—', fmt(r.Qfull * 1000), ok(r) && r.v >= v.vmin ? '✅' : ok(r) ? '⚠️ hız düşük' : '—']) },
        steps: ['Her standart çap için Manning kısmi dolu akış çözülür; doluluk ve maks. hız şartını sağlayan en küçük çap seçilir.'],
      };
    },
  },
  {
    id: 'dikdortgen-kanal',
    group: 'yagmursuyu',
    title: 'Dikdörtgen kanal / menfez',
    desc: 'Açık dikdörtgen kanal veya kutu menfezde normal derinlik, hız, Froude sayısı ve kritik derinlik.',
    inputs: [
      { id: 'Q', label: 'Debi', unit: 'm³/s', def: 2.5 },
      { id: 'b', label: 'Taban genişliği', unit: 'm', def: 1.5 },
      { id: 'S', label: 'Eğim', unit: '‰ (binde)', def: 3 },
      { id: 'n', label: 'Manning n', def: 0.015, presets: [['Düzgün beton', 0.013], ['Beton kanal', 0.015], ['Taş kaplama', 0.025], ['Toprak kanal', 0.025]] },
      { id: 'Hk', label: 'Kanal/menfez iç yüksekliği', unit: 'm', def: 1.5 },
      { id: 'hava', label: 'Min. hava payı', unit: 'm', def: 0.3, kabul: true },
    ],
    compute(v) {
      const S = v.S / 1000;
      const Qy = (y) => (1 / v.n) * v.b * y * Math.pow((v.b * y) / (v.b + 2 * y), 2 / 3) * Math.sqrt(S);
      const y = bisect((y) => Qy(y) - v.Q, 1e-6, 50);
      const vel = v.Q / (v.b * y);
      const Fr = vel / Math.sqrt(G * y);
      const yc = Math.pow(Math.pow(v.Q / v.b, 2) / G, 1 / 3);
      const pay = v.Hk - y;
      return {
        results: [
          R('Normal derinlik yn', y, 'm', { main: true }),
          R('Hız', vel, 'm/s', { main: true }),
          R('Froude sayısı', Fr, '', { d: 3 }),
          R('Kritik derinlik yc', yc, 'm'),
          R('Hava payı', pay, 'm'),
        ],
        checks: [C('Akım rejimi', null, Fr < 1 ? 'nehir rejimi (subkritik)' : 'sel rejimi (süperkritik)'), C(`Hava payı ≥ ${fmt(v.hava)} m`, pay >= v.hava, `${fmt(pay)} m`), C('Froude sayısı 0,8–1,2 aralığında değil (kararsız akım riski)', Fr < 0.8 || Fr > 1.2, fmt(Fr, 3))],
        steps: [
          `Q = (1/n)·b·y·(b·y/(b + 2y))^(2/3)·S^(1/2) = ${fmt(v.Q)} m³/s → y = ${fmt(y)} m (iteratif)`,
          `v = Q/(b·y) = ${fmt(vel)} m/s;  Fr = v/√(g·y) = ${fmt(Fr, 3)};  yc = (q²/g)^(1/3) = ${fmt(yc)} m`,
        ],
      };
    },
  },
];
