import type { Block, Bbox } from 'tesseract.js';

export type Box = Bbox;
export interface Tile {
  x: number; y: number; width: number; height: number; scale: number;
  // Only retain glyphs whose centres lie inside the non-overlapping core.
  core: Box;
}
type Glyph = { text: string; box: Box };
export type Word = Glyph & { glyphs: Glyph[] };
export type TextIndex = { text: string; spans: { start: number; end: number; row: number; box: Box }[] };
export type Range = [number, number];

function slices(size: number) {
  const count = Math.ceil(size / 2560);
  return Array.from({ length: count }, (_, i) => {
    const lo = Math.floor(size * i / count);
    const hi = Math.floor(size * (i + 1) / count);
    return { lo, hi, from: Math.max(0, lo - 128), to: Math.min(size, hi + 128) };
  });
}

export function tiles(width: number, height: number, scale = 1): Tile[] {
  return slices(height).flatMap(y => slices(width).map(x => ({
    x: x.from, y: y.from, width: x.to - x.from, height: y.to - y.from, scale,
    core: { x0: x.lo, y0: y.lo, x1: x.hi, y1: y.hi },
  })));
}

function bounds(a: Box, b: Box): Box {
  return { x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1),
    y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) };
}

function valid(box?: Box) {
  return box && box.x1 > box.x0 && box.y1 > box.y0;
}

export function extractWords(blocks: Block[] | null, tile: Tile): Word[] {
  const { core, x, y, scale } = tile;
  const map = ({ x0, x1, y0, y1 }: Box) => ({
    x0: x + x0 / scale, x1: x + x1 / scale, y0: y + y0 / scale, y1: y + y1 / scale,
  });
  const result: Word[] = [];
  for (const block of blocks ?? []) for (const para of block.paragraphs) for (const line of para.lines) {
    // Use one vertical ownership test per line so punctuation stays with its neighbours.
    const cy = y + (line.bbox.y0 + line.bbox.y1) / (2 * scale);
    if (cy < core.y0 || cy >= core.y1) continue;
    for (const word of line.words) {
      if (!word.text.trim() || !valid(word.bbox)) continue;
      const symbols = word.symbols ?? [];
      const exact = symbols.every(s => valid(s.bbox)) && symbols.map(s => s.text).join('') === word.text;
      const glyphs = (exact ? symbols : [word]).map(s => ({ text: s.text, box: map(s.bbox) }))
        .filter(g => {
          const cx = (g.box.x0 + g.box.x1) / 2;
          return cx >= core.x0 && cx < core.x1;
        });
      if (!glyphs.length) continue;
      const box = map(word.bbox);
      if (glyphs.length !== (exact ? symbols.length : 1)) {
        box.x0 = glyphs[0].box.x0;
        box.x1 = glyphs[glyphs.length - 1].box.x1;
      }
      result.push({ text: glyphs.map(g => g.text).join(''), glyphs, box });
    }
  }
  return result;
}

const midY = (b: Box) => (b.y0 + b.y1) / 2;
const height = (b: Box) => b.y1 - b.y0;

function gap(a: Word, b: Word) {
  const dist = b.box.x0 - a.box.x1;
  const h = Math.max(height(a.box), height(b.box));
  // Preserve real inter-word gaps, removing segmentation spaces in Chinese and identifiers.
  if (dist > 2 * h) return '\n';
  if (dist < h && /\p{Script=Han}$/u.test(a.text) && /^\p{Script=Han}/u.test(b.text)) return '';
  if (dist < h * 0.22 || (dist < h * 0.55 &&
    (/[\p{Script=Han}_]$/u.test(a.text) || /^[\p{Script=Han}_]/u.test(b.text)))) return '';
  return ' ';
}

// A CJK symbol sometimes covers several adjacent characters even though the
// recognizer correctly split the text. Repair only visibly inconsistent runs
// of full-width ideographs, never a mixed-width Latin word or a fallback box.
function repairHanBoxes({ text, spans }: TextIndex) {
  for (const match of text.matchAll(/\p{Script=Han}{3,}/gu)) {
    const start = match.index!;
    const end = start + match[0].length;
    const run = spans.slice(lowerBound(spans, start), lowerBound(spans, end));
    if (run.length !== [...match[0]].length) continue;
    const full = run.map(s => s.box).reduce(bounds);
    const pitch = (full.x1 - full.x0) / run.length;
    if (pitch < height(full) * 0.5 || pitch > height(full) * 1.6) continue;
    const irregular = run.some(({ box }, i) =>
      box.x1 - box.x0 > pitch * 1.45 ||
      Math.abs((box.x0 + box.x1) / 2 - full.x0 - (i + 0.5) * pitch) > pitch * 0.36);
    if (!irregular) continue;
    const centres = run.map(s => midY(s.box)).sort((a, b) => a - b);
    const y = centres[Math.floor(run.length / 2)];
    run.forEach((s, i) => {
      s.box = { x0: full.x0 + pitch * i, x1: full.x0 + pitch * (i + 1),
        y0: Math.max(full.y0, y - pitch / 2), y1: Math.min(full.y1, y + pitch / 2) };
    });
  }
}

function lowerBound(spans: TextIndex['spans'], offset: number) {
  let lo = 0, hi = spans.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (spans[mid].start < offset) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function indexWords(words: Word[]): TextIndex {
  const result: TextIndex = { text: '', spans: [] };
  const rows: { anchor: Box; words: Word[] }[] = [];
  for (const word of words.sort((a, b) => midY(a.box) - midY(b.box))) {
    const row = rows.at(-1);
    if (row && midY(word.box) - midY(row.anchor) < 0.55 * Math.max(height(row.anchor), height(word.box))) {
      row.words.push(word);
    } else {
      rows.push({ anchor: word.box, words: [word] });
    }
  }
  let line = 0;
  for (const row of rows) {
    let prev: Word | undefined;
    for (const word of row.words.sort((a, b) => a.box.x0 - b.box.x0)) {
      const sep = prev ? gap(prev, word) : result.text ? '\n' : '';
      if (sep === '\n') line++;
      result.text += sep;
      for (const glyph of word.glyphs) {
        const start = result.text.length;
        result.text += glyph.text;
        result.spans.push({ start, end: result.text.length, row: line, box: glyph.box });
      }
      prev = word;
    }
  }
  repairHanBoxes(result);
  return result;
}

// Both ranges and spans use UTF-16 offsets, just like RegExp.exec. Walk them in order.
export function rectangles(index: TextIndex, ranges: Range[]): Box[][] {
  const { spans } = index;
  let i = 0;
  return ranges.map(([start, end]) => {
    while (i < spans.length && spans[i].end <= start) i++;
    const boxes: Box[] = [];
    let row = -1;
    for (let j = i; j < spans.length && spans[j].start < end && start < end; j++) {
      const s = spans[j];
      if (s.row !== row) boxes.push(s.box);
      else boxes[boxes.length - 1] = bounds(boxes[boxes.length - 1], s.box);
      row = s.row;
    }
    // Zero-width expressions and whitespace-only matches have no ink.
    if (!boxes.length && spans.length) {
      const left = spans[i - 1], right = spans[i];
      const b = right?.box ?? left.box;
      const x = right ? b.x0 : b.x1;
      if (left && right && left.row === right.row && end > start) {
        boxes.push({ ...b, x0: Math.min(left.box.x1, x - 1), x1: x });
      } else boxes.push({ ...b, x0: x, x1: x + 1 });
    }
    return boxes;
  });
}
