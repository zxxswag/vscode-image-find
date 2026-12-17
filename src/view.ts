import { indexWords, rectangles, tiles, type Tile, type TextIndex, type Word, type Box } from './indexer';
import { enhanceUnderscores } from './strokes';
import type { Query, Results } from './search';
import { el, image, reset, saveCamera, restoreCamera, highlight, reveal } from './preview';

declare const SEARCH_SOURCE: string;
declare function acquireVsCodeApi(): { postMessage(message: unknown): void };
const vscode = acquireVsCodeApi();
const bar = el('find');
const query = el('query') as HTMLTextAreaElement;
const button = (id: string) => el(id) as HTMLButtonElement;
const pressed = (id: string) => button(id).getAttribute('aria-pressed') === 'true';
const previous = button('prev'), next = button('next');
const count = el('count');
let separators = '';
let version = 0;
let phase: 'loading' | 'idle' | 'working' | 'ready' | 'loadError' | 'ocrError' = 'loading';
let parts: Tile[] = [];
let part = 0;
let words: Word[] = [];
let index: TextIndex | undefined;
let matches: Box[][] = [];
let selected = 0;
let truncated = false;
let worker: Worker | undefined;
let timeout: number | undefined;
let queued: number | undefined;

function status(label: string, error = false) {
  count.textContent = label;
  count.classList.toggle('error', error);
  previous.disabled = next.disabled = !matches.length;
}

function detail(message = '', retry = false) {
  el('detail').textContent = message;
  el('notice').hidden = !message;
  el('retry').hidden = !retry;
  el('field').classList.toggle('invalid', !!message && !retry);
}

function stopSearch() {
  clearTimeout(timeout);
  clearTimeout(queued);
  worker?.terminate();
  worker = undefined;
  matches = [];
  highlight([]);
  status('');
  detail();
}

function navigate(delta: number) {
  if (!matches.length) return;
  selected = (selected + delta + matches.length) % matches.length;
  status((selected + 1) + '/' + matches.length + (truncated ? '+' : ''));
  reveal(selected, matches[selected]);
}

function search() {
  if (bar.hidden || phase !== 'ready' || !index) return;
  stopSearch();
  if (!index.text) return status('未识别到文字');
  if (!query.value) return;
  const request: Query = {
    text: index.text, pattern: query.value, regex: pressed('regex'), matchCase: pressed('case'),
    wholeWord: pressed('whole'), separators,
  };
  // A cancellable worker keeps even pathological regexes away from VS Code and the preview.
  queued = window.setTimeout(() => {
    const url = URL.createObjectURL(new Blob([SEARCH_SOURCE], { type: 'text/javascript' }));
    const job = worker = new Worker(url);
    URL.revokeObjectURL(url);
    const fail = (message: string) => {
      if (worker !== job) return;
      stopSearch();
      detail(message);
    };
    timeout = window.setTimeout(() => fail('查找超时，请简化表达式。'), 1500);
    job.onerror = () => fail('无法运行查找，请重新打开图片。');
    job.onmessage = (event: MessageEvent<Results>) => {
      if (worker !== job || !index) return;
      const results = event.data;
      if (results.error) return fail('正则表达式无效。' + results.error);
      clearTimeout(timeout);
      job.terminate();
      worker = undefined;
      truncated = results.truncated;
      matches = rectangles(index, results.ranges);
      if (!matches.length) return status('无结果', true);
      highlight(matches);
      selected = 0;
      navigate(0);
    };
    job.postMessage(request);
  }, 60);
}

function failed(kind: 'loadError' | 'ocrError') {
  phase = kind;
  words = [];
  stopSearch();
  const load = kind === 'loadError';
  if (load) {
    el('stage').hidden = el('tools').hidden = true;
    el('loading').textContent = '无法打开图片，请检查文件。按 Ctrl+F 可重试。';
    el('loading').hidden = false;
  }
  status(load ? '加载失败' : '识别失败', true);
  detail(load ? '图片损坏或无法读取。' : '无法识别此图片，请重试或检查插件是否完整。', true);
}

function progress(value: number) {
  const percent = Math.min(99, Math.round(100 * (part + value) / parts.length));
  status('识别中 ' + percent + '%');
}

async function sendTile() {
  const id = version;
  try {
    const { x, y, width, height, scale } = parts[part];
    progress(0);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false })!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, x, y, width, height, 0, 0, width, height);
    const enhanced = enhanceUnderscores(ctx.getImageData(0, 0, width, height).data, width, height, scale);
    if (scale !== 1) {
      canvas.width = width * scale;
      canvas.height = height * scale;
    }
    if (enhanced) {
      ctx.putImageData(new ImageData(enhanced.pixels, canvas.width, canvas.height), 0, 0);
    } else if (scale !== 1) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, x, y, width, height, 0, 0, canvas.width, canvas.height);
    }
    const png = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(blob => blob ? resolve(blob) : reject(), 'image/png'));
    canvas.width = canvas.height = 0;
    const bytes = await png.arrayBuffer();
    if (id === version) vscode.postMessage({ type: 'tile', version, index: part, bytes, scale,
      width: image.naturalWidth, height: image.naturalHeight });
  } catch {
    if (id === version) failed('ocrError');
  }
}

// Estimate text height from runs of rows with horizontal contrast. Upscaling
// small screenshot fonts helps, but can turn large digits into different ones.
function recognitionScale() {
  const w = image.naturalWidth, h = image.naturalHeight;
  if (Math.max(w, h) > 1440) return 1;
  const sample = document.createElement('canvas');
  sample.width = w;
  sample.height = h;
  const ctx = sample.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  const heights: number[] = [];
  let run = 0;
  for (let y = 0; y <= h; y++) {
    let edges = 0;
    for (let x = 1; x < w && y < h; x++) {
      const i = (y * w + x) * 4;
      if (Math.abs(pixels[i + 1] - pixels[i - 3]) > 40) edges++;
    }
    if (edges >= 6) run++;
    else {
      if (run >= 4 && run <= 100) heights.push(run);
      run = 0;
    }
  }
  heights.sort((a, b) => a - b);
  return (heights[Math.floor(heights.length / 2)] ?? 12) < 17 ? 2 : 1;
}

function startOcr() {
  phase = 'working';
  parts = tiles(image.naturalWidth, image.naturalHeight, recognitionScale());
  part = 0;
  words = [];
  detail();
  void sendTile();
}

async function loadImage(bytes: ArrayBuffer) {
  const id = version;
  stopSearch();
  index = undefined;
  words = [];
  phase = 'loading';
  el('stage').hidden = el('tools').hidden = true;
  el('loading').textContent = '正在加载图片…';
  el('loading').hidden = false;
  const url = URL.createObjectURL(new Blob([bytes]));
  image.src = url;
  try {
    await image.decode();
    if (id !== version) return;
    phase = 'idle';
    reset();
    if (!bar.hidden) startOcr();
  } catch {
    if (id === version) failed('loadError');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function openFind() {
  const wasHidden = bar.hidden;
  if (wasHidden) saveCamera();
  bar.hidden = false;
  query.focus();
  query.select();
  if (phase === 'idle') startOcr();
  else if (phase === 'ready' && wasHidden) search();
}

function closeFind() {
  bar.hidden = true;
  stopSearch();
  restoreCamera();
  el('canvas').focus();
  if (phase === 'ocrError' || phase === 'loadError') failed(phase);
}

window.addEventListener('message', ({ data: msg }) => {
  if (msg.type === 'config') {
    separators = msg.separators;
    if (pressed('whole')) search();
  } else if (msg.type === 'find') {
    openFind();
  } else if (msg.type === 'image' || msg.type === 'loadError') {
    version = msg.version;
    if (msg.type === 'image') void loadImage(msg.bytes);
    else failed('loadError');
  } else if (msg.version === version && phase === 'working') {
    if (msg.type === 'progress') progress(msg.progress);
    if (msg.type === 'ocrError') failed('ocrError');
    if (msg.type === 'words' && msg.index === part) {
      for (const word of msg.words) words.push(word);
      if (++part < parts.length) return void sendTile();
      index = indexWords(words);
      words = [];
      phase = 'ready';
      search();
    }
  }
});

function updateQuery() {
  query.rows = Math.min(5, query.value.split('\n').length);
  search();
}

el('open').onclick = openFind;
el('close').onclick = closeFind;
previous.onclick = () => { navigate(-1); query.focus(); };
next.onclick = () => { navigate(1); query.focus(); };
el('retry').onclick = () => {
  query.focus();
  if (phase === 'loadError') vscode.postMessage({ type: 'reload' });
  else startOcr();
};
const toggles: Record<string, string> = { c: 'case', w: 'whole', r: 'regex' };
for (const key of Object.values(toggles)) {
  button(key).onclick = () => {
    button(key).setAttribute('aria-pressed', String(!pressed(key)));
    query.focus();
    search();
  };
}

query.addEventListener('input', e => {
  if (!(e as InputEvent).isComposing) updateQuery();
});
query.addEventListener('compositionend', updateQuery);
window.addEventListener('keydown', e => {
  if (e.isComposing || e.keyCode === 229) return;
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (mod && !e.altKey && !e.shiftKey && key === 'f') openFind();
  else if (key === 'f3') {
    if (bar.hidden) openFind();
    else navigate(e.shiftKey ? -1 : 1);
  } else if (bar.hidden) return;
  else if (key === 'escape') closeFind();
  else if (e.altKey && toggles[key]) button(toggles[key]).click();
  else if (e.target === query && key === 'enter') {
    if (mod) {
      query.setRangeText('\n', query.selectionStart, query.selectionEnd, 'end');
      updateQuery();
    } else navigate(e.shiftKey ? -1 : 1);
  } else if (e.target === query && query.rows === 1 && (key === 'arrowup' || key === 'arrowdown')) {
    navigate(key === 'arrowup' ? -1 : 1);
  } else return;
  e.preventDefault();
  e.stopPropagation();
}, true);

vscode.postMessage({ type: 'ready' });
