import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Block } from 'tesseract.js';
import { extractWords, indexWords, rectangles, tiles } from '../src/indexer';
import { OcrService } from '../src/ocr';
import { enhanceUnderscores } from '../src/strokes';
import { find, type Query } from '../src/search';

function search(text: string, pattern: string, options: Partial<Query> = {}) {
  return find({ text, pattern, matchCase: false, regex: false, wholeWord: false, separators: '-.,()', ...options });
}

test('VS Code style text, punctuation, case and configurable word boundaries', () => {
  assert.deepEqual(search('DATA Data', 'data').ranges, [[0, 4], [5, 9]]);
  assert.deepEqual(search('DATA data', 'DATA', { matchCase: true }).ranges, [[0, 4]]);
  assert.deepEqual(search('USB_DATA_01 DATA-2', 'DATA', { wholeWord: true }).ranges, [[12, 16]]);
  assert.deepEqual(search('USB_DATA_01', 'DATA', { wholeWord: true, separators: '_' }).ranges, [[4, 8]]);
  assert.deepEqual(search('a.b a-b', 'a.b').ranges, [[0, 3]]);
  for (const c of '[]()*?^$+{}|.\\') assert.deepEqual(search(c, c).ranges, [[0, 1]]);
  assert.equal(search('文字查找', '文字', { wholeWord: true }).ranges.length, 0);
});

test('regex handles invalid patterns, multiline, zero length, unicode and limits', () => {
  const re = { regex: true };
  assert.ok(search('abc', '[', re).error);
  assert.deepEqual(search('DATA_01\nDATA_02', '^DATA_\\d+$', re).ranges, [[0, 7], [8, 15]]);
  assert.deepEqual(search('a\nb', 'a\\nb', re).ranges, [[0, 3]]);
  assert.deepEqual(search('a\nb', 'a\nb').ranges, [[0, 3]]);
  assert.deepEqual(search('😀中', '(?=.)', re).ranges, [[0, 0], [2, 2]]);
  assert.deepEqual(search('aaa', 'aa').ranges, [[0, 2]]);
  assert.equal(search('a'.repeat(20_001), 'a').truncated, true);
  assert.deepEqual(search('abc', '').ranges, []);
});

function blocks(text: string, x: number, y: number, exact = true) {
  const bbox = { x0: x, x1: x + 10 * text.length, y0: y, y1: y + 12 };
  const symbols = exact ? [...text].map((c, i) => ({
    text: c, bbox: { ...bbox, x0: x + 10 * i, x1: x + 10 * i + 10 },
  })) : [];
  return [{ paragraphs: [{ lines: [{ bbox, words: [{ text, bbox, symbols }] }] }] }] as unknown as Block[];
}

test('character highlights, word fallback, row order, CJK spaces, multi-line rectangles', () => {
  const tile = tiles(600, 600)[0];
  const index = indexWords([
    ...extractWords(blocks('片', 17, 50), tile),
    ...extractWords(blocks('图', 0, 51), tile),
    ...extractWords(blocks('USB_DATA_01', 0, 8), tile),
    ...extractWords(blocks('word', 0, 80, false), tile),
  ]);
  assert.equal(index.text, 'USB_DATA_01\n图片\nword');
  const hits = (q: string) => rectangles(index, search(index.text, q).ranges);
  assert.deepEqual(hits('DATA'), [[{ x0: 40, x1: 80, y0: 8, y1: 20 }]]);
  assert.deepEqual(hits('or'), [[{ x0: 0, x1: 40, y0: 80, y1: 92 }]]);
  assert.equal(hits('图片\nword')[0].length, 2);
  assert.equal(rectangles(index, [[0, 0]])[0][0].x1, 1);
  assert.deepEqual(extractWords(null, tile), []);
});

test('overlapping tiles keep a seam-crossing identifier just once at its original position', () => {
  const parts = tiles(3600, 3600);
  assert.equal(parts.length, 4);
  const index = indexWords(parts.flatMap(t =>
    extractWords(blocks('DATA', 1780 - t.x, 1795 - t.y), t)));
  assert.equal(index.text, 'DATA');
  assert.deepEqual(rectangles(index, [[0, 4]]), [[{ x0: 1780, x1: 1820, y0: 1795, y1: 1807 }]]);
  const word = extractWords(blocks('Hi', 10, 20), tiles(500, 500, 2)[0])[0];
  assert.deepEqual(word.box, { x0: 5, x1: 15, y0: 10, y1: 16 });
});

test('thin underscores are reinforced on both themes, preserving spaces, hyphens and letter strokes', () => {
  for (const dark of [true, false]) {
    const w = 48, h = 24;
    const pixels = new Uint8ClampedArray(w * h * 4);
    pixels.fill(dark ? 20 : 255);
    const draw = (x: number, y: number, len: number) => {
      const start = (y * w + x) * 4;
      pixels.fill(dark ? 200 : 20, start, start + len * 4);
    };
    for (let y = 4; y < 16; y++) {
      for (const x of [3, 16, 29, 42]) draw(x, y, 2);
    }
    draw(6, 10, 8); // mid-height hyphen
    draw(29, 16, 8); // foot of an L
    assert.equal(enhanceUnderscores(pixels, w, h, 2), undefined);
    draw(19, 18, 8);
    const original = pixels.slice();
    const enhanced = enhanceUnderscores(pixels, w, h, 2)!;
    assert.deepEqual(enhanced.strokes, [{ x0: 19, x1: 27, y: 18 }]);
    assert.equal(enhanced.pixels[(35 * w * 2 + 44) * 4], 0);
    assert.deepEqual(pixels, original);
  }
});

test('packaged offline OCR worker locates English symbols and Chinese text', { timeout: 30000 }, async () => {
  const engine = new OcrService(resolve('dist'));
  try {
    const data = await readFile('tests/fixtures/sample.png');
    const [tile] = tiles(960, 420);
    const words = await engine.recognize(data, tile, () => {}, () => true);
    const index = indexWords(words);
    assert.ok(index.text.includes('图片文字查找测试'), index.text);
    const hits = rectangles(index, search(index.text, 'DATA').ranges);
    assert.equal(hits.length, 4);
    assert.equal(search(index.text, 'DATA', { wholeWord: true }).ranges.length, 0);
    assert.equal(search(index.text, 'USB_DATA').ranges.length, 2);
    assert.equal(search(index.text, '_').ranges.length, 6);
    assert.equal(search(index.text, '图片文字').ranges.length, 1);
    assert.ok(hits[0][0].x0 > 120 && hits[0][0].x1 < 200);
    const han = rectangles(index, search(index.text, '找').ranges)[0][0];
    assert.ok(han.x0 > 195 && han.x1 < 246, 'single Chinese glyph must not cover its neighbours');
    assert.equal(search(index.text, 'DATA_\\d+', { regex: true }).ranges.length, 2);
    assert.deepEqual(await engine.recognize(data, tile, () => {}, () => false), []);
  } finally {
    engine.dispose();
  }
});
