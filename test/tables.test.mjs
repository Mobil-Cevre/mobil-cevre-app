// Tablo ayrıştırma ve limit eşleştirme testleri (değerler hayalidir, gerçek limit değildir)
import assert from 'node:assert/strict';
import { parsePasted, cellNum, matchLimitRows } from '../app/js/tables.js';

// Excel'den (sekmeli) yapıştırma, Türkçe ondalık virgül korunmalı
let r = parsePasted('Parametre\tBirim\tA\tB\nKOİ\tmg/L\t111\t99\nAKM\tmg/L\t0,5\t—\n');
assert.deepEqual(r[0], ['Parametre', 'Birim', 'A', 'B']);
assert.equal(r[2][2], '0,5');
// Noktalı virgüllü CSV ve tırnaklı hücre
r = parsePasted('a;b\n"x; y";2');
assert.deepEqual(r[1], ['x; y', '2']);
// Tek sütun (ayraç yok)
assert.deepEqual(parsePasted('satır 1\nsatır 2'), [['satır 1'], ['satır 2']]);
// Sayı okuma
assert.equal(cellNum('0,5'), 0.5);
assert.equal(cellNum('1.234,5'), 1234.5);
assert.equal(cellNum('≤ 125'), 125);
assert.equal(cellNum('6-9'), 9);
assert.ok(Number.isNaN(cellNum('—')));
assert.ok(Number.isNaN(cellNum('Bak. not')));
// Limit satırı eşleştirme: farklı yazımlar
const t = {
  columns: ['Parametre', 'Birim', 'Kompozit 2 saat', 'Kompozit 24 saat'],
  rows: [
    ['Kimyasal Oksijen İhtiyacı (KOİ)', 'mg/L', '111', '99'],
    ['BOİ5', 'mg/L', '22', '11'],
    ['Askıda Katı Madde (AKM)', 'mg/L', '33', '—'],
    ['Toplam Azot', 'mg/L', '4,5', '4'],
    ['pH', '-', '6-9', '6-9'],
  ],
};
const m = matchLimitRows(t, 3);
assert.equal(m.KOI.value, 99);
assert.equal(m.BOI.value, 11);
assert.ok(Number.isNaN(m.AKM.value));
assert.equal(matchLimitRows(t, 2).TN.value, 4.5);
assert.equal(m.TP, undefined);
console.log('Tablo testleri geçti.');

// Resmî tablolardaki biçimler: dipnot işaretli değer, virgüllü parametre adı
assert.equal(cellNum('100*'), 100);
assert.equal(cellNum('6-9'), 9);
{
  const m = matchLimitRows({ rows: [['Kimyasal Oksijen İhtiyacı, KOI', 'mg/L', '300'], ['Toplam azot (N)*', 'mg/L', '100*']] }, 2);
  assert.equal(m.KOI.value, 300);
  assert.equal(m.TN.value, 100);
}
