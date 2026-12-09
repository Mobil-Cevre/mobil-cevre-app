// Mevzuat takibi testleri: Resmî Gazete fihrist ayrıştırma, sınıflandırma, belge eşleştirme
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFihrist, classify } from '../scripts/rg_takip.mjs';
import { docKey, matchDocs } from '../app/js/updates.js';

const html = readFileSync(new URL('./fixtures/rg-fihrist-2026-12-08.html', import.meta.url), 'utf8');
const items = parseFihrist(html);
assert.equal(items.length, 2, 'fihristte 2 yönetmelik var');
assert.ok(items[0].url.startsWith('https://www.resmigazete.gov.tr/eskiler/2026/12/20261208-1'));
assert.ok(items[0].title.startsWith('Eskişehir Osmangazi'), 'başlık temizlenmeli (–– işareti atılmalı)');

// Sınıflandırma
assert.equal(classify('Su Kirliliği Kontrolü Yönetmeliğinde Değişiklik Yapılmasına Dair Yönetmelik').seviye, 'takip');
assert.equal(classify('Çevresel Etki Değerlendirmesi Yönetmeliğinde Değişiklik Yapılmasına Dair Yönetmelik').seviye, 'takip');
assert.equal(classify('Atıkların Karayolunda Taşınmasına İlişkin Tebliğ').seviye, 'ilgili');
assert.equal(classify('Mardin Güneybatı Çevre Yolu Projesi Kapsamında Acele Kamulaştırma Kararı'), null, 'çevre yolu hariç');
assert.equal(classify('X Üniversitesi Atık Yönetimi Uygulama ve Araştırma Merkezi Yönetmeliği'), null, 'üniversite hariç');
assert.equal(classify('Kamu Konutları Yönetmeliğinde Değişiklik'), null);

// Kütüphanedeki belgeyle eşleştirme
assert.equal(docKey('Su Kirliliği Kontrolü Yönetmeliği'), 'su kirliligi kontrolu');
assert.equal(docKey('Yönetmelik'), null, 'çok genel başlık eşleşmemeli');
const docs = [{ id: 'a', title: 'Su Kirliliği Kontrolü Yönetmeliği (2024 güncel)' }, { id: 'b', title: 'Kentsel Atıksu Arıtımı Yönetmeliği' }];
const m = matchDocs({ baslik: 'Su Kirliliği Kontrolü Yönetmeliğinde Değişiklik Yapılmasına Dair Yönetmelik' }, docs);
assert.deepEqual(m.map((x) => x.id), ['a']);
console.log('Takip testleri geçti.');
