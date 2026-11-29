const fs = require('node:fs');
const path = require('node:path');
const { directory } = require('../lib/scan/printed-card-assets.json');

// Version the directory when changing the engine or model: the PWA caches public files by URL.
const target = path.join(__dirname, '..', 'public', directory);
fs.mkdirSync(target, { recursive: true });
const assets = [
  ['tesseract.js/dist/tesseract.min.js'],
  ['tesseract.js/dist/tesseract.min.js.LICENSE.txt'],
  ['tesseract.js/dist/worker.min.js'],
  ['tesseract.js/dist/worker.min.js.LICENSE.txt'],
  ['tesseract.js/LICENSE.md', 'tesseract-license.txt'],
  ['tesseract.js-core/tesseract-core-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js'],
  ['tesseract.js-core/LICENSE', 'core-license.txt'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'],
];
for (const [source, name] of assets) {
  fs.copyFileSync(require.resolve(source), path.join(target, name || path.basename(source)));
}
fs.copyFileSync(path.join(__dirname, '../lib/scan/printed-card-worker.js'), path.join(target, 'reader.js'));
