import type { BoundingBoxQuestion } from '../types/exam';
import { fromFarsiDigits } from './farsi';

export interface TextGlyph { text: string; x: number; y: number; width: number; height: number }
export type Bounds = Pick<BoundingBoxQuestion, 'xmin' | 'ymin' | 'xmax' | 'ymax'>;
const clamp = (n: number, lo = 0, hi = 1000) => Math.max(lo, Math.min(hi, n));

/** Coordinates are normalized viewport coordinates, so rotation and render scale are already resolved. */
export function boxesFromText(glyphs: TextGlyph[], pageIndex: number): BoundingBoxQuestion[] {
  const candidates: { n: number; glyph: TextGlyph }[] = [];
  for (const g of glyphs) {
    const text = fromFarsiDigits(g.text).trim();
    // A spatial neighbour, not the next PDF stream item: RTL streams often reorder glyphs.
    const dash = /^\d{1,3}$/.test(text) && glyphs.some(other =>
      /^[-–—ـ]$/.test(other.text.trim()) && Math.abs(other.y - g.y) < Math.max(3, g.height * .35) &&
      Math.min(Math.abs(other.x + other.width - g.x), Math.abs(g.x + g.width - other.x)) < 9);
    const match = (dash ? `${text}-` : text).match(/^(?:\((\d{1,3})\)|(\d{1,3})\s*[-–—.])(?:\s|$|(?=[^\d]))/);
    const n = Number(match?.[1] || match?.[2]);
    if (n >= 1 && n <= 500 && g.y >= 35 && g.y <= 950) candidates.push({ n, glyph: g });
  }
  // Question numbers in a column align. Reject interior numbered statements/options.
  const groups: typeof candidates[] = [];
  for (const candidate of candidates.sort((a, b) => b.glyph.x - a.glyph.x)) {
    const group = groups.find(items => Math.abs(items[0].glyph.x - candidate.glyph.x) < 38);
    if (group) group.push(candidate); else groups.push([candidate]);
  }
  const columns = groups.filter(group => {
    const sorted = [...group].sort((a, b) => a.glyph.y - b.glyph.y);
    return sorted.length >= 2 && sorted.some((a, i) => i > 0 && a.n === sorted[i - 1].n + 1);
  });
  if (!columns.length || columns.length > 2) return [];
  const twoColumns = columns.length === 2 && Math.abs(columns[0][0].glyph.x - columns[1][0].glyph.x) > 250;
  if (columns.length === 2 && !twoColumns) return [];
  const divider = twoColumns ? clamp(Math.max(...columns[1].map(a => a.glyph.x + a.glyph.width)) + 18, 350, 650) : 500;
  const boxes: BoundingBoxQuestion[] = [];
  for (const [columnIndex, group] of columns.entries()) {
    const sorted = [...group].sort((a, b) => a.glyph.y - b.glyph.y);
    const xmin = twoColumns && columnIndex === 0 ? divider : 15;
    const xmax = twoColumns && columnIndex === 1 ? divider : 985;
    for (const [i, anchor] of sorted.entries()) {
      if (sorted.filter(a => a.n === anchor.n).length !== 1) return [];
      if (i > 0 && anchor.n !== sorted[i - 1].n + 1) return []; // ambiguous numbering → vision/review
      const top = anchor.glyph.y - Math.max(12, anchor.glyph.height * 1.3);
      const nextTop = sorted[i + 1] ? sorted[i + 1].glyph.y - Math.max(12, sorted[i + 1].glyph.height * 1.3) : 945;
      const content = glyphs.filter(g => g.x + g.width > xmin && g.x < xmax && g.y >= top && g.y < nextTop);
      const text = content.map(g => g.text).join(' ');
      if (text.replace(/\s/g, '').length < 25) return [];
      const lastY = Math.max(anchor.glyph.y + 30, ...content.map(g => g.y + g.height * .3));
      boxes.push({ id: `p${pageIndex}-text-${anchor.n}`, pageIndex, questionNumber: anchor.n,
        xmin, xmax, ymin: clamp(top - 3), ymax: clamp(sorted[i + 1] ? nextTop - 1 : lastY + 10),
        sourceText: text, detectionSource: 'text',
        reviewReasons: sorted[i + 1] ? [] : ['آخرین سؤال ستون: انتهای شکل و گزینه‌ها را بررسی کن.'],
      });
    }
  }
  return boxes;
}

export function setBound(box: Bounds, field: keyof Bounds, value: number): Bounds {
  if (!Number.isFinite(value)) return box;
  const result = { ...box, [field]: clamp(value) };
  if (field === 'xmin') result.xmin = Math.min(result.xmin, result.xmax - 20);
  if (field === 'xmax') result.xmax = Math.max(result.xmax, result.xmin + 20);
  if (field === 'ymin') result.ymin = Math.min(result.ymin, result.ymax - 15);
  if (field === 'ymax') result.ymax = Math.max(result.ymax, result.ymin + 15);
  return result;
}

export function moveBox(box: Bounds, dx: number, dy: number): Bounds {
  dx = clamp(dx, -box.xmin, 1000 - box.xmax);
  dy = clamp(dy, -box.ymin, 1000 - box.ymax);
  return { xmin: box.xmin + dx, xmax: box.xmax + dx, ymin: box.ymin + dy, ymax: box.ymax + dy };
}

/** Geometry checks are warnings, not a claim that the question was read correctly. */
export function reviewBoxes(boxes: BoundingBoxQuestion[]): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const box of boxes) {
    const reasons = [...(box.reviewReasons || [])];
    if (![box.xmin, box.ymin, box.xmax, box.ymax].every(Number.isFinite) ||
      box.xmin < 0 || box.ymin < 0 || box.xmax > 1000 || box.ymax > 1000 ||
      box.xmax - box.xmin < 20 || box.ymax - box.ymin < 15) reasons.push('ابعاد کادر نامعتبر است.');
    if (box.ymax - box.ymin > 750) reasons.push('کادر تقریباً تمام صفحه را گرفته؛ ادغام چند سؤال محتمل است.');
    if (boxes.some(other => other.id !== box.id && other.questionNumber === box.questionNumber)) reasons.push('شمارهٔ سؤال تکراری است.');
    const previousNumber = Math.max(0, ...boxes.filter(other => other.questionNumber < box.questionNumber).map(other => other.questionNumber));
    if (previousNumber > 0 && box.questionNumber - previousNumber > 1) reasons.push('در توالی شماره‌ها فاصله وجود دارد؛ سؤال جاافتاده یا شماره را بررسی کن.');
    for (const other of boxes) {
      if (other.id === box.id || other.pageIndex !== box.pageIndex) continue;
      const overlap = Math.max(0, Math.min(box.xmax, other.xmax) - Math.max(box.xmin, other.xmin)) *
        Math.max(0, Math.min(box.ymax, other.ymax) - Math.max(box.ymin, other.ymin));
      const area = Math.min((box.xmax - box.xmin) * (box.ymax - box.ymin), (other.xmax - other.xmin) * (other.ymax - other.ymin));
      if (area > 0 && overlap / area > .12) { reasons.push('هم‌پوشانی با سؤال دیگر؛ مرزها را بازبینی کن.'); break; }
    }
    if (!box.reviewed && box.detectionSource === 'vision') reasons.push('مختصات مدل تصویری هنوز دستی تأیید نشده است.');
    result.set(box.id, [...new Set(reasons)]);
  }
  return result;
}

/** Prefer a nearby blank stripe, never invent question splits from whitespace alone. */
export function nearestBlankRow(ink: number[], target: number, radius = 10): number {
  const center = Math.round(target);
  let best = center, bestCost = Infinity;
  for (let y = Math.max(1, center - radius); y <= Math.min(ink.length - 2, center + radius); y++) {
    const cost = (ink[y - 1] + ink[y] + ink[y + 1]) / 3 + Math.abs(y - target) * .0005;
    if (cost < bestCost) { bestCost = cost; best = y; }
  }
  return best;
}
