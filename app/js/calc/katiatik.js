import { R, C, fmt } from './core.js';

export default [
  {
    id: 'atik-miktari',
    group: 'katiatik',
    title: 'Atık miktarı projeksiyonu',
    desc: 'Nüfus ve kişi başı atık üretimindeki artışla yıllık ve toplam atık miktarı.',
    inputs: [
      { id: 'P', label: 'Başlangıç nüfusu', unit: 'kişi', def: 100000 },
      { id: 'r', label: 'Nüfus artış hızı', unit: '%/yıl', def: 1.5 },
      { id: 'w', label: 'Kişi başı atık', unit: 'kg/kişi·gün', def: 1.1 },
      { id: 'rw', label: 'Kişi başı atık artışı', unit: '%/yıl', def: 1, kabul: true },
      { id: 'geri', label: 'Kaynakta ayrı toplanan / geri kazanılan', unit: '%', def: 10, help: 'Bertarafa gitmeyen oran' },
      { id: 'y0', label: 'Başlangıç yılı', def: 2026 },
      { id: 'n', label: 'Projeksiyon süresi', unit: 'yıl', def: 20 },
    ],
    compute(v) {
      const rows = [];
      let top = 0, topB = 0;
      for (let i = 0; i <= v.n; i++) {
        const P = v.P * Math.pow(1 + v.r / 100, i);
        const w = v.w * Math.pow(1 + v.rw / 100, i);
        const t = (P * w * 365) / 1000;
        const tb = t * (1 - v.geri / 100);
        if (i < v.n) {
          top += t;
          topB += tb;
        }
        if (i % 5 === 0 || i === v.n) rows.push([v.y0 + i, fmt(P, 0), fmt(w, 3), fmt(t, 0), fmt(tb, 0)]);
      }
      const t0 = (v.P * v.w * 365) / 1000;
      return {
        results: [
          R('İlk yıl atık', t0, 'ton/yıl', { d: 0 }),
          R('İlk yıl atık', t0 / 365, 'ton/gün'),
          R(`${v.y0 + v.n} yılı atık`, (v.P * Math.pow(1 + v.r / 100, v.n) * v.w * Math.pow(1 + v.rw / 100, v.n) * 365) / 1000, 'ton/yıl', { d: 0 }),
          R(`${fmt(v.n, 0)} yıllık toplam atık`, top, 'ton', { d: 0 }),
          R(`${fmt(v.n, 0)} yıllık bertarafa giden`, topB, 'ton', { main: true, d: 0 }),
        ],
        table: { head: ['Yıl', 'Nüfus', 'kg/kişi·gün', 'Toplam t/yıl', 'Bertaraf t/yıl'], rows },
        steps: ['Wyıl = P0·(1+r)^i · w0·(1+rw)^i · 365/1000', `Toplam = Σ (i = 0…${fmt(v.n - 1, 0)}) Wyıl`],
      };
    },
  },
  {
    id: 'depolama',
    group: 'katiatik',
    title: 'Düzenli depolama hacmi ve ömrü',
    desc: 'Yıllık atıktan gerekli hücre hacmi; mevcut kapasiteye göre depolama alanı ömrü.',
    inputs: [
      { id: 'W', label: 'İlk yıl depolanacak atık', unit: 'ton/yıl', def: 36000 },
      { id: 'g', label: 'Yıllık artış', unit: '%/yıl', def: 2.5 },
      { id: 'rho', label: 'Sıkıştırılmış atık yoğunluğu', unit: 'ton/m³', def: 0.9, kabul: true, help: 'Kompaktörle tipik 0,8–1,0' },
      { id: 'ort', label: 'Örtü malzemesi oranı (hacimce)', unit: '%', def: 20, kabul: true, help: 'Atık hacmine eklenir' },
      { id: 'otur', label: 'Oturma / yoğunlaşma kazancı', unit: '%', def: 0, help: 'Uzun dönem oturma ile kazanılan hacim' },
      { id: 'mod', label: 'Kapasite girişi', type: 'select', def: 'alan', options: [['alan', 'Alan × ortalama yükseklik'], ['hacim', 'Doğrudan hacim']] },
      { id: 'A', label: 'Depolama alanı', unit: 'ha', def: 10, show: (v) => v.mod === 'alan' },
      { id: 'H', label: 'Ortalama atık yüksekliği', unit: 'm', def: 15, show: (v) => v.mod === 'alan' },
      { id: 'V', label: 'Depolama hacmi', unit: 'm³', def: 1500000, show: (v) => v.mod === 'hacim' },
      { id: 'hedef', label: 'Hedef ömür (gerekli hacim için)', unit: 'yıl', def: 20 },
    ],
    compute(v) {
      const k = (1 + v.ort / 100) * (1 - v.otur / 100);
      const Vyil = (i) => ((v.W * Math.pow(1 + v.g / 100, i)) / v.rho) * k;
      const cap = v.mod === 'alan' ? v.A * 10000 * v.H : v.V;
      let s = 0, life = 0;
      for (let i = 0; i < 300; i++) {
        const y = Vyil(i);
        if (s + y >= cap) {
          life = i + (cap - s) / y;
          break;
        }
        s += y;
        life = Infinity;
      }
      let need = 0;
      for (let i = 0; i < v.hedef; i++) need += Vyil(i);
      return {
        results: [
          R('İlk yıl gerekli hacim', Vyil(0), 'm³/yıl', { d: 0 }),
          R('İlk yıl günlük hacim', Vyil(0) / 365, 'm³/gün', { d: 1 }),
          R('Mevcut kapasite', cap, 'm³', { d: 0 }),
          R('Depolama alanı ömrü', life, 'yıl', { main: true, d: 1 }),
          R(`${fmt(v.hedef, 0)} yıl için gerekli hacim`, need, 'm³', { main: true, d: 0 }),
          R(`${fmt(v.hedef, 0)} yıl için gerekli alan (H ile)`, v.mod === 'alan' ? need / v.H / 10000 : null, 'ha', { d: 2 }),
        ],
        steps: [
          `Vyıl = W·(1+g)^i / ρ · (1 + örtü)·(1 − oturma) → ilk yıl ${fmt(v.W)}/${fmt(v.rho)}·${fmt(k, 3)} = ${fmt(Vyil(0), 0)} m³`,
          `Kapasite = ${v.mod === 'alan' ? `${fmt(v.A)} ha·10000·${fmt(v.H)} m = ` : ''}${fmt(cap, 0)} m³ → kümülatif hacim kapasiteye eşit olunca ömür = ${fmt(life, 1)} yıl`,
        ],
        notes: ['Şev, berm, yol ve tesis alanları brüt alandan düşülmelidir. Teknik ölçütler için Atıkların Düzenli Depolanmasına Dair Yönetmelik\'i kontrol edin.'],
      };
    },
  },
  {
    id: 'sizinti',
    group: 'katiatik',
    title: 'Sızıntı suyu tahmini (su dengesi)',
    desc: 'Yağış, yüzey akışı ve buharlaşmadan sızıntı suyu miktarı; depolama havuzu hacmi.',
    inputs: [
      { id: 'P', label: 'Yıllık yağış', unit: 'mm/yıl', def: 650 },
      { id: 'Cr', label: 'Yüzeysel akış katsayısı', def: 0.15, kabul: true, help: 'Açık hücre düşük, örtülü yüzey yüksek' },
      { id: 'ET', label: 'Gerçek buharlaşma-terleme', unit: 'mm/yıl', def: 300, kabul: true },
      { id: 'A', label: 'Aktif (açık) depolama alanı', unit: 'ha', def: 3 },
      { id: 'Ak', label: 'Kapatılmış alan', unit: 'ha', def: 5 },
      { id: 'kk', label: 'Kapatılmış alanda sızma oranı', unit: '% yağış', def: 5, kabul: true },
      { id: 'atik', label: 'Atıktan sıkışma ile çıkan su', unit: 'm³/yıl', def: 0, help: 'İsteğe bağlı' },
      { id: 'pik', label: 'En yağışlı ay / ortalama ay oranı', def: 2, kabul: true },
      { id: 'gun', label: 'Havuz bekletme süresi', unit: 'gün', def: 30 },
    ],
    compute(v) {
      const perk = Math.max(0, v.P * (1 - v.Cr) - v.ET); // mm/yıl
      const La = (perk / 1000) * v.A * 10000;
      const Lk = (v.P * (v.kk / 100) / 1000) * v.Ak * 10000;
      const L = La + Lk + v.atik;
      const gunluk = L / 365;
      const pikG = gunluk * v.pik;
      return {
        results: [
          R('Açık alanda sızma', perk, 'mm/yıl', { d: 0 }),
          R('Açık alandan sızıntı', La, 'm³/yıl', { d: 0 }),
          R('Kapatılmış alandan sızıntı', Lk, 'm³/yıl', { d: 0 }),
          R('Toplam sızıntı suyu', L, 'm³/yıl', { d: 0 }),
          R('Ortalama günlük', gunluk, 'm³/gün', { main: true, d: 1 }),
          R('Pik ay günlük', pikG, 'm³/gün', { d: 1 }),
          R('Ortalama debi', (gunluk / 86.4), 'L/s'),
          R(`Havuz hacmi (${fmt(v.gun, 0)} gün, pik)`, pikG * v.gun, 'm³', { main: true, d: 0 }),
        ],
        steps: [
          `Sızma = P·(1 − Cr) − ET = ${fmt(v.P)}·(1 − ${fmt(v.Cr)}) − ${fmt(v.ET)} = ${fmt(perk, 0)} mm/yıl`,
          `Açık alan: ${fmt(perk, 0)}/1000·${fmt(v.A)}·10000 = ${fmt(La, 0)} m³/yıl;  Kapalı alan: ${fmt(v.P)}·${fmt(v.kk / 100)}/1000·${fmt(v.Ak)}·10000 = ${fmt(Lk, 0)} m³/yıl`,
        ],
        notes: ['Basit yıllık su dengesidir; aylık su dengesi veya HELP modeli daha gerçekçi sonuç verir. Atığın tarla kapasitesi ihmal edilmiştir (güvenli tarafta).'],
      };
    },
  },
  {
    id: 'toplama',
    group: 'katiatik',
    title: 'Toplama aracı sayısı',
    desc: 'Günlük atık, araç kapasitesi ve sefer süresinden gerekli araç sayısı.',
    inputs: [
      { id: 'W', label: 'Toplanacak atık', unit: 'ton/gün', def: 120 },
      { id: 'V', label: 'Araç kasa hacmi', unit: 'm³', def: 16, presets: [['Küçük', 8], ['Orta', 13], ['Büyük', 16], ['Çok büyük', 20]] },
      { id: 'rho', label: 'Araçta sıkıştırılmış yoğunluk', unit: 'ton/m³', def: 0.45, kabul: true },
      { id: 'dol', label: 'Doluluk oranı', unit: '%', def: 90, kabul: true },
      { id: 'tt', label: 'Toplama süresi (sefer başı)', unit: 'saat', def: 2.5 },
      { id: 'tn', label: 'Gidiş-dönüş nakliye süresi', unit: 'saat', def: 1.0 },
      { id: 'tb', label: 'Boşaltma ve bekleme', unit: 'saat', def: 0.3 },
      { id: 'vard', label: 'Vardiya süresi', unit: 'saat', def: 8 },
      { id: 'vs', label: 'Günlük vardiya sayısı', def: 1 },
      { id: 'ver', label: 'Verimlilik (mola, garaj vb.)', unit: '%', def: 85, kabul: true },
      { id: 'yedek', label: 'Yedek araç oranı', unit: '%', def: 15, kabul: true },
    ],
    compute(v) {
      const kap = v.V * v.rho * (v.dol / 100);
      const sefer = v.tt + v.tn + v.tb;
      const saat = v.vard * (v.ver / 100);
      const seferArac = Math.max(1, Math.floor(saat / sefer)) * v.vs;
      const gerekSefer = Math.ceil(v.W / kap);
      const arac = Math.ceil(gerekSefer / seferArac);
      const top = Math.ceil(arac * (1 + v.yedek / 100));
      return {
        results: [
          R('Araç başı taşıma kapasitesi', kap, 'ton/sefer'),
          R('Sefer süresi', sefer, 'saat'),
          R('Araç başı günlük sefer', seferArac, 'sefer', { d: 0 }),
          R('Gerekli günlük sefer', gerekSefer, 'sefer', { d: 0 }),
          R('Çalışan araç sayısı', arac, 'araç', { d: 0 }),
          R('Yedek dahil araç sayısı', top, 'araç', { main: true, d: 0 }),
        ],
        steps: [
          `Kapasite = V·ρ·doluluk = ${fmt(v.V)}·${fmt(v.rho)}·${fmt(v.dol / 100)} = ${fmt(kap)} ton`,
          `Sefer/araç = ⌊${fmt(v.vard)}·${fmt(v.ver / 100)}/${fmt(sefer)}⌋·${fmt(v.vs, 0)} = ${seferArac};  gerekli sefer = ⌈${fmt(v.W)}/${fmt(kap)}⌉ = ${gerekSefer}`,
          `Araç = ⌈${gerekSefer}/${seferArac}⌉ = ${arac} → yedekli ⌈${arac}·${fmt(1 + v.yedek / 100)}⌉ = ${top}`,
        ],
      };
    },
  },
  {
    id: 'kompost',
    group: 'katiatik',
    title: 'Kompost karışımı (C/N ve nem)',
    desc: 'Organik atık ile yapı malzemesinin (dal-budak, saman vb.) hedef C/N oranı için karışım oranı; karışım nemi ve ürün miktarı.',
    inputs: [
      { id: 'W', label: 'Organik atık (yaş)', unit: 'ton/gün', def: 20 },
      { id: 'M1', label: 'Organik atık nemi', unit: '%', def: 70 },
      { id: 'N1', label: 'Organik atık N (kuru bazda)', unit: '%', def: 2.5 },
      { id: 'CN1', label: 'Organik atık C/N', def: 15 },
      { id: 'M2', label: 'Yapı malzemesi nemi', unit: '%', def: 20 },
      { id: 'N2', label: 'Yapı malzemesi N (kuru bazda)', unit: '%', def: 0.5 },
      { id: 'CN2', label: 'Yapı malzemesi C/N', def: 80 },
      { id: 'T', label: 'Hedef C/N', def: 30, kabul: true },
      { id: 'kay', label: 'Kompostlaşmada kuru madde kaybı', unit: '%', def: 40, kabul: true },
      { id: 'Mu', label: 'Ürün nemi', unit: '%', def: 35 },
    ],
    compute(v) {
      const C1 = v.CN1 * v.N1, C2 = v.CN2 * v.N2;
      const x = (C1 - v.T * v.N1) / (v.T * v.N2 - C2); // kg kuru 2 / kg kuru 1
      if (!(x > 0)) throw new Error('Bu malzemelerle hedef C/N oranına ulaşılamaz (hedef iki malzemenin C/N değerleri arasında olmalı)');
      const D1 = v.W * (1 - v.M1 / 100);
      const D2 = D1 * x;
      const W2 = D2 / (1 - v.M2 / 100);
      const nem = (1 - (D1 + D2) / (v.W + W2)) * 100;
      const urunKM = (D1 + D2) * (1 - v.kay / 100);
      const urun = urunKM / (1 - v.Mu / 100);
      return {
        results: [
          R('Kuru bazda karışım oranı', x, 'kg yapı / kg atık', { d: 3 }),
          R('Gerekli yapı malzemesi (yaş)', W2, 'ton/gün', { main: true }),
          R('Karışım miktarı (yaş)', v.W + W2, 'ton/gün'),
          R('Karışım nemi', nem, '%', { d: 1 }),
          R('Kompost ürünü', urun, 'ton/gün', { main: true }),
        ],
        checks: [C('Karışım nemi %50–60 (literatür)', nem >= 50 && nem <= 60, `%${fmt(nem, 1)}`)],
        steps: [
          `C1 = C/N1·N1 = ${fmt(C1)} %, C2 = ${fmt(C2)} %`,
          `x = (C1 − T·N1)/(T·N2 − C2) = (${fmt(C1)} − ${fmt(v.T)}·${fmt(v.N1)})/(${fmt(v.T)}·${fmt(v.N2)} − ${fmt(C2)}) = ${fmt(x, 3)}`,
          `Kuru atık = ${fmt(v.W)}·${fmt(1 - v.M1 / 100)} = ${fmt(D1)} t;  yapı (kuru) = ${fmt(D2)} t → yaş ${fmt(W2)} t`,
        ],
        notes: ['Nem %60\'ın üzerindeyse daha kuru yapı malzemesi veya geri devir kompost eklenmelidir.'],
      };
    },
  },
];
