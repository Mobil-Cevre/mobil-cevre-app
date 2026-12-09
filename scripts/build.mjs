// Vendor dosyalarını app/vendor altına kopyalar ve service worker önbellek listesini üretir.
import { cpSync, mkdirSync, readdirSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';

const root = new URL('..', import.meta.url).pathname;
const nm = join(root, 'node_modules');
const app = join(root, 'app');
const v = join(app, 'vendor');

const copies = [
  ['pdfjs-dist/build/pdf.min.mjs', 'pdfjs/pdf.min.mjs'],
  ['pdfjs-dist/build/pdf.worker.min.mjs', 'pdfjs/pdf.worker.min.mjs'],
  ['pdfjs-dist/cmaps', 'pdfjs/cmaps'],
  ['pdfjs-dist/standard_fonts', 'pdfjs/standard_fonts'],
  ['tesseract.js/dist/tesseract.min.js', 'tesseract/tesseract.min.js'],
  ['tesseract.js/dist/worker.min.js', 'tesseract/worker.min.js'],
  ['tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract/core/tesseract-core-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract/core/tesseract-core-simd-lstm.wasm.js'],
  ['@tesseract.js-data/tur/4.0.0_best_int/tur.traineddata.gz', 'tesseract/lang/tur.traineddata.gz'],
  ['mammoth/mammoth.browser.min.js', 'mammoth/mammoth.browser.min.js'],
  ['minisearch/dist/es/index.js', 'minisearch/index.js'],
];
for (const [from, to] of copies) {
  mkdirSync(join(v, to, '..'), { recursive: true });
  cpSync(join(nm, from), join(v, to), { recursive: true });
}

// Resmî Anthropic SDK'sı tarayıcıda tek dosya olarak çalışsın diye paketlenir.
await build({
  stdin: { contents: "export { default as Anthropic } from '@anthropic-ai/sdk';", resolveDir: root, loader: 'js' },
  bundle: true, format: 'esm', platform: 'browser', minify: true, legalComments: 'none',
  outfile: join(v, 'anthropic/sdk.mjs'), logLevel: 'warning',
});

// Asistanın sistem talimatı, özel skill dosyalarından üretilir (tek kaynak: skill/).
const sk = join(root, 'skill/cevre-muhendisligi-asistani');
const body = readFileSync(join(sk, 'SKILL.md'), 'utf8').replace(/^---[\s\S]*?---\s*/, '');
const refs = ['formuller.md', 'mevzuat-listesi.md']
  .map((f) => `\n\n<referans dosya="${f}">\n${readFileSync(join(sk, 'references', f), 'utf8').trim()}\n</referans>`)
  .join('');
writeFileSync(join(app, 'js/ai-skill.js'), `// Otomatik üretildi (scripts/build.mjs) – elle düzenleme.\nexport const SKILL_TEXT = ${JSON.stringify(body.trim() + refs)};\n`);

// Önbelleğe alınacak tüm dosyalar: [yol, içerik özeti]. Service worker yalnızca özeti
// değişen dosyaları yeniden indirir. Günlük değişen veri dosyaları önbellek listesine girmez.
const files = [];
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(p);
  }
};
walk(app);
const skip = new Set(['sw.js', 'sw-manifest.js', 'data/guncellemeler.json']);
const list = files
  .map((p) => relative(app, p).split('\\').join('/'))
  .filter((p) => !skip.has(p) && !p.endsWith('.map'))
  .sort();
const rev = (p) => createHash('sha256').update(readFileSync(join(app, p))).digest('hex').slice(0, 10);
const entries = list.map((p) => [p, rev(p)]);
const version = createHash('sha256').update(JSON.stringify(entries)).digest('hex').slice(0, 12);
writeFileSync(
  join(app, 'sw-manifest.js'),
  `self.APP_VERSION = ${JSON.stringify(version)};\nself.PRECACHE = ${JSON.stringify(entries)};\n`
);
console.log(`Sürüm ${version}, ${list.length} dosya önbelleğe alınacak.`);
