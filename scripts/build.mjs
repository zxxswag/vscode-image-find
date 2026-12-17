import { build } from 'esbuild';
import { mkdir, copyFile, writeFile, readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

await mkdir('dist/data', { recursive: true });
// Force the library's remote-loader fallback to fail closed, even on a host
// with a built-in fetch. Both images and language packs are supplied locally.
const node = {
  bundle: true, platform: 'node', target: 'node18', format: 'cjs', external: ['vscode'],
  define: { 'global.fetch': 'undefined' },
  alias: { 'node-fetch': resolve('scripts/offline.cjs') },
};
const browser = { bundle: true, platform: 'browser', target: 'chrome120', format: 'iife' };
// The Chinese model contains legacy parameters. Bundle the complete Tesseract
// build for each CPU, keeping recognition in LSTM mode.
const aliases = Object.fromEntries(['', '-simd', '-relaxedsimd'].map(suffix => {
  const name = 'tesseract.js-core/tesseract-core' + suffix;
  return [name + '-lstm', name];
}));
const search = await build({ ...browser, entryPoints: ['src/searchWorker.ts'], write: false });
const bundles = await Promise.all([
  build({ ...node, entryPoints: ['src/extension.ts'], outfile: 'dist/extension.cjs', metafile: true }),
  build({ ...node, alias: { ...node.alias, ...aliases }, entryPoints: ['node_modules/tesseract.js/src/worker-script/node/index.js'],
    outfile: 'dist/ocr-worker.cjs', metafile: true }),
  build({ ...browser, entryPoints: ['src/view.ts'], outfile: 'dist/view.js',
    define: { SEARCH_SOURCE: JSON.stringify(search.outputFiles[0].text) } }),
]);
for (const file of ['view.css', 'view.html']) await copyFile('src/' + file, 'dist/' + file);

// Tesseract chooses one of these builds after probing CPU features.
for (const suffix of ['', '-simd', '-relaxedsimd']) {
  const file = 'tesseract-core' + suffix + '.wasm';
  await copyFile('node_modules/tesseract.js-core/' + file, 'dist/' + file);
}
for (const lang of ['eng', 'chi_sim']) {
  const file = lang + '.traineddata.gz';
  await copyFile('node_modules/@tesseract.js-data/' + lang + '/4.0.0_best_int/' + file, 'dist/data/' + file);
}

const packages = new Set(bundles.flatMap(b => Object.keys(b.metafile?.inputs ?? {}))
  .filter(path => path.startsWith('node_modules/')).map(path => path.split('/')[1]));
let notices = await readFile('THIRD_PARTY_NOTICES.md', 'utf8');
for (const pkg of [...packages].sort()) {
  const dir = join('node_modules', pkg);
  const file = (await readdir(dir)).find(x => /^(license|licence|copying)([.-].*)?$/i.test(x));
  if (!file) continue;
  notices += '\n\n## ' + pkg + '\n\n' + await readFile(join(dir, file), 'utf8');
}
await writeFile('dist/licenses.txt', notices);
