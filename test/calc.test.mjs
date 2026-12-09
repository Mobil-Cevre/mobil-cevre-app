// Hesap motoru doğrulama testleri: node test/calc.test.mjs
import assert from 'node:assert/strict';
import { manningPartial, hazenWilliamsHf, swameeJain } from '../app/js/calc/core.js';
import ic from '../app/js/calc/icmesuyu.js';
import kn from '../app/js/calc/kanalizasyon.js';
import ge from '../app/js/calc/genel.js';
import at from '../app/js/calc/atiksu.js';
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol * Math.abs(b), `${msg}: ${a} ≠ ${b}`);
const all = [...ic, ...kn, ...at, ...ge];
const defs = (c) => Object.fromEntries(c.inputs.map((i) => [i.id, i.type === 'select' ? i.def : Number(i.def)]));

// Manning tam dolu (elle): D=0.3, S=0.005, n=0.013
const A = Math.PI * 0.09 / 4, Rh = 0.075;
const Qd = (1 / 0.013) * A * Rh ** (2 / 3) * Math.sqrt(0.005);
let r = manningPartial(0.3, 0.005, 0.013, Qd / 2);
near(r.Qfull, Qd, 1e-9, 'Manning tam dolu');
near(r.hD, 0.5, 1e-4, 'Yarı dolu h/D');
near(r.v, Qd / A, 1e-4, 'Yarı dolu hız = tam dolu hız');
// Hazen-Williams: hız formu ile çapraz kontrol (v = 0.849 C R^0.63 S^0.54)
const hf = hazenWilliamsHf(0.05, 0.2, 1000, 130);
const v = 0.05 / (Math.PI * 0.04 / 4);
const S2 = (v / (0.849 * 130 * 0.05 ** 0.63)) ** (1 / 0.54);
near(hf / 1000, S2, 0.01, 'Hazen-Williams iki form');
// Swamee-Jain ~ Colebrook: Re=1e5, ε/D=0.001 → f≈0.0222
near(swameeJain(0.001, 1, 1e5), 0.0222, 0.02, 'Swamee-Jain');
// Harmon P=70000
const ad = kn.find((c) => c.id === 'atiksu-debisi').compute(defs(kn[0]));
near(ad.results.find((x) => x.label === 'Pik faktörü M').value, 1 + 14 / (4 + Math.sqrt(70)), 1e-9, 'Harmon');
// Geometrik nüfus
const nf = ic[0].compute({ ...defs(ic[0]), yontem: 'geo' });
near(nf.results[0].value, 51000 * Math.pow(51000 / 42000, 35 / 14), 1e-4, 'Geometrik nüfus');
// Birim: 1 L/s = 86.4 m³/gün
const br = ge.find((c) => c.id === 'birim').compute({ ...defs(ge[1]), x: 1 });
near(br.results.find((x) => x.label === 'm³/gün').value, 86.4, 1e-9, 'Birim');
// Minimum eğim: bulunan eğimde hız = vmin olmalı
const me = kn.find((c) => c.id === 'min-egim').compute(defs(kn.find((c) => c.id === 'min-egim')));
near(me.results.find((x) => x.label === 'Bu eğimde hız').value, 0.6, 1e-3, 'Min. eğimde hız');
assert.ok(me.results[0].value > 1 && me.results[0].value < 20, 'Min. eğim makul aralıkta (‰)');
// Aktif çamur, elle çözüm (20 °C, kd düzeltmesi yok):
// XV = 10·0,6·10000·195/(1+0,6) = 7 312 500 g → V = 2437,5 m³, HRT = 5,85 h, F/M = 0,2735
const acDef = defs(at.find((c) => c.id === 'aktif-camur'));
const ac = at.find((c) => c.id === 'aktif-camur').compute({ ...acDef, T: 20 });
const g = (o, l) => o.results.find((x) => x.label === l).value;
near(g(ac, 'Havuz hacmi V'), 2437.5, 1e-9, 'Aktif çamur hacim');
near(g(ac, 'Hidrolik bekleme süresi'), 5.85, 1e-9, 'HRT');
near(g(ac, 'F/M oranı'), 2000000 / (2437.5 * 3000), 1e-9, 'F/M');
near(g(ac, 'Geri devir oranı R'), 3750 / (8000 - 3750), 1e-9, 'Geri devir');
// Oksijen: Q(S0-S)/f - 1.42Px = 10000·195/1000/0.68 - 1.42·731 = 2867.6 - 1038.0
const ox = at.find((c) => c.id === 'oksijen').compute(defs(at.find((c) => c.id === 'oksijen')));
near(g(ox, 'Karbonlu O₂ ihtiyacı'), 1950 / 0.68 - 1.42 * 731, 1e-9, 'Oksijen');
// Izgara: vb = 0,3/(1·0,6·20/30) = 0,75 m/s
const iz = at.find((c) => c.id === 'izgara').compute(defs(at.find((c) => c.id === 'izgara')));
near(g(iz, 'Çubuklar arası geçiş hızı'), 0.75, 1e-9, 'Izgara geçiş hızı');
// Deşarj: limit girilmeyince kontrol yok; limit girilince aşım yakalanmalı
const dsC = at.find((c) => c.id === 'desarj');
assert.equal(dsC.compute(defs(dsC)).checks.length, 0, 'Varsayılan limit yok');
assert.equal(g(dsC.compute({ ...defs(dsC), KOIl: 50 }), 'Uygun olmayan'), 1, 'KOİ aşımı');
// Tüm hesaplar varsayılanlarla hatasız ve sonlu sonuç üretmeli
for (const c of all) {
  const out = c.compute(defs(c));
  assert.ok(out.results.length, c.id);
  for (const x of out.results.filter((x) => x.main)) assert.ok(x.value == null || isFinite(x.value), `${c.id} ana sonuç sonlu değil`);
  console.log('✓', c.id.padEnd(16), out.results.filter((x) => x.main).map((x) => `${x.label}=${x.value?.toFixed?.(3)} ${x.unit}`).join(' | '));
}
console.log('Tüm testler geçti.');
