import { R, fmt } from './core.js';

const UNITS = {
  debi: { base: 'm³/s', u: { 'L/s': 1e-3, 'm³/s': 1, 'm³/saat': 1 / 3600, 'm³/gün': 1 / 86400, 'L/dk': 1 / 60000, 'L/gün': 1 / 8.64e7 } },
  basinc: { base: 'Pa', u: { bar: 1e5, kPa: 1e3, MPa: 1e6, 'mSS (su sütunu)': 9806.65, atm: 101325, psi: 6894.757 } },
  uzunluk: { base: 'm', u: { mm: 1e-3, cm: 1e-2, m: 1, km: 1e3, inç: 0.0254, ft: 0.3048 } },
  alan: { base: 'm²', u: { 'm²': 1, dekar: 1e3, hektar: 1e4, 'km²': 1e6 } },
  hacim: { base: 'm³', u: { L: 1e-3, 'm³': 1, 'hm³': 1e6 } },
  konsantrasyon: { base: 'mg/L', u: { 'mg/L': 1, 'g/m³': 1, 'ppm (su)': 1, 'µg/L': 1e-3, 'g/L': 1e3, 'kg/m³': 1e3 } },
};
const KAT = [['debi', 'Debi'], ['basinc', 'Basınç'], ['uzunluk', 'Uzunluk'], ['alan', 'Alan'], ['hacim', 'Hacim'], ['konsantrasyon', 'Konsantrasyon']];

export default [
  {
    id: 'kirlilik-yuku',
    group: 'genel',
    title: 'Kirlilik yükü',
    desc: 'Debi ve konsantrasyondan günlük yük; nüfus eşdeğeri.',
    inputs: [
      { id: 'Q', label: 'Debi', unit: 'm³/gün', def: 12000 },
      { id: 'c', label: 'Konsantrasyon', unit: 'mg/L', def: 250 },
      { id: 'ke', label: 'Kişi başı yük (NE için)', unit: 'g/kişi·gün', def: 60, help: 'BOİ₅ için 60 g/kişi·gün' },
    ],
    compute(v) {
      const L = (v.Q * v.c) / 1000;
      return {
        results: [R('Yük', L, 'kg/gün', { main: true }), R('Yük', (L * 365) / 1000, 'ton/yıl'), R('Nüfus eşdeğeri', (L * 1000) / v.ke, 'NE', { d: 0 })],
        steps: [`Yük = Q·C/1000 = ${fmt(v.Q)}·${fmt(v.c)}/1000 = ${fmt(L)} kg/gün`, `NE = Yük/(kişi başı yük) = ${fmt(L * 1000)}/${fmt(v.ke)} = ${fmt((L * 1000) / v.ke, 0)}`],
      };
    },
  },
  {
    id: 'birim',
    group: 'genel',
    title: 'Birim dönüştürücü',
    desc: 'Debi, basınç, uzunluk, alan, hacim, konsantrasyon.',
    inputs: [
      { id: 'kat', label: 'Büyüklük', type: 'select', def: 'debi', options: KAT },
      { id: 'x', label: 'Değer', def: 1 },
      ...KAT.map(([k]) => ({ id: 'u_' + k, label: 'Birim', type: 'select', def: Object.keys(UNITS[k].u)[0], options: Object.keys(UNITS[k].u).map((u) => [u, u]), show: (v) => v.kat === k })),
    ],
    compute(v) {
      const cat = UNITS[v.kat];
      const from = v['u_' + v.kat];
      const baseVal = v.x * cat.u[from];
      return {
        results: Object.entries(cat.u).map(([u, f]) => R(u, baseVal / f, '', { main: u === from })),
        steps: [],
      };
    },
  },
];
