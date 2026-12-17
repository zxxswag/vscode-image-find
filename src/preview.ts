import type { Box } from './indexer';

export const el = (id: string) => document.getElementById(id)!;
export const image = el('image') as HTMLImageElement;
const stage = el('stage');
const canvas = el('canvas');
const marks = document.getElementById('marks')!;

interface Camera { x: number; y: number; zoom: number; fit: boolean }
let camera: Camera = { x: 0, y: 0, zoom: 1, fit: true };
let snapshot: Camera | undefined;
let manual = false;
let current: SVGGElement | undefined;
const centerY = () => Math.max(1, innerHeight - 48) / 2;

function apply() {
  if (stage.hidden) return;
  const { naturalWidth: w, naturalHeight: h } = image;
  if (camera.fit) {
    camera.zoom = Math.min(1, Math.max(1, innerWidth - 24) / w, Math.max(1, innerHeight - 64) / h);
    camera.x = (innerWidth - w * camera.zoom) / 2;
    camera.y = centerY() - h * camera.zoom / 2;
  } else {
    // Leave room to centre matches at the very edges of the original image.
    const margin = Math.min(32, innerWidth / 2, innerHeight / 2);
    camera.x = Math.min(innerWidth - margin, Math.max(margin - w * camera.zoom, camera.x));
    camera.y = Math.min(innerHeight - margin, Math.max(margin - h * camera.zoom, camera.y));
  }
  stage.style.width = w * camera.zoom + 'px';
  stage.style.height = h * camera.zoom + 'px';
  stage.style.transform = 'translate(' + camera.x + 'px,' + camera.y + 'px)';
  el('zoom').textContent = Number((camera.zoom * 100).toFixed(camera.zoom < 0.1 ? 1 : 0)) + '%';
}

export function reset() {
  stage.hidden = el('tools').hidden = false;
  el('loading').hidden = true;
  const { naturalWidth: w, naturalHeight: h } = image;
  marks.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
  el('size').textContent = w + ' × ' + h;
  camera.fit = true;
  apply();
  snapshot = undefined;
  if (!el('find').hidden) saveCamera();
}

export function saveCamera() {
  snapshot = { ...camera };
  manual = false;
}

export function restoreCamera() {
  if (snapshot) camera = snapshot;
  snapshot = undefined;
  apply();
}

export function highlight(matches: Box[][]) {
  current = undefined;
  const svg = 'http://www.w3.org/2000/svg';
  const fragment = document.createDocumentFragment();
  for (const boxes of matches) {
    const group = document.createElementNS(svg, 'g');
    for (const b of boxes) {
      const rect = document.createElementNS(svg, 'rect');
      rect.setAttribute('x', String(b.x0 - 1));
      rect.setAttribute('y', String(b.y0 - 1));
      rect.setAttribute('width', String(b.x1 - b.x0 + 2));
      rect.setAttribute('height', String(b.y1 - b.y0 + 2));
      rect.setAttribute('rx', '1.5');
      group.append(rect);
    }
    fragment.append(group);
  }
  marks.replaceChildren(fragment);
}

export function reveal(index: number, boxes: Box[]) {
  current?.classList.remove('current');
  current = marks.children[index] as SVGGElement;
  current.classList.add('current');
  const b = boxes[0];
  const top = el('find').getBoundingClientRect().bottom + 8;
  const bottom = innerHeight - 54;
  const targetY = (top + bottom) / 2;
  const targetZoom = Math.min(4, 21 / Math.max(1, b.y1 - b.y0), (innerWidth - 32) / (b.x1 - b.x0));
  const small = (b.y1 - b.y0) * camera.zoom < 14;
  const zoom = manual || !small ? camera.zoom : Math.max(camera.zoom, targetZoom);
  const fits = camera.fit && zoom === camera.zoom && b.y0 * zoom + camera.y > top
    && b.y1 * zoom + camera.y < bottom;
  if (!fits) {
    camera = { x: innerWidth / 2 - (b.x0 + b.x1) / 2 * zoom,
      y: targetY - (b.y0 + b.y1) / 2 * zoom, zoom, fit: false };
    apply();
  }
}

function zoomTo(value: number, x = innerWidth / 2, y = centerY()) {
  manual = true;
  const zoom = Math.max(Math.min(0.01, camera.zoom), Math.min(32, value));
  const ratio = zoom / camera.zoom;
  camera = { x: x - (x - camera.x) * ratio, y: y - (y - camera.y) * ratio, zoom, fit: false };
  apply();
}

function fit() {
  manual = camera.fit = true;
  apply();
}

el('fit').onclick = fit;
el('zoom').onclick = () => zoomTo(1);
el('plus').onclick = () => zoomTo(camera.zoom * 1.25);
el('minus').onclick = () => zoomTo(camera.zoom / 1.25);
window.addEventListener('resize', apply);
canvas.ondblclick = e => camera.fit ? zoomTo(1, e.clientX, e.clientY) : fit();
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  if (!stage.hidden) zoomTo(camera.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY);
}, { passive: false });

let drag: { x: number; y: number } | undefined;
canvas.onpointerdown = e => {
  if (e.button !== 0 || stage.hidden) return;
  canvas.setPointerCapture(e.pointerId);
  drag = { x: e.clientX - camera.x, y: e.clientY - camera.y };
};
canvas.onpointermove = e => {
  if (!drag) return;
  camera.fit = false;
  camera.x = e.clientX - drag.x;
  camera.y = e.clientY - drag.y;
  apply();
};
canvas.onlostpointercapture = () => { drag = undefined; };
