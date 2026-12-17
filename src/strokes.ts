// Recover thin underscores before OCR segmentation. Only process flat-background
// screenshots. Measurements are in source pixels, independent of the preview zoom.
export interface Stroke { x0: number; x1: number; y: number }

function background(rgba: Uint8ClampedArray) {
  const hist = new Uint32Array(256);
  let mode = 0;
  // A sparse sample keeps the common non-screenshot path inexpensive.
  for (let i = 0; i < rgba.length; i += 4 * 13) {
    const gray = Math.round((3 * rgba[i] + 6 * rgba[i + 1] + rgba[i + 2]) / 10);
    if (++hist[gray] > hist[mode]) mode = gray;
  }
  if (hist[mode] < rgba.length / (4 * 13) * 0.4 || (mode > 95 && mode < 160)) return;
  return mode;
}

function underlines(ink: Uint8Array, w: number, h: number) {
  const found: Stroke[] = [];
  // Count the rows with ink in a strip alongside the candidate. Letters should
  // rise above an underscore, but continue below a hyphen or minus sign.
  function occupied(left: number, right: number, top: number, bottom: number) {
    let rows = 0;
    for (let y = Math.max(0, top); y < Math.min(h, bottom); y++) {
      for (let x = Math.max(0, left); x < Math.min(w, right); x++) {
        if (ink[y * w + x] >= 80) { rows++; break; }
      }
    }
    return rows;
  }
  for (let y = 3; y < h - 1; y++) {
    const row = y * w;
    for (let x = 0; x < w;) {
      if (ink[row + x] < 80) { x++; continue; }
      const x0 = x;
      while (x < w && ink[row + x] >= 80) x++;
      const len = x - x0;
      if (len < 5 || len > 32) continue;
      const depth = Math.max(3, Math.round(len * 0.38));
      // A letter's baseline (for example the foot of 'L') has a stroke
      // joining one of its ends. An underscore has a clear column above it.
      if (occupied(x0, x, y - 1, y) ||
          occupied(x0 + 1, x - 1, y - Math.round(len * 0.8), y) ||
          occupied(x0 + 1, x - 1, y + 1, y + depth)) continue;
      const top = y - Math.ceil(len * 1.35);
      if (occupied(x0 - len, x0, top, y) < 3 || occupied(x, x + len, top, y) < 3) continue;
      if (occupied(x0 - len, x0, y + 1, y + depth) > 1 ||
          occupied(x, x + len, y + 1, y + depth) > 1) continue;
      found.push({ x0, x1: x, y });
    }
  }
  return found;
}

// Return undefined to keep the normal image pipeline (photos, ordinary text,
// already thick strokes). Never substitute a space in the recognized text.
export function enhanceUnderscores(rgba: Uint8ClampedArray, w: number, h: number, scale: number) {
  const bg = background(rgba);
  if (bg === undefined) return;
  const dark = bg < 128;
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < ink.length; i++) {
    const off = i * 4;
    const gray = (3 * rgba[off] + 6 * rgba[off + 1] + rgba[off + 2]) / 10;
    ink[i] = Math.max(0, Math.round(dark ? gray - bg : bg - gray));
  }
  const strokes = underlines(ink, w, h);
  if (!strokes.length) return;
  for (const { x0, x1, y } of strokes) {
    ink.fill(255, (y - 1) * w + x0, (y - 1) * w + x1);
    ink.fill(255, y * w + x0, y * w + x1);
  }

  // Normalize polarity and contrast, then interpolate lightly at 2x. Heavy
  // smoothing can merge the reinforced bar into the next letter's descender.
  const pixels = new Uint8ClampedArray(w * scale * h * scale * 4);
  const tones = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) tones[v] = 255 - v * (dark ? 1.45 : 1.15);
  let offset = 0;
  for (let y = 0; y < h * scale; y++) {
    const row = Math.floor(y / scale) * w;
    const dy = y % 2 ? w : -w;
    for (let x = 0; x < w * scale; x++) {
      const i = row + Math.floor(x / scale);
      const value = tones[ink[i]];
      const dx = x % 2 ? 1 : -1;
      const horizontal = x > 0 && x < w * scale - 1 ? tones[ink[i + dx]] : value;
      const vertical = tones[ink[i + dy]] ?? value;
      const gray = scale === 1 ? value : Math.round((8 * value + horizontal + vertical) / 10);
      pixels[offset++] = gray;
      pixels[offset++] = gray;
      pixels[offset++] = gray;
      pixels[offset++] = 255;
    }
  }
  return { pixels, strokes };
}
