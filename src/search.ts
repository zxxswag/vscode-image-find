import type { Range } from './indexer';

export interface Query {
  text: string; pattern: string; regex: boolean; matchCase: boolean; wholeWord: boolean;
  separators: string;
}

export interface Results {
  ranges: Range[];
  truncated: boolean;
  error?: string;
}

function spansLines(pattern: string) {
  for (let i = 0; i < pattern.length; i++) {
    if (pattern[i] === '\n') return true;
    if (pattern[i] === '\\' && ['n', 'r', 'W'].includes(pattern[++i])) return true;
  }
  return false;
}

export function find(q: Query): Results {
  const result: Results = { ranges: [], truncated: false };
  if (!q.text || !q.pattern) return result;
  const separators = new Set(' \t\r\n' + q.separators);
  const source = q.regex ? q.pattern : q.pattern.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
  const multiline = q.regex ? spansLines(q.pattern) : q.pattern.includes('\n');
  const flags = 'gu' + (q.matchCase ? '' : 'i') + (multiline ? 'm' : '');
  let regex: RegExp;
  try {
    regex = new RegExp(source, flags);
  } catch (e) {
    return { ...result, error: (e as Error).message };
  }
  let offset = 0;
  for (const line of multiline ? [q.text] : q.text.split('\n')) {
    // matchAll advances by a Unicode code point on zero-length matches.
    for (const m of line.matchAll(regex)) {
      const from = m.index!, to = from + m[0].length;
      if (q.wholeWord) {
        const left = from === 0 || separators.has(line[from - 1]) || (to > from && separators.has(line[from]));
        const right = to === line.length || separators.has(line[to]) || (to > from && separators.has(line[to - 1]));
        if (!left || !right) continue;
      }
      if (result.ranges.length === 20000) return { ...result, truncated: true };
      result.ranges.push([offset + from, offset + to]);
    }
    offset += line.length + 1;
  }
  return result;
}
