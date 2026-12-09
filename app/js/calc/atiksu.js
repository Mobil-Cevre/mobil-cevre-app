import { R, C, fmt, G } from './core.js';

const LIT = 'Literatür (Metcalf & Eddy) tipik aralığıdır; tasarım için Atıksu Arıtma Tesisleri Teknik Usuller Tebliği ve projeye özel kriterleri kontrol edin.';
const rng = (label, x, lo, hi, unit) => C(`${label} ${fmt(lo)}–${fmt(hi)} ${unit} (literatür)`, x >= lo && x <= hi, `${fmt(x)} ${unit}`);

export default [
  // ------------------------------------------------------------
  {
    id: 'izgara',
    group: 'atiksu',
    title: 'Izgara',
    desc: 'Çubuklar arası geçiş hızı, yaklaşım hızı ve Kirschmer yük kaybı; tıkanma durumunda yük kaybı.',
    inputs: [
      { id: 'Q', label: 'Maks. debi', unit: 'L/s', def: 300 },
      { id: 'W', label: 'Kanal genişliği', unit: 'm', def: 1.0 },
      { id: 'h', label: 'Akım derinliği', unit: 'm', def: 0.6 },
      { id: 'b', label: 'Çubuk aralığı', unit: 'mm', def: 20, presets: [['İnce', 6], ['Orta', 20], ['Kaba', 50]] },
      { id: 's', label: 'Çubuk kalınlığı', unit: 'mm', def: 10 },
      { id: 'beta', label: 'Çubuk şekli', type: 'select', def: '2.42', options: [['2.42', 'Dikdörtgen, keskin kenar (β=2,42)'], ['1.83', 'Dikdörtgen, ön yüzü yuvarlak (β=1,83)'], ['1.79', 'Dairesel (β=1,79)'], ['1.67', 'Damla profili (β=1,67)']] },
      { id: 'aci', label: 'Izgara eğim açısı (yatayla)', unit: '°', def: 60 },
      { id: 'tik', label: 'Tıkanma oranı (kontrol için)', unit: '%', def: 50, kabul: true },
    ],
    compute(v) {
      const Q = v.Q / 1000;
      const va = Q / (v.W * v.h);
      const oran = v.b / (v.b + v.s);
      const vb = Q / (v.W * v.h * oran);
      const beta = parseFloat(v.beta);
      const sin = Math.sin((v.aci * Math.PI) / 180);
      const hK = beta * Math.pow(v.s / v.b, 4 / 3) * ((va * va) / (2 * G)) * sin;
      const hTemiz = (vb * vb - va * va) / (2 * G * 0.7);
      const vbt = vb / (1 - v.tik / 100);
      const hTik = (vbt * vbt - va * va) / (2 * G * 0.7);
      return {
        results: [
          R('Yaklaşım hızı', va, 'm/s'),
          R('Açık alan oranı b/(b+s)', oran, '', { d: 3 }),
          R('Çubuklar arası geçiş hızı', vb, 'm/s', { main: true }),
          R('Yük kaybı – Kirschmer (temiz)', hK * 1000, 'mm', { d: 1 }),
          R('Yük kaybı – orifis yaklaşımı (temiz)', hTemiz * 1000, 'mm', { d: 1 }),
          R(`Yük kaybı – %${fmt(v.tik)} tıkalı`, hTik * 1000, 'mm', { main: true, d: 0 }),
        ],
        steps: [
          `va = Q/(W·h) = ${fmt(Q)}/(${fmt(v.W)}·${fmt(v.h)}) = ${fmt(va)} m/s`,
          `vb = Q/(W·h·b/(b+s)) = ${fmt(vb)} m/s`,
          `Kirschmer: hL = β·(s/b)^(4/3)·(va²/2g)·sinθ = ${beta}·(${v.s}/${v.b})^(4/3)·${fmt((va * va) / (2 * G))}·${fmt(sin)} = ${fmt(hK * 1000, 1)} mm`,
          `Orifis: hL = (vb² − va²)/(2g·0,7) = ${fmt(hTemiz * 1000, 1)} mm`,
          `Tıkalı: vb' = vb/(1 − ${fmt(v.tik / 100)}) = ${fmt(vbt)} m/s → hL = ${fmt(hTik * 1000, 0)} mm`,
        ],
        checks: [rng('Geçiş hızı', vb, 0.6, 1.0, 'm/s'), C('Yaklaşım hızı ≥ 0,4 m/s (çökelme olmaması, literatür)', va >= 0.4, `${fmt(va)} m/s`)],
        notes: [LIT],
      };
    },
  },
  // ------------------------------------------------------------
  {
    id: 'kum-tutucu',
    group: 'atiksu',
    title: 'Kum tutucu',
    desc: 'Yatay akışlı (hız kontrollü) veya havalandırmalı kum tutucu boyutlandırma.',
    inputs: [
      { id: 'tip', label: 'Tip', type: 'select', def: 'yatay', options: [['yatay', 'Yatay akışlı'], ['hava', 'Havalandırmalı']] },
      { id: 'Q', label: 'Maks. debi', unit: 'L/s', def: 300 },
      { id: 'n', label: 'Ünite sayısı', def: 2 },
      { id: 'vh', label: 'Yatay hız', unit: 'm/s', def: 0.3, kabul: true, show: (v) => v.tip === 'yatay' },
      { id: 'vs', label: 'Kum tanesi çökelme hızı', unit: 'm/s', def: 0.021, kabul: true, show: (v) => v.tip === 'yatay', help: '0,2 mm kum (ρs = 2,65) için ≈ 0,02 m/s' },
      { id: 'H', label: 'Su derinliği', unit: 'm', def: 0.8, show: (v) => v.tip === 'yatay' },
      { id: 'ke', label: 'Türbülans emniyet katsayısı (boy için)', def: 1.5, kabul: true, show: (v) => v.tip === 'yatay' },
      { id: 't', label: 'Bekleme süresi (maks. debide)', unit: 'dk', def: 3, kabul: true, show: (v) => v.tip === 'hava' },
      { id: 'Hh', label: 'Su derinliği', unit: 'm', def: 3, show: (v) => v.tip === 'hava' },
      { id: 'WH', label: 'Genişlik/derinlik oranı', def: 1.2, show: (v) => v.tip === 'hava' },
      { id: 'hava', label: 'Hava ihtiyacı', unit: 'm³/dk·m', def: 0.3, kabul: true, show: (v) => v.tip === 'hava', help: 'Birim boy başına (literatür 0,2–0,5)' },
    ],
    compute(v) {
      const Qu = v.Q / 1000 / v.n;
      if (v.tip === 'hava') {
        const V = Qu * v.t * 60;
        const W = v.WH * v.Hh;
        const L = V / (W * v.Hh);
        return {
          results: [
            R('Ünite hacmi', V, 'm³', { main: true }),
            R('Genişlik', W, 'm'),
            R('Boy', L, 'm', { main: true }),
            R('Boy/genişlik', L / W, ''),
            R('Ünite başına hava', v.hava * L, 'm³/dk'),
          ],
          steps: [`V = Q·t = ${fmt(Qu)}·${fmt(v.t)}·60 = ${fmt(V)} m³`, `W = oran·H = ${fmt(W)} m;  L = V/(W·H) = ${fmt(L)} m`],
          checks: [rng('Bekleme süresi', v.t, 2, 5, 'dk'), rng('Boy/genişlik', L / W, 2.5, 5, '')],
          notes: [LIT],
        };
      }
      const W = Qu / (v.vh * v.H);
      const L = (v.H * v.vh) / v.vs * v.ke;
      const A = L * W;
      return {
        results: [
          R('Ünite genişliği', W, 'm', { main: true }),
          R('Ünite boyu', L, 'm', { main: true }),
          R('Yüzey alanı (ünite)', A, 'm²'),
          R('Yüzey yükü', (Qu * 86400) / A, 'm³/m²·gün', { d: 0 }),
          R('Bekleme süresi', (A * v.H) / Qu, 's', { d: 0 }),
        ],
        steps: [
          `W = Q/(vh·H) = ${fmt(Qu)}/(${fmt(v.vh)}·${fmt(v.H)}) = ${fmt(W)} m`,
          `L = k·H·vh/vs = ${fmt(v.ke)}·${fmt(v.H)}·${fmt(v.vh)}/${fmt(v.vs)} = ${fmt(L)} m`,
        ],
        checks: [rng('Yatay hız', v.vh, 0.25, 0.4, 'm/s')],
        notes: ['Yatay hızın değişken debide korunması için çıkışta Parshall/orantılı savak gerekir.', LIT],
      };
    },
  },
  // ------------------------------------------------------------
  {
    id: 'cokeltme',
    group: 'atiksu',
    title: 'Çöktürme havuzu (ön / son)',
    desc: 'Yüzey yükünden havuz alanı ve çapı; bekleme süresi, savak yükü, son çöktürmede katı yükü.',
    inputs: [
      { id: 'tip', label: 'Havuz', type: 'select', def: 'son', options: [['on', 'Ön çöktürme'], ['son', 'Son çöktürme (aktif çamur)']] },
      { id: 'Q', label: 'Ortalama debi', unit: 'm³/gün', def: 12000 },
      { id: 'Qm', label: 'Maks. debi', unit: 'm³/gün', def: 24000 },
      { id: 'SOR', label: 'Tasarım yüzey yükü (ort. debide)', unit: 'm³/m²·gün', def: 20, kabul: true, help: 'Ön: 30–50 · Son: 16–28 (literatür)' },
      { id: 'n', label: 'Havuz sayısı', def: 2 },
      { id: 'H', label: 'Yan su derinliği', unit: 'm', def: 4 },
      { id: 'X', label: 'Havalandırma havuzu MLSS', unit: 'mg/L', def: 3000, show: (v) => v.tip === 'son' },
      { id: 'Rr', label: 'Geri devir oranı R', def: 0.5, show: (v) => v.tip === 'son' },
      { id: 'SLRmax', label: 'Maks. katı yükü sınırı (pik)', unit: 'kg/m²·saat', def: 8, kabul: true, show: (v) => v.tip === 'son' },
    ],
    compute(v) {
      const A = v.Q / v.SOR;
      const Au = A / v.n;
      const D = Math.sqrt((4 * Au) / Math.PI);
      const Dyuv = Math.ceil(D);
      const Ag = v.n * (Math.PI * Dyuv * Dyuv) / 4;
      const sorOrt = v.Q / Ag;
      const sorMax = v.Qm / Ag;
      const t = ((Ag * v.H) / v.Q) * 24;
      const weir = v.Q / v.n / (Math.PI * Dyuv);
      const res = [
        R('Gerekli toplam alan', A, 'm²'),
        R('Hesap çapı (havuz başına)', D, 'm'),
        R('Seçilen çap', Dyuv, 'm', { main: true, d: 0 }),
        R('Yüzey yükü – ortalama', sorOrt, 'm³/m²·gün'),
        R('Yüzey yükü – maks.', sorMax, 'm³/m²·gün'),
        R('Bekleme süresi (ort.)', t, 'saat'),
        R('Savak yükü (çevresel savak)', weir, 'm³/m·gün', { d: 0 }),
      ];
      const checks = [];
      const steps = [`A = Q/SOR = ${fmt(v.Q)}/${fmt(v.SOR)} = ${fmt(A)} m² → havuz başına ${fmt(Au)} m², D = √(4A/π) = ${fmt(D)} m → ${Dyuv} m`];
      if (v.tip === 'son') {
        const slr = ((v.Qm + v.Rr * v.Q) * v.X) / 1000 / Ag / 24;
        const slrOrt = ((v.Q + v.Rr * v.Q) * v.X) / 1000 / Ag / 24;
        res.push(R('Katı yükü – ortalama', slrOrt, 'kg/m²·saat'), R('Katı yükü – pik', slr, 'kg/m²·saat', { main: true }));
        steps.push(`SLRpik = (Qmax + R·Q)·X/A = (${fmt(v.Qm)} + ${fmt(v.Rr)}·${fmt(v.Q)})·${fmt(v.X)}/1000/${fmt(Ag)}/24 = ${fmt(slr)} kg/m²·saat`);
        checks.push(C(`Pik katı yükü ≤ ${fmt(v.SLRmax)} kg/m²·saat`, slr <= v.SLRmax, fmt(slr)), rng('Ort. yüzey yükü', sorOrt, 16, 28, 'm³/m²·gün'), rng('Maks. yüzey yükü', sorMax, 40, 64, 'm³/m²·gün'));
      } else {
        checks.push(rng('Ort. yüzey yükü', sorOrt, 30, 50, 'm³/m²·gün'), rng('Maks. yüzey yükü', sorMax, 80, 120, 'm³/m²·gün'), rng('Bekleme süresi', t, 1.5, 2.5, 'saat'));
      }
      steps.push(`t = V/Q = ${fmt(Ag)}·${fmt(v.H)}/${fmt(v.Q)}·24 = ${fmt(t)} saat`);
      return { results: res, steps, checks, notes: [LIT] };
    },
  },
  // ------------------------------------------------------------
  {
    id: 'aktif-camur',
    group: 'atiksu',
    title: 'Aktif çamur – havalandırma havuzu',
    desc: 'Çamur yaşı (SRT) yaklaşımıyla tam karışımlı havuz hacmi, F/M, çamur üretimi, atık çamur ve geri devir.',
    inputs: [
      { id: 'Q', label: 'Ortalama debi', unit: 'm³/gün', def: 10000 },
      { id: 'S0', label: 'Giriş BOİ₅ (ön çöktürme sonrası)', unit: 'mg/L', def: 200 },
      { id: 'S', label: 'Çıkış çözünmüş BOİ₅', unit: 'mg/L', def: 5 },
      { id: 'SRT', label: 'Çamur yaşı θc', unit: 'gün', def: 10, kabul: true, help: 'Nitrifikasyon isteniyorsa sıcaklığa göre artırın' },
      { id: 'X', label: 'MLVSS', unit: 'mg/L', def: 3000 },
      { id: 'vt', label: 'VSS/TSS oranı', def: 0.8, kabul: true },
      { id: 'Y', label: 'Dönüşüm katsayısı Y', unit: 'g VSS/g BOİ', def: 0.6, kabul: true },
      { id: 'kd', label: 'Içsel solunum katsayısı kd', unit: '1/gün', def: 0.06, kabul: true },
      { id: 'T', label: 'Atıksu sıcaklığı', unit: '°C', def: 15, help: 'kd sıcaklık düzeltmesi (θ = 1,04)' },
      { id: 'Xr', label: 'Geri devir çamuru TSS', unit: 'mg/L', def: 8000 },
    ],
    compute(v) {
      const kdT = v.kd * Math.pow(1.04, v.T - 20);
      const dS = v.S0 - v.S;
      const XV = (v.SRT * v.Y * v.Q * dS) / (1 + kdT * v.SRT); // g
      const V = XV / v.X;
      const HRT = (V / v.Q) * 24;
      const FM = (v.Q * v.S0) / (V * v.X);
      const Px = (v.Y * v.Q * dS) / (1 + kdT * v.SRT) / 1000; // kg VSS/gün
      const Pxt = Px / v.vt;
      const Yobs = v.Y / (1 + kdT * v.SRT);
      const Xtss = v.X / v.vt;
      const Qw = (V * Xtss) / (v.SRT * v.Xr);
      const Rr = Xtss / (v.Xr - Xtss);
      const OLR = (v.Q * v.S0) / 1000 / V;
      return {
        results: [
          R('Havuz hacmi V', V, 'm³', { main: true }),
          R('Hidrolik bekleme süresi', HRT, 'saat'),
          R('F/M oranı', FM, 'kg BOİ/kg MLVSS·gün', { main: true, d: 3 }),
          R('Hacimsel organik yük', OLR, 'kg BOİ/m³·gün', { d: 3 }),
          R('Gözlenen dönüşüm Yobs', Yobs, 'g VSS/g BOİ', { d: 3 }),
          R('Biyolojik çamur üretimi', Px, 'kg VSS/gün'),
          R('Biyolojik çamur üretimi', Pxt, 'kg TSS/gün', { main: true }),
          R('Atık çamur debisi Qw', Qw, 'm³/gün'),
          R('Geri devir oranı R', Rr, '', { d: 3 }),
          R('Geri devir debisi', Rr * v.Q, 'm³/gün'),
          R('BOİ giderim verimi', (dS / v.S0) * 100, '%', { d: 1 }),
        ],
        steps: [
          `kd(T) = kd·1,04^(T−20) = ${fmt(v.kd)}·1,04^(${fmt(v.T)}−20) = ${fmt(kdT, 4)} 1/gün`,
          `X·V = θc·Y·Q·(S0 − S)/(1 + kd·θc) = ${fmt(v.SRT)}·${fmt(v.Y)}·${fmt(v.Q)}·${fmt(dS)}/(1 + ${fmt(kdT, 4)}·${fmt(v.SRT)}) = ${fmt(XV / 1000)} kg`,
          `V = (X·V)/X = ${fmt(XV)}/${fmt(v.X)} = ${fmt(V)} m³;  HRT = V/Q = ${fmt(HRT)} saat`,
          `F/M = Q·S0/(V·X) = ${fmt(v.Q)}·${fmt(v.S0)}/(${fmt(V)}·${fmt(v.X)}) = ${fmt(FM, 3)}`,
          `Px = Y·Q·(S0 − S)/(1 + kd·θc) = ${fmt(Px)} kg VSS/gün → /${fmt(v.vt)} = ${fmt(Pxt)} kg TSS/gün`,
          `Qw = V·X(TSS)/(θc·Xr) = ${fmt(V)}·${fmt(Xtss)}/(${fmt(v.SRT)}·${fmt(v.Xr)}) = ${fmt(Qw)} m³/gün (çıkış AKM ihmal)`,
          `R = X/(Xr − X) = ${fmt(Xtss)}/(${fmt(v.Xr)} − ${fmt(Xtss)}) = ${fmt(Rr, 3)}`,
        ],
        checks: [rng('F/M', FM, 0.2, 0.6, 'kg/kg·gün'), rng('Çamur yaşı', v.SRT, 3, 15, 'gün'), rng('HRT', HRT, 3, 5, 'saat'), rng('MLSS', Xtss, 1500, 4000, 'mg/L'), rng('Geri devir oranı', Rr, 0.25, 1.0, '')],
        notes: ['Kinetik katsayılar ve kontrol aralıkları tam karışımlı konvansiyonel aktif çamur için literatür değerleridir. Uzun havalandırma ve nütrient giderimi için aralıklar farklıdır.', 'İnert (biyolojik olmayan) AKM, çamur üretimine ayrıca eklenmelidir.'],
      };
    },
  },
  // ------------------------------------------------------------
  {
    id: 'oksijen',
    group: 'atiksu',
    title: 'Oksijen ve hava ihtiyacı',
    desc: 'Karbonlu BOİ giderimi ve nitrifikasyon için oksijen; difüzör hava debisi.',
    inputs: [
      { id: 'Q', label: 'Ortalama debi', unit: 'm³/gün', def: 10000 },
      { id: 'S0', label: 'Giriş BOİ₅', unit: 'mg/L', def: 200 },
      { id: 'S', label: 'Çıkış BOİ₅', unit: 'mg/L', def: 5 },
      { id: 'Px', label: 'Biyolojik çamur üretimi', unit: 'kg VSS/gün', def: 731, help: '"Aktif çamur" hesabından alın' },
      { id: 'f', label: 'BOİ₅/BOİu oranı', def: 0.68, kabul: true },
      { id: 'NOx', label: 'Nitrifiye olan azot', unit: 'mg N/L', def: 0, help: 'Nitrifikasyon yoksa 0' },
      { id: 'dn', label: 'Denitrifiye olan azot (O₂ kazancı)', unit: 'mg N/L', def: 0 },
      { id: 'pik', label: 'Pik yük faktörü', def: 1.5, kabul: true },
      { id: 'E', label: 'Arazide oksijen transfer verimi', unit: '%', def: 12, kabul: true, help: 'İnce kabarcıklı difüzör, derinliğe bağlı' },
    ],
    compute(v) {
      const Ok = (v.Q * (v.S0 - v.S)) / 1000 / v.f - 1.42 * v.Px;
      const On = (4.57 * v.Q * v.NOx) / 1000;
      const Od = (2.86 * v.Q * v.dn) / 1000;
      const O = Ok + On - Od;
      const air = O / (1.201 * 0.232 * (v.E / 100)); // m³/gün
      return {
        results: [
          R('Karbonlu O₂ ihtiyacı', Ok, 'kg O₂/gün'),
          R('Nitrifikasyon O₂ ihtiyacı', On, 'kg O₂/gün'),
          R('Denitrifikasyon kazancı', -Od, 'kg O₂/gün'),
          R('Toplam O₂ (ortalama)', O, 'kg O₂/gün', { main: true }),
          R('Toplam O₂ (ortalama)', O / 24, 'kg O₂/saat'),
          R('Pik O₂', (O * v.pik) / 24, 'kg O₂/saat'),
          R('Hava debisi (ortalama)', air / 1440, 'Nm³/dk', { main: true }),
          R('Hava debisi (pik)', (air * v.pik) / 60 / 24, 'Nm³/saat', { d: 0 }),
        ],
        steps: [
          `O₂,C = Q·(S0 − S)/f − 1,42·Px = ${fmt(v.Q)}·${fmt(v.S0 - v.S)}/1000/${fmt(v.f)} − 1,42·${fmt(v.Px)} = ${fmt(Ok)} kg/gün`,
          `O₂,N = 4,57·Q·NOx = ${fmt(On)} kg/gün;  denitrifikasyon kazancı = 2,86·Q·ΔN = ${fmt(Od)} kg/gün`,
          `Hava = O₂/(ρhava·0,232·E) = ${fmt(O)}/(1,201·0,232·${fmt(v.E / 100)}) = ${fmt(air)} m³/gün`,
        ],
        notes: ['Arazi transfer verimi; difüzör tipi, su derinliği, α, β, sıcaklık ve rakıma bağlıdır. Üretici verisiyle kontrol edin.'],
      };
    },
  },
  // ------------------------------------------------------------
  {
    id: 'camur',
    group: 'atiksu',
    title: 'Arıtma çamuru hacmi ve susuzlaştırma',
    desc: 'Kuru madde miktarından yoğunlaştırma ve susuzlaştırma sonrası hacimler, kek miktarı, polimer ihtiyacı.',
    inputs: [
      { id: 'KM', label: 'Toplam kuru katı', unit: 'kg KM/gün', def: 1500, help: 'Ön çöktürme + biyolojik çamur' },
      { id: 'k0', label: 'Ham çamur katı oranı', unit: '%', def: 0.8 },
      { id: 'k1', label: 'Yoğunlaştırma sonrası katı oranı', unit: '%', def: 4 },
      { id: 'k2', label: 'Susuzlaştırma sonrası katı oranı', unit: '%', def: 22 },
      { id: 'yak', label: 'Katı tutma verimi (susuzlaştırma)', unit: '%', def: 95 },
      { id: 'pol', label: 'Polimer dozu', unit: 'kg/ton KM', def: 6, kabul: true },
      { id: 'st', label: 'Kek depolama süresi', unit: 'gün', def: 7 },
    ],
    compute(v) {
      const vol = (km, k) => km / (k / 100) / 1000; // m³/gün (ρ≈1000 kg/m³)
      const V0 = vol(v.KM, v.k0);
      const V1 = vol(v.KM, v.k1);
      const KMk = v.KM * (v.yak / 100);
      const kek = KMk / (v.k2 / 100) / 1000; // ton/gün
      return {
        results: [
          R('Ham çamur hacmi', V0, 'm³/gün'),
          R('Yoğunlaştırılmış çamur', V1, 'm³/gün'),
          R('Susuzlaştırılmış kek', kek, 'ton/gün', { main: true }),
          R('Kek (yaklaşık hacim)', kek / 1.05, 'm³/gün'),
          R('Süzüntü suyu', V1 - kek, 'm³/gün'),
          R('Polimer ihtiyacı', (v.KM / 1000) * v.pol, 'kg/gün'),
          R(`${fmt(v.st, 0)} günlük kek depolama`, (kek / 1.05) * v.st, 'm³'),
          R('Hacim azalması (ham → kek)', (1 - kek / V0) * 100, '%', { d: 1 }),
        ],
        steps: [
          `V = KM/(katı oranı·ρ) → ham: ${fmt(v.KM)}/(${fmt(v.k0 / 100)}·1000) = ${fmt(V0)} m³/gün`,
          `Kek = KM·tutma/katı oranı = ${fmt(v.KM)}·${fmt(v.yak / 100)}/${fmt(v.k2 / 100)}/1000 = ${fmt(kek)} ton/gün`,
        ],
        notes: ['Çamur yoğunluğu ≈ 1000 kg/m³, kek yoğunluğu ≈ 1050 kg/m³ kabul edilmiştir.'],
      };
    },
  },
  // ------------------------------------------------------------
  {
    id: 'desarj',
    group: 'atiksu',
    title: 'Giderim verimi ve deşarj kontrolü',
    desc: 'Giriş-çıkış değerlerinden giderim verimi; çıkışın girdiğin limitlerle karşılaştırması.',
    inputs: [
      ...[
        ['KOI', 'KOİ', 500, 60, 0],
        ['BOI', 'BOİ₅', 250, 15, 0],
        ['AKM', 'AKM', 300, 20, 0],
        ['TN', 'Toplam N', 50, 12, 0],
        ['TP', 'Toplam P', 8, 1.5, 0],
      ].flatMap(([id, ad, g, c, l]) => [
        { id: id + 'g', label: `${ad} – giriş`, unit: 'mg/L', def: g },
        { id: id + 'c', label: `${ad} – çıkış (ölçüm)`, unit: 'mg/L', def: c },
        { id: id + 'l', label: `${ad} – limit (0 = kontrol yok)`, unit: 'mg/L', def: l, help: 'İlgili yönetmelik tablosundan girin' },
        { id: id + 'v', label: `${ad} – min. giderim (0 = yok)`, unit: '%', def: 0 },
      ]),
    ],
    compute(v) {
      const P = [['KOI', 'KOİ'], ['BOI', 'BOİ₅'], ['AKM', 'AKM'], ['TN', 'Toplam N'], ['TP', 'Toplam P']];
      const rows = [];
      const checks = [];
      for (const [id, ad] of P) {
        const g = v[id + 'g'], c = v[id + 'c'], l = v[id + 'l'], mv = v[id + 'v'];
        const e = g > 0 ? ((g - c) / g) * 100 : NaN;
        const okL = l > 0 ? c <= l : null;
        const okV = mv > 0 ? e >= mv : null;
        rows.push([ad, fmt(g), fmt(c), l > 0 ? fmt(l) : '—', fmt(e, 1) + ' %', okL === null && okV === null ? '—' : okL !== false && okV !== false ? '✅' : '❌']);
        if (okL !== null) checks.push(C(`${ad} ≤ ${fmt(l)} mg/L`, okL, `${fmt(c)} mg/L`));
        if (okV !== null) checks.push(C(`${ad} giderimi ≥ %${fmt(mv)}`, okV, `%${fmt(e, 1)}`));
      }
      const fails = checks.filter((k) => k.ok === false).length;
      return {
        results: [
          R('Kontrol edilen kriter', checks.length, 'adet', { d: 0 }),
          R('Uygun olmayan', fails, 'adet', { main: true, d: 0 }),
          R('KOİ/BOİ₅ oranı (giriş)', v.KOIg / v.BOIg, '', { d: 2 }),
        ],
        table: { head: ['Parametre', 'Giriş', 'Çıkış', 'Limit', 'Giderim', 'Durum'], rows },
        checks,
        steps: ['Giderim verimi = (Giriş − Çıkış)/Giriş·100'],
        notes: ['Limit değerlerini kendi deşarj izni / yönetmelik tablonuzdaki değerleri girin. Kompozit numune ve izin şartlarını ayrıca kontrol edin.'],
      };
    },
  },
];
