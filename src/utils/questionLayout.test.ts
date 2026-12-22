import test from 'node:test';
import assert from 'node:assert/strict';
import { boxesFromText, moveBox, nearestBlankRow, reviewBoxes, setBound, type TextGlyph } from './questionLayout';
import type { BoundingBoxQuestion } from '../types/exam';

function question(n: number, x: number, y: number): TextGlyph[] {
  return [{ text: `${n}- سؤال نمونه`, x, y, width: 30, height: 10 },
    { text: 'متن کامل سؤال و چهار گزینه برای بازبینی محتوای آزمون', x: x - 150, y: y + 20, width: 180, height: 10 }];
}
test('native text detects Persian/Arabic digits and non-adjacent split dash glyphs', () => {
  const glyphs = [...question(1, 900, 100), ...question(2, 900, 300)];
  glyphs[0].text = '۱'; glyphs[2].text = '٢';
  glyphs.push({ text: '-', x: 893, y: 100, width: 7, height: 10 }, { text: '–', x: 893, y: 300, width: 7, height: 10 });
  assert.deepEqual(boxesFromText(glyphs.reverse(), 3).map(b => b.questionNumber), [1, 2]);
  assert.ok(boxesFromText(glyphs, 3).every(b => b.pageIndex === 3 && b.sourceText));
});
test('two-column RTL layout keeps question boxes in their own column', () => {
  const boxes = boxesFromText([...question(1, 940, 100), ...question(2, 940, 400), ...question(3, 450, 100), ...question(4, 450, 400)], 0);
  assert.deepEqual(boxes.map(b => b.questionNumber), [1, 2, 3, 4]);
  assert.equal(boxes[0].xmin, boxes[2].xmax);
  assert.ok(boxes[0].xmin > 400 && boxes[0].xmin < 550);
});
test('ambiguous numbering, single anchors, short labels and option lists are not trusted', () => {
  assert.equal(boxesFromText(question(1, 900, 100), 0).length, 0);
  assert.equal(boxesFromText([...question(1, 900, 100), ...question(3, 900, 300)], 0).length, 0);
  assert.equal(boxesFromText([{ text: '1)', x: 900, y: 100, width: 10, height: 10 }, { text: '2)', x: 900, y: 200, width: 10, height: 10 }], 0).length, 0);
});
test('crop bounds never cross and movement preserves dimensions at page edges', () => {
  const b = { xmin: 10, xmax: 900, ymin: 20, ymax: 300 };
  assert.equal(setBound(b, 'ymin', 999).ymin, 285);
  assert.equal(setBound(b, 'xmax', 0).xmax, 30);
  assert.deepEqual(setBound(b, 'xmin', NaN), b);
  const moved = moveBox(b, -100, 900);
  assert.deepEqual(moved, { xmin: 0, xmax: 890, ymin: 720, ymax: 1000 });
});
test('review flags duplicate numbers, large overlaps and full-page model boxes', () => {
  const a: BoundingBoxQuestion = { id: 'a', questionNumber: 1, pageIndex: 0, xmin: 0, xmax: 1000, ymin: 0, ymax: 1000, detectionSource: 'vision' };
  const b = { ...a, id: 'b', ymax: 300 };
  const warnings = reviewBoxes([a, b]);
  assert.ok(warnings.get('a')!.length >= 4);
  assert.ok(warnings.get('b')!.some(s => s.includes('تکراری')));
  assert.equal(reviewBoxes([{ ...b, reviewed: true }]).get('b')!.length, 0);
});
test('pixel refinement prefers nearby whitespace without splitting questions', () => {
  const ink = new Array(100).fill(.5); ink[48] = ink[49] = ink[50] = 0;
  assert.equal(nearestBlankRow(ink, 52, 6), 49);
  assert.equal(nearestBlankRow(new Array(100).fill(0), 52, 6), 52);
});
