import { R, C, fmt, G, hazenWilliamsHf, hazenWilliamsD, nuWater, swameeJain, DN_SU } from './core.js';

const KABUL = 'Kabul değeridir; ilgili şartname/projeye göre kontrol edin.';

export default [
  // ------------------------------------------------------------
  {
    id: 'nufus',
    group: 'icmesuyu',
    title: 'Nüfus projeksiyonu',
    desc: 'İki sayım verisinden aritmetik, geometrik veya sınırlandırılmış geometrik (İller Bankası yaklaşımı) artışla gelecek nüfus.',
    inputs: [
      { id: 'y1', label: '1. sayım yılı', def: 2010 },
      { id: 'p1', label: '1. sayım nüfusu', unit: 'kişi', def: 42000 },
      { id: 'y2', label: '2. sayım yılı', def: 2024 },
      { id: 'p2', label: '2. sayım nüfusu', unit: 'kişi', def: 51000 },
      { id: 'yh', label: 'Hedef (proje) yılı', def: 2059, help: 'Ör. 35 yıllık proje ömrü' },
      { id: 'yontem', label: 'Yöntem', type: 'select', def: 'ilbank', options: [['geo', 'Geometrik'], ['ari', 'Aritmetik'], ['ilbank', 'Geometrik, artış hızı sınırlı']] },
      { id: 'rmin', label: 'Alt sınır artış hızı', unit: '%', def: 1, show: (v) => v.yontem === 'ilbank', kabul: true, help: 'İller Bankası şartnamesindeki sınırları kontrol edin' },
      { id: 'rmax', label: 'Üst sınır artış hızı', unit: '%', def: 3, show: (v) => v.yontem === 'ilbank', kabul: true },
    ],
    compute(v) {
      const n0 = v.y2 - v.y1;
      if (n0 <= 0) throw new Error('2. sayım yılı 1. sayım yılından büyük olmalı');
      const n = v.yh - v.y2;
      const r = Math.pow(v.p2 / v.p1, 1 / n0) - 1;
      const k = (v.p2 - v.p1) / n0;
      const steps = [
        `Geometrik artış hızı: r = (P2/P1)^(1/n) − 1 = (${fmt(v.p2)}/${fmt(v.p1)})^(1/${n0}) − 1 = %${fmt(r * 100, 3)}`,
        `Aritmetik artış: k = (P2 − P1)/n = (${fmt(v.p2)} − ${fmt(v.p1)})/${n0} = ${fmt(k, 1)} kişi/yıl`,
      ];
      let rr = r;
      let P;
      const notes = [];
      if (v.yontem === 'ari') {
        P = v.p2 + k * n;
        steps.push(`P = P2 + k·n = ${fmt(v.p2)} + ${fmt(k, 1)}·${n} = ${fmt(P, 0)} kişi`);
      } else {
        if (v.yontem === 'ilbank') {
          rr = Math.min(Math.max(r, v.rmin / 100), v.rmax / 100);
          if (rr !== r) notes.push(`Hesaplanan artış hızı %${fmt(r * 100, 2)} sınır dışında; %${fmt(rr * 100, 2)} alındı.`);
        }
        P = v.p2 * Math.pow(1 + rr, n);
        steps.push(`P = P2·(1 + r)^n = ${fmt(v.p2)}·(1 + ${fmt(rr, 5)})^${n} = ${fmt(P, 0)} kişi`);
      }
      const tbl = [];
      for (let y = v.y2 + 5; y < v.yh; y += 5) {
        const m = y - v.y2;
        tbl.push(`${y}: ${fmt(v.yontem === 'ari' ? v.p2 + k * m : v.p2 * Math.pow(1 + rr, m), 0)} kişi`);
      }
      if (tbl.length) steps.push('Ara yıllar → ' + tbl.join(' · '));
      return {
        results: [
          R(`${v.yh} nüfusu`, Math.round(P), 'kişi', { main: true, d: 0 }),
          R('Hesaplanan artış hızı', r * 100, '%/yıl', { d: 3 }),
          R('Kullanılan artış hızı', v.yontem === 'ari' ? null : rr * 100, '%/yıl', { d: 3 }),
          R('Projeksiyon süresi', n, 'yıl', { d: 0 }),
        ],
        steps,
        notes,
      };
    },
  },
  // ------------------------------------------------------------
  {
    id: 'su-ihtiyaci',
    group: 'icmesuyu',
    title: 'Su ihtiyacı ve tasarım debileri',
    desc: 'Ortalama, maksimum günlük ve maksimum saatlik debi; yangın suyu ile şebeke tasarım debisi.',
    inputs: [
      { id: 'P', label: 'Nüfus', unit: 'kişi', def: 70000 },
      { id: 'q', label: 'Kişi başı su ihtiyacı', unit: 'L/kişi·gün', def: 150, kabul: true, help: 'Nüfusa göre şartname tablosundan alın' },
      { id: 'kayip', label: 'Kayıp-kaçak payı', unit: '%', def: 10, kabul: true, help: 'Ortalama debiye eklenir' },
      { id: 'k1', label: 'Maks. günlük katsayısı (k₁)', def: 1.5, kabul: true },
      { id: 'k2', label: 'Maks. saatlik katsayısı (k₂)', def: 1.5, kabul: true, help: 'Maks. günlük debiye uygulanır' },
      { id: 'Qy', label: 'Yangın suyu debisi', unit: 'L/s', def: 10, kabul: true },
      { id: 'ek', label: 'Ek tüketim (sanayi, kurum vb.)', unit: 'L/s', def: 0 },
    ],
    compute(v) {
      const Qnet = (v.P * v.q) / 86400;
      const Qort = Qnet * (1 + v.kayip / 100) + v.ek;
      const Qgun = v.k1 * Qort;
      const Qsaat = v.k2 * Qgun;
      const Qtas = Math.max(Qsaat, Qgun + v.Qy);
      return {
        results: [
          R('Ortalama debi Qort', Qort, 'L/s'),
          R('Ortalama günlük ihtiyaç', Qort * 86.4, 'm³/gün'),
          R('Maks. günlük debi Qmax,g', Qgun, 'L/s'),
          R('Maks. günlük ihtiyaç', Qgun * 86.4, 'm³/gün'),
          R('Maks. saatlik debi Qmax,s', Qsaat, 'L/s'),
          R('Qmax,g + Qyangın', Qgun + v.Qy, 'L/s'),
          R('Şebeke tasarım debisi (büyüğü)', Qtas, 'L/s', { main: true }),
        ],
        steps: [
          `Qnet = P·q/86400 = ${fmt(v.P)}·${fmt(v.q)}/86400 = ${fmt(Qnet)} L/s`,
          `Qort = Qnet·(1 + kayıp) + Qek = ${fmt(Qnet)}·${fmt(1 + v.kayip / 100)} + ${fmt(v.ek)} = ${fmt(Qort)} L/s`,
          `Qmax,g = k₁·Qort = ${fmt(v.k1)}·${fmt(Qort)} = ${fmt(Qgun)} L/s`,
          `Qmax,s = k₂·Qmax,g = ${fmt(v.k2)}·${fmt(Qgun)} = ${fmt(Qsaat)} L/s`,
          `Tasarım = max(Qmax,s ; Qmax,g + Qy) = max(${fmt(Qsaat)} ; ${fmt(Qgun + v.Qy)}) = ${fmt(Qtas)} L/s`,
        ],
        notes: ['Katsayılar ve tasarım debisi kuralı ' + KABUL],
      };
    },
  },
  // ------------------------------------------------------------
  {
    id: 'depo',
    group: 'icmesuyu',
    title: 'Su deposu hacmi',
    desc: 'Denge hacmi + yangın rezervi + arıza rezervi.',
    inputs: [
      { id: 'Qg', label: 'Maks. günlük ihtiyaç', unit: 'm³/gün', def: 9000 },
      { id: 'denge', label: 'Denge hacmi oranı', unit: '%', def: 33, kabul: true, help: 'Günlük ihtiyacın yüzdesi (genelde ~1/3)' },
      { id: 'Qy', label: 'Yangın debisi', unit: 'L/s', def: 10, kabul: true },
      { id: 'ty', label: 'Yangın süresi', unit: 'saat', def: 2, kabul: true },
      { id: 'ariza', label: 'Arıza rezervi', unit: 'saat', def: 0, help: 'Ortalama saatlik tüketim × süre' },
    ],
    compute(v) {
      const Vd = (v.Qg * v.denge) / 100;
      const Vy = v.Qy * 3.6 * v.ty;
      const Va = (v.Qg / 24) * v.ariza;
      const V = Vd + Vy + Va;
      return {
        results: [
          R('Denge hacmi', Vd, 'm³'),
          R('Yangın rezervi', Vy, 'm³'),
          R('Arıza rezervi', Va, 'm³'),
          R('Toplam depo hacmi', V, 'm³', { main: true }),
          R('Yuvarlatılmış', Math.ceil(V / 50) * 50, 'm³', { d: 0 }),
        ],
        steps: [
          `Vdenge = Qg·oran = ${fmt(v.Qg)}·${fmt(v.denge / 100)} = ${fmt(Vd)} m³`,
          `Vyangın = Qy·3,6·t = ${fmt(v.Qy)}·3,6·${fmt(v.ty)} = ${fmt(Vy)} m³`,
          `Varıza = (Qg/24)·t = (${fmt(v.Qg)}/24)·${fmt(v.ariza)} = ${fmt(Va)} m³`,
          `V = ${fmt(Vd)} + ${fmt(Vy)} + ${fmt(Va)} = ${fmt(V)} m³`,
        ],
        notes: ['Oranlar ' + KABUL],
      };
    },
  },
  // ------------------------------------------------------------
  {
    id: 'hazen',
    group: 'icmesuyu',
    title: 'Hazen-Williams yük kaybı',
    desc: 'Basınçlı boruda sürtünme kaybı veya izin verilen kayba göre gerekli çap.',
    inputs: [
      { id: 'mod', label: 'Hesap', type: 'select', def: 'hf', options: [['hf', 'Yük kaybını hesapla'], ['D', 'Gerekli çapı hesapla']] },
      { id: 'Q', label: 'Debi', unit: 'L/s', def: 50 },
      { id: 'D', label: 'İç çap', unit: 'mm', def: 200, show: (v) => v.mod === 'hf' },
      { id: 'hfk', label: 'İzin verilen kayıp', unit: 'm/km', def: 5, show: (v) => v.mod === 'D' },
      { id: 'L', label: 'Boru boyu', unit: 'm', def: 1000 },
      { id: 'C', label: 'Hazen-Williams C', def: 130, presets: [['PE/PVC', 150], ['Yeni duktil', 140], ['Duktil (eski)', 120], ['Çelik', 120], ['Eski dökme', 100]] },
    ],
    compute(v) {
      const Q = v.Q / 1000;
      if (v.mod === 'D') {
        const D = hazenWilliamsD(Q, 1000, v.C, v.hfk);
        const vel = Q / ((Math.PI * D * D) / 4);
        const up = DN_SU.find((d) => d >= D * 1000);
        const hfUp = up ? hazenWilliamsHf(Q, up / 1000, v.L, v.C) : NaN;
        return {
          results: [
            R('Gerekli iç çap', D * 1000, 'mm', { main: true, d: 1 }),
            R('Bu çapta hız', vel, 'm/s'),
            R('Önerilen standart çap', up, 'mm', { d: 0 }),
            R(`DN${up} ile toplam kayıp`, hfUp, 'm'),
            R(`DN${up} ile hız`, up ? Q / ((Math.PI * (up / 1000) ** 2) / 4) : NaN, 'm/s'),
          ],
          steps: [`D = [10,67·L·Q^1,852 / (C^1,852·hf)]^(1/4,87), L = 1000 m, hf = ${fmt(v.hfk)} m → D = ${fmt(D * 1000, 1)} mm`],
          notes: ['Standart çap listesi iç çap kabulüdür; üretici iç çaplarını kontrol edin.'],
        };
      }
      const D = v.D / 1000;
      const A = (Math.PI * D * D) / 4;
      const hf = hazenWilliamsHf(Q, D, v.L, v.C);
      const vel = Q / A;
      return {
        results: [
          R('Hız', vel, 'm/s'),
          R('Yük kaybı hf', hf, 'm', { main: true }),
          R('Birim kayıp J', (hf / v.L) * 1000, 'm/km'),
          R('Hız yüksekliği v²/2g', (vel * vel) / (2 * G), 'm'),
        ],
        steps: [
          `A = π·D²/4 = π·${fmt(D)}²/4 = ${fmt(A)} m²;  v = Q/A = ${fmt(Q)}/${fmt(A)} = ${fmt(vel)} m/s`,
          `hf = 10,67·L·Q^1,852 / (C^1,852·D^4,87) = 10,67·${fmt(v.L)}·${fmt(Q)}^1,852 / (${fmt(v.C)}^1,852·${fmt(D)}^4,87) = ${fmt(hf)} m`,
        ],
        checks: [C('Hız aralığı (0,5–2,0 m/s, kabul)', vel >= 0.5 && vel <= 2.0, `${fmt(vel)} m/s`)],
      };
    },
  },
  // ------------------------------------------------------------
  {
    id: 'darcy',
    group: 'icmesuyu',
    title: 'Darcy-Weisbach yük kaybı',
    desc: 'Swamee-Jain sürtünme katsayısı ile sürtünme kaybı ve yerel kayıplar.',
    inputs: [
      { id: 'Q', label: 'Debi', unit: 'L/s', def: 50 },
      { id: 'D', label: 'İç çap', unit: 'mm', def: 200 },
      { id: 'L', label: 'Boru boyu', unit: 'm', def: 1000 },
      { id: 'eps', label: 'Mutlak pürüzlülük ε', unit: 'mm', def: 0.1, presets: [['PE/PVC', 0.007], ['Duktil (çimento kaplı)', 0.1], ['Çelik', 0.045], ['Beton', 0.3]] },
      { id: 'T', label: 'Su sıcaklığı', unit: '°C', def: 15 },
      { id: 'K', label: 'Yerel kayıp katsayıları toplamı ΣK', def: 0, help: 'Dirsek, vana vb.' },
    ],
    compute(v) {
      const Q = v.Q / 1000;
      const D = v.D / 1000;
      const A = (Math.PI * D * D) / 4;
      const vel = Q / A;
      const nu = nuWater(v.T);
      const Re = (vel * D) / nu;
      const f = swameeJain(v.eps / 1000, D, Re);
      const hv = (vel * vel) / (2 * G);
      const hf = f * (v.L / D) * hv;
      const hm = v.K * hv;
      return {
        results: [
          R('Hız', vel, 'm/s'),
          R('Reynolds sayısı', Re, '', { d: 0 }),
          R('Sürtünme katsayısı f', f, '', { d: 5 }),
          R('Sürtünme kaybı hf', hf, 'm'),
          R('Yerel kayıplar', hm, 'm'),
          R('Toplam kayıp', hf + hm, 'm', { main: true }),
          R('Birim kayıp', (hf / v.L) * 1000, 'm/km'),
        ],
        steps: [
          `ν(${fmt(v.T)} °C) = ${nu.toExponential(3)} m²/s;  Re = v·D/ν = ${fmt(vel)}·${fmt(D)}/${nu.toExponential(3)} = ${fmt(Re, 0)}`,
          Re < 2000 ? `Laminer akış: f = 64/Re = ${fmt(f, 5)}` : `f = 0,25 / [log₁₀(ε/3,7D + 5,74/Re^0,9)]² = ${fmt(f, 5)}`,
          `hf = f·(L/D)·v²/2g = ${fmt(f, 5)}·(${fmt(v.L)}/${fmt(D)})·${fmt(hv)} = ${fmt(hf)} m`,
          `hm = ΣK·v²/2g = ${fmt(v.K)}·${fmt(hv)} = ${fmt(hm)} m`,
        ],
      };
    },
  },
  // ------------------------------------------------------------
  {
    id: 'cap-secimi',
    group: 'icmesuyu',
    title: 'Boru çapı seçimi (hıza göre)',
    desc: 'Hedef hıza göre teorik çap ve standart çaplarda hız kontrolü.',
    inputs: [
      { id: 'Q', label: 'Debi', unit: 'L/s', def: 50 },
      { id: 'vh', label: 'Hedef hız', unit: 'm/s', def: 1.0, kabul: true },
      { id: 'vmin', label: 'Min. hız', unit: 'm/s', def: 0.5, kabul: true },
      { id: 'vmax', label: 'Maks. hız', unit: 'm/s', def: 2.0, kabul: true },
      { id: 'C', label: 'Hazen-Williams C (kayıp için)', def: 140 },
    ],
    compute(v) {
      const Q = v.Q / 1000;
      const D = Math.sqrt((4 * Q) / (Math.PI * v.vh));
      const rows = DN_SU.map((dn) => {
        const d = dn / 1000;
        const vel = Q / ((Math.PI * d * d) / 4);
        return { dn, vel, J: hazenWilliamsHf(Q, d, 1000, v.C), ok: vel >= v.vmin && vel <= v.vmax };
      }).filter((r) => r.vel <= v.vmax * 2 && r.vel >= v.vmin / 3);
      const best = rows.find((r) => r.ok && r.dn >= D * 1000) || rows.find((r) => r.ok);
      return {
        results: [
          R('Teorik çap', D * 1000, 'mm', { d: 1 }),
          R('Önerilen standart çap', best ? best.dn : NaN, 'mm', { main: true, d: 0 }),
          R('Önerilen çapta hız', best ? best.vel : NaN, 'm/s'),
          R('Önerilen çapta birim kayıp', best ? best.J : NaN, 'm/km'),
        ],
        steps: [`D = √(4Q/(π·v)) = √(4·${fmt(Q)}/(π·${fmt(v.vh)})) = ${fmt(D * 1000, 1)} mm`],
        table: {
          head: ['Çap (mm)', 'Hız (m/s)', 'J (m/km)', 'Uygun'],
          rows: rows.map((r) => [r.dn, fmt(r.vel), fmt(r.J), r.ok ? '✅' : '—']),
        },
        notes: ['Çaplar iç çap kabulüdür. Hız sınırları ' + KABUL],
      };
    },
  },
  // ------------------------------------------------------------
  {
    id: 'pompa',
    group: 'icmesuyu',
    title: 'Pompa gücü ve enerji',
    desc: 'Hidrolik güç, mil gücü, motor gücü ve günlük enerji tüketimi.',
    inputs: [
      { id: 'Q', label: 'Debi', unit: 'L/s', def: 50 },
      { id: 'H', label: 'Manometrik yükseklik', unit: 'm', def: 60, help: 'Geometrik yükseklik + tüm kayıplar' },
      { id: 'ep', label: 'Pompa verimi', unit: '%', def: 75 },
      { id: 'em', label: 'Motor verimi', unit: '%', def: 92 },
      { id: 'emn', label: 'Motor seçimi emniyet payı', unit: '%', def: 15, kabul: true },
      { id: 't', label: 'Günlük çalışma süresi', unit: 'saat', def: 20 },
      { id: 'fiyat', label: 'Elektrik birim fiyatı', unit: 'TL/kWh', def: 0, help: 'İsteğe bağlı' },
    ],
    compute(v) {
      const Q = v.Q / 1000;
      const Ph = (1000 * G * Q * v.H) / 1000;
      const Pm = Ph / (v.ep / 100);
      const Pe = Pm / (v.em / 100);
      const Psec = Pm * (1 + v.emn / 100);
      const E = Pe * v.t;
      const res = [
        R('Hidrolik güç', Ph, 'kW'),
        R('Mil gücü', Pm, 'kW'),
        R('Şebekeden çekilen güç', Pe, 'kW', { main: true }),
        R('Seçilecek motor ≥', Psec, 'kW'),
        R('Günlük enerji', E, 'kWh/gün'),
        R('Özgül enerji', E / (Q * 3600 * v.t), 'kWh/m³', { d: 4 }),
      ];
      if (v.fiyat > 0) res.push(R('Yıllık enerji maliyeti', E * 365 * v.fiyat, 'TL', { d: 0 }));
      return {
        results: res,
        steps: [
          `Ph = ρ·g·Q·H = 1000·9,81·${fmt(Q)}·${fmt(v.H)} / 1000 = ${fmt(Ph)} kW`,
          `Pmil = Ph/ηp = ${fmt(Ph)}/${fmt(v.ep / 100)} = ${fmt(Pm)} kW`,
          `Pelektrik = Pmil/ηm = ${fmt(Pm)}/${fmt(v.em / 100)} = ${fmt(Pe)} kW`,
        ],
      };
    },
  },
  // ------------------------------------------------------------
  {
    id: 'su-kaybi',
    group: 'icmesuyu',
    title: 'Su kaybı oranı',
    desc: 'Sisteme giren su, faturalanan ve faturalanmayan yetkili tüketimden kayıp ve gelir getirmeyen su.',
    inputs: [
      { id: 'giren', label: 'Sisteme giren su', unit: 'm³/yıl', def: 3000000 },
      { id: 'fat', label: 'Faturalanan yetkili tüketim', unit: 'm³/yıl', def: 2100000 },
      { id: 'fatsiz', label: 'Faturalanmayan yetkili tüketim', unit: 'm³/yıl', def: 60000 },
      { id: 'idari', label: 'Tahmini idari (görünür) kayıp', unit: 'm³/yıl', def: 0 },
      { id: 'L', label: 'Şebeke uzunluğu (isteğe bağlı)', unit: 'km', def: 0 },
    ],
    compute(v) {
      const yetkili = v.fat + v.fatsiz;
      const kayip = v.giren - yetkili;
      const fiziki = kayip - v.idari;
      const ggs = v.giren - v.fat;
      const res = [
        R('Toplam su kaybı', kayip, 'm³/yıl', { d: 0 }),
        R('Su kaybı oranı', (kayip / v.giren) * 100, '%', { main: true, d: 2 }),
        R('Fiziki kayıp', fiziki, 'm³/yıl', { d: 0 }),
        R('Gelir getirmeyen su', ggs, 'm³/yıl', { d: 0 }),
        R('Gelir getirmeyen su oranı', (ggs / v.giren) * 100, '%', { d: 2 }),
      ];
      if (v.L > 0) res.push(R('Birim fiziki kayıp', fiziki / v.L / 365, 'm³/km·gün', { d: 2 }));
      return {
        results: res,
        steps: [
          `Su kaybı = Giren − (Faturalanan + Faturasız yetkili) = ${fmt(v.giren)} − ${fmt(yetkili)} = ${fmt(kayip)} m³/yıl`,
          `Gelir getirmeyen su = Giren − Faturalanan = ${fmt(ggs)} m³/yıl`,
        ],
        notes: ['Su denge tablosu yaklaşımı. Hedef oranlar için Su Kayıplarının Kontrolü Yönetmeliği\'ni kontrol edin.'],
      };
    },
  },
  // ------------------------------------------------------------
  {
    id: 'dozaj',
    group: 'icmesuyu',
    title: 'Kimyasal dozaj (klor, koagülant vb.)',
    desc: 'Doz ve debiden günlük aktif madde, ticari ürün miktarı ve dozaj pompası debisi.',
    inputs: [
      { id: 'Q', label: 'Arıtılan debi', unit: 'm³/gün', def: 10000 },
      { id: 'doz', label: 'Doz (aktif madde)', unit: 'mg/L', def: 2 },
      { id: 'yuzde', label: 'Üründe aktif madde', unit: '%', def: 12, presets: [['NaOCl %12', 12], ['NaOCl %15', 15], ['Gaz klor', 100], ['Alüminyum sülfat %8 Al₂O₃', 8]] },
      { id: 'rho', label: 'Ürün yoğunluğu', unit: 'kg/L', def: 1.2 },
      { id: 'gun', label: 'Stok süresi', unit: 'gün', def: 30 },
    ],
    compute(v) {
      const akt = (v.Q * v.doz) / 1000;
      const urun = akt / (v.yuzde / 100);
      const L = urun / v.rho;
      return {
        results: [
          R('Aktif madde', akt, 'kg/gün'),
          R('Ticari ürün', urun, 'kg/gün'),
          R('Ticari ürün hacmi', L, 'L/gün'),
          R('Dozaj pompası debisi', L / 24, 'L/saat', { main: true }),
          R(`${fmt(v.gun, 0)} günlük stok`, (L * v.gun) / 1000, 'm³'),
        ],
        steps: [
          `Aktif = Q·doz/1000 = ${fmt(v.Q)}·${fmt(v.doz)}/1000 = ${fmt(akt)} kg/gün`,
          `Ürün = aktif/oran = ${fmt(akt)}/${fmt(v.yuzde / 100)} = ${fmt(urun)} kg/gün → /${fmt(v.rho)} = ${fmt(L)} L/gün`,
        ],
      };
    },
  },
  // ------------------------------------------------------------
  {
    id: 'ct',
    group: 'icmesuyu',
    title: 'Dezenfeksiyon CT değeri',
    desc: 'Temas tankında T₁₀ ve CT = C·T₁₀.',
    inputs: [
      { id: 'C', label: 'Çıkıştaki serbest klor', unit: 'mg/L', def: 0.5 },
      { id: 'V', label: 'Temas tankı hacmi', unit: 'm³', def: 500 },
      { id: 'Q', label: 'Maks. debi', unit: 'm³/saat', def: 600 },
      { id: 'BF', label: 'Perdeleme (baffling) faktörü T₁₀/T', type: 'select', def: '0.3', options: [['0.1', '0,1 – perdesiz, karışık'], ['0.3', '0,3 – zayıf'], ['0.5', '0,5 – orta'], ['0.7', '0,7 – iyi'], ['1.0', '1,0 – piston akım (boru)']] },
      { id: 'CTg', label: 'Gerekli CT (varsa)', unit: 'mg·dk/L', def: 0 },
    ],
    compute(v) {
      const T = (v.V / v.Q) * 60;
      const T10 = T * parseFloat(v.BF);
      const CT = v.C * T10;
      return {
        results: [R('Teorik bekleme süresi T', T, 'dk'), R('T₁₀', T10, 'dk'), R('CT', CT, 'mg·dk/L', { main: true })],
        steps: [`T = V/Q = ${fmt(v.V)}/${fmt(v.Q)}·60 = ${fmt(T)} dk;  T₁₀ = ${v.BF}·T = ${fmt(T10)} dk`, `CT = C·T₁₀ = ${fmt(v.C)}·${fmt(T10)} = ${fmt(CT)} mg·dk/L`],
        checks: v.CTg > 0 ? [C('Gerekli CT sağlanıyor mu', CT >= v.CTg, `${fmt(CT)} ≥ ${fmt(v.CTg)}`)] : [],
        notes: ['Gerekli CT; hedef mikroorganizma, sıcaklık ve pH\'a göre tablolardan alınır.'],
      };
    },
  },
  // ------------------------------------------------------------
  {
    id: 'cokeltim-filtre',
    group: 'icmesuyu',
    title: 'Çökeltim ve filtre boyutlandırma',
    desc: 'Çökeltim havuzu yüzey yükü ve bekleme süresi; filtre alanı ve sayısı.',
    inputs: [
      { id: 'Q', label: 'Debi', unit: 'm³/gün', def: 10000 },
      { id: 'n', label: 'Çökeltim havuzu sayısı', def: 2 },
      { id: 'L', label: 'Havuz boyu', unit: 'm', def: 30 },
      { id: 'B', label: 'Havuz genişliği', unit: 'm', def: 8 },
      { id: 'H', label: 'Su derinliği', unit: 'm', def: 3.5 },
      { id: 'vf', label: 'Filtrasyon hızı', unit: 'm/saat', def: 7.5, kabul: true },
      { id: 'nf', label: 'Filtre sayısı', def: 4 },
    ],
    compute(v) {
      const A = v.n * v.L * v.B;
      const SOR = v.Q / A;
      const t = ((A * v.H) / v.Q) * 24;
      const Af = v.Q / 24 / v.vf;
      return {
        results: [
          R('Toplam yüzey alanı', A, 'm²'),
          R('Yüzey yükü', SOR, 'm³/m²·gün', { main: true }),
          R('Yüzey yükü', SOR / 24, 'm/saat'),
          R('Bekleme süresi', t, 'saat'),
          R('Yatay hız', v.Q / 86400 / v.n / (v.B * v.H) * 1000, 'mm/s'),
          R('Gerekli toplam filtre alanı', Af, 'm²', { main: true }),
          R('Filtre başına alan', Af / v.nf, 'm²'),
          R('Bir filtre yıkamada iken hız', v.Q / 24 / (Af * (v.nf - 1) / v.nf), 'm/saat'),
        ],
        steps: [
          `Yüzey yükü = Q/A = ${fmt(v.Q)}/${fmt(A)} = ${fmt(SOR)} m³/m²·gün`,
          `Bekleme = V/Q = ${fmt(A * v.H)}/${fmt(v.Q)}·24 = ${fmt(t)} saat`,
          `Afiltre = Q/vf = ${fmt(v.Q / 24)}/${fmt(v.vf)} = ${fmt(Af)} m²`,
        ],
        notes: ['Tasarım kriterleri için literatür ve şartnameyi kontrol edin.'],
      };
    },
  },
];
