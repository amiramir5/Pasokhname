import test from 'node:test';
import assert from 'node:assert/strict';
import { comprehensiveSections, getBooklets } from './experimentalExam';
import { ExamSession } from '../types/exam';
import { requestGroq } from './groq';

test('comprehensive experimental exam has 155 questions and three shared booklet clocks', () => {
  const sections = comprehensiveSections();
  assert.equal(sections.reduce((sum, s) => sum + s.questionCount, 0), 155);
  const booklets = getBooklets({ sections } as ExamSession);
  assert.deepEqual(booklets.map(b => [b.start, b.end, b.startsAt, b.endsAt]), [[1,45,0,2700],[46,110,2700,7200],[111,155,7200,10800]]);
});

test('Groq rejects missing keys and too many images before sending requests', async () => {
  await assert.rejects(requestGroq('', 'test', {}), /Groq/);
  await assert.rejects(requestGroq('personal-key', 'answers', { imagesBase64: Array.from({length:4}, () => ({mimeType:'image/jpeg',data:'test'})) }), /۳/);
});
