import { R, C, fmt, manningPartial, bisect, DN_KANAL } from './core.js';

const LIM = [
  { id: 'vmin', label: 'Min. hız (öz temizleme)', unit: 'm/s', def: 0.6, kabul: true },
  { id: 'vmax', label: 'Maks. hız', unit: 'm/s', def: 3.0, kabul: true },
  { id: 'hD', label: 'Maks. doluluk oranı h/D', def: 0.8, kabul: true },
];
const nInput = { id: 'n', label: 'Manning n', def: 0.013, presets: [['PVC/PE', 0.010], ['Koruge PE', 0.011], ['Beton', 0.013], ['Eski beton', 0.015]] };
const limChecks = (v, r) => [
  C(`Min. hız ≥ ${fmt(v.vmin)} m/s`, r.v >= v.vmin, `${fmt(r.v)} m/s`),
  C(`Maks. hız ≤ ${fmt(v.vmax)} m/s`, r.v <= v.vmax, `${fmt(r.v)} m/s`),
  C(`Doluluk h/D ≤ ${fmt(v.hD)}`, r.hD <= v.hD, fmt(r.hD, 3)),
];

export default [
  {
    id: 'atiksu-debisi',
    group: 'kanalizasyon',
    title: 'Atıksu debisi ve pik faktörü',
    desc: 'Evsel atıksu debisi, Harmon pik faktörü ve sızma ile kanal tasarım debisi.',
    inputs: [
      { id: 'P', label: 'Nüfus', unit: 'kişi', def: 70000 },
      { id: 'q', label: 'Kişi başı su tüketimi', unit: 'L/kişi·gün', def: 150, kabul: true },
      { id: 'don', label: 'Atıksuya dönüşme oranı', unit: '%', def: 80, kabul: true },
      { id: 'pik', label: 'Pik faktörü', type: 'select', def: 'harmon', options: [['harmon', 'Harmon: 1 + 14/(4 + √P)'], ['babbitt', 'Babbitt: 5/P^0,2'], ['elle', 'Elle gir']] },
      { id: 'M', label: 'Pik faktörü (elle)', def: 2.0, show: (v) => v.pik === 'elle' },
      { id: 'sz', label: 'Sızma debisi', unit: 'L/s·km', def: 0.1, kabul: true },
      { id: 'Lk', label: 'Kanal uzunluğu', unit: 'km', def: 0 },
      { id: 'ek', label: 'Sanayi / ek debi', unit: 'L/s', def: 0 },
    ],
    compute(v) {
      const Qort = (v.P * v.q * (v.don / 100)) / 86400;
      const Pb = v.P / 1000;
      const M = v.pik === 'harmon' ? 1 + 14 / (4 + Math.sqrt(Pb)) : v.pik === 'babbitt' ? 5 / Math.pow(Pb, 0.2) : v.M;
      const Qmax = M * Qort;
      const Qs = v.sz * v.Lk;
      const Qtas = Qmax + Qs + v.ek;
      return {
        results: [
          R('Ortalama atıksu debisi', Qort, 'L/s'),
          R('Ortalama günlük', Qort * 86.4, 'm³/gün'),
          R('Pik faktörü M', M, '', { d: 3 }),
          R('Maks. evsel debi', Qmax, 'L/s'),
          R('Sızma debisi', Qs, 'L/s'),
          R('Tasarım debisi', Qtas, 'L/s', { main: true }),
        ],
        steps: [
          `Qort = P·q·oran/86400 = ${fmt(v.P)}·${fmt(v.q)}·${fmt(v.don / 100)}/86400 = ${fmt(Qort)} L/s`,
          v.pik === 'harmon' ? `M = 1 + 14/(4 + √(P/1000)) = 1 + 14/(4 + √${fmt(Pb)}) = ${fmt(M, 3)}` : v.pik === 'babbitt' ? `M = 5/(P/1000)^0,2 = ${fmt(M, 3)}` : `M = ${fmt(M)} (elle)`,
          `Qtasarım = M·Qort + Qsızma + Qek = ${fmt(Qmax)} + ${fmt(Qs)} + ${fmt(v.ek)} = ${fmt(Qtas)} L/s`,
        ],
        notes: ['Pik faktörü ve sızma değeri yöntemi için ilgili şartnameyi kontrol edin.'],
      };
    },
  },
  {
    id: 'manning-kismi',
    group: 'kanalizasyon',
    title: 'Manning – kısmi dolu akış',
    desc: 'Dairesel kesitte verilen debi için doluluk oranı, hız ve tam dolu kapasite.',
    inputs: [
      { id: 'Q', label: 'Debi', unit: 'L/s', def: 40 },
      { id: 'D', label: 'İç çap', unit: 'mm', def: 300 },
      { id: 'S', label: 'Eğim', unit: '‰ (binde)', def: 5 },
      nInput,
      ...LIM,
    ],
    compute(v) {
      const r = manningPartial(v.D / 1000, v.S / 1000, v.n, v.Q / 1000);
      if (!r.ok) {
        return {
          results: [R('Tam dolu kapasite', r.Qfull * 1000, 'L/s'), R('Maks. kapasite (h/D≈0,94)', r.Qmax * 1000, 'L/s')],
          checks: [C('Kapasite', false, 'Debi borunun kapasitesini aşıyor — çapı veya eğimi artırın')],
          steps: [],
        };
      }
      return {
        results: [
          R('Doluluk oranı h/D', r.hD, '', { main: true, d: 3 }),
          R('Su yüksekliği h', r.hD * v.D, 'mm', { d: 0 }),
          R('Akış hızı v', r.v, 'm/s', { main: true }),
          R('Tam dolu kapasite Qd', r.Qfull * 1000, 'L/s'),
          R('Tam dolu hız vd', r.vfull, 'm/s'),
          R('Q/Qd', v.Q / 1000 / r.Qfull, '', { d: 3 }),
        ],
        steps: [
          `Qd = (1/n)·A·R^(2/3)·S^(1/2) = (1/${v.n})·${fmt((Math.PI * (v.D / 1000) ** 2) / 4)}·${fmt(v.D / 4000)}^(2/3)·${fmt(v.S / 1000)}^(1/2) = ${fmt(r.Qfull * 1000)} L/s`,
          `Kısmi dolu: θ merkez açısı için A = D²/8·(θ − sinθ), R = A/(Dθ/2); Q(θ) = ${fmt(v.Q)} L/s → θ = ${fmt(r.theta, 4)} rad`,
          `h/D = (1 − cos(θ/2))/2 = ${fmt(r.hD, 3)};  v = Q/A = ${fmt(r.v)} m/s`,
        ],
        checks: limChecks(v, r),
      };
    },
  },
  {
    id: 'kanal-cap',
    group: 'kanalizasyon',
    title: 'Kanal çapı seçimi',
    desc: 'Debi ve eğime göre doluluk ve hız şartlarını sağlayan en küçük standart çap.',
    inputs: [
      { id: 'Q', label: 'Tasarım debisi', unit: 'L/s', def: 120 },
      { id: 'S', label: 'Eğim', unit: '‰ (binde)', def: 4 },
      nInput,
      ...LIM,
      { id: 'Dmin', label: 'Min. çap', unit: 'mm', def: 200, kabul: true },
    ],
    compute(v) {
      const rows = DN_KANAL.filter((d) => d >= v.Dmin).map((dn) => ({ dn, ...manningPartial(dn / 1000, v.S / 1000, v.n, v.Q / 1000) }));
      const ok = (r) => r.ok && r.hD <= v.hD && r.v <= v.vmax;
      const best = rows.find(ok);
      return {
        results: best
          ? [
              R('Seçilen çap', best.dn, 'mm', { main: true, d: 0 }),
              R('Doluluk h/D', best.hD, '', { d: 3 }),
              R('Hız', best.v, 'm/s'),
              R('Tam dolu kapasite', best.Qfull * 1000, 'L/s'),
            ]
          : [R('Seçilen çap', NaN, 'mm', { main: true })],
        checks: best ? limChecks(v, best) : [C('Uygun çap', false, 'Listede şartları sağlayan çap yok — eğimi değiştirin')],
        table: {
          head: ['Çap', 'h/D', 'v (m/s)', 'Qd (L/s)', 'Uygun'],
          rows: rows.slice(0, 8).map((r) => [r.dn, r.ok ? fmt(r.hD, 3) : '>1', r.ok ? fmt(r.v) : '—', fmt(r.Qfull * 1000), ok(r) && r.v >= v.vmin ? '✅' : ok(r) ? '⚠️ hız düşük' : '—']),
        },
        steps: ['Her standart çap için Manning ile kısmi dolu akış çözülür; h/D ve maks. hız şartını sağlayan en küçük çap seçilir.'],
        notes: ['Hız min. değerin altındaysa eğimi artırmayı değerlendirin ("Minimum eğim" hesabı).'],
      };
    },
  },
  {
    id: 'min-egim',
    group: 'kanalizasyon',
    title: 'Minimum eğim (öz temizleme)',
    desc: 'Verilen çap ve debide akış hızının min. hıza eşit olduğu eğim.',
    inputs: [
      { id: 'Q', label: 'Debi', unit: 'L/s', def: 15 },
      { id: 'D', label: 'İç çap', unit: 'mm', def: 200 },
      nInput,
      { id: 'vmin', label: 'Hedef min. hız', unit: 'm/s', def: 0.6, kabul: true },
    ],
    compute(v) {
      const vAt = (S) => manningPartial(v.D / 1000, S, v.n, v.Q / 1000);
      const f = (S) => {
        const r = vAt(S);
        // kapasite yetmiyorsa (boru basınçlı) eğim artırılmalı → negatif
        return (r.ok ? r.v : 0) - v.vmin;
      };
      let S;
      if (f(1e-5) >= 0) S = 1e-5;
      else if (f(0.5) < 0) S = NaN;
      else S = bisect(f, 1e-5, 0.5, 1e-9);
      const r = isFinite(S) ? vAt(S) : {};
      return {
        results: [
          R('Minimum eğim', S * 1000, '‰', { main: true, d: 2 }),
          R('Minimum eğim', S * 100, '%', { d: 3 }),
          R('Bu eğimde h/D', r.hD, '', { d: 3 }),
          R('Bu eğimde hız', r.v, 'm/s'),
        ],
        steps: [`v(S) = ${fmt(v.vmin)} m/s olacak şekilde S, Manning kısmi dolu çözümüyle iteratif bulunur.`],
        notes: ['Şartnamedeki mutlak minimum eğim değerlerini de ayrıca kontrol edin.'],
      };
    },
  },
];
