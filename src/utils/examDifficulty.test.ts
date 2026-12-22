import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDifficultyAssessments } from './difficultyRubric';
import { computeAutoDifficultyLevels, estimateDifficultyScore } from './examDifficulty';
import type { ExamSession } from '../types/exam';

const rating = { questionNumber: 1, reasoning: 3, concepts: 4, computation: 2, traps: 3, confidence: .9, questionType: 'ترکیبی', reason: 'نیازمند مقایسهٔ چند مفهوم و استدلال چندمرحله‌ای است.' };
test('difficulty rubric validates every dimension, confidence, unique and expected numbers', () => {
  const result = parseDifficultyAssessments([rating, rating, { ...rating, questionNumber: 2 }, { ...rating, reasoning: 7 }, { ...rating, confidence: .2 }], [1]);
  assert.equal(result.length, 1); assert.equal(result[0].score, 78);
  assert.deepEqual(parseDifficultyAssessments([{ ...rating, confidence: NaN }, { ...rating, confidence: Infinity }], [1]), []);
  assert.throws(() => parseDifficultyAssessments(null, [1]));
});
test('no content means unknown; repeated questions do not increase difficulty', () => {
  assert.equal(estimateDifficultyScore([]), undefined);
  const qs = parseDifficultyAssessments([rating], [1]);
  assert.equal(estimateDifficultyScore(qs), estimateDifficultyScore([...qs, ...qs]));
});
test('duration, count, negative marking, and other exams cannot change content difficulty', () => {
  const analysis = parseDifficultyAssessments([rating], [1]);
  const base = { id: 'first', difficulty: 'متوسط', difficultyAuto: true, difficultyAnalysis: analysis } as ExamSession;
  const variant = { ...base, questionCount: 200, durationMinutes: 1, hasNegativeMarking: true };
  assert.equal(computeAutoDifficultyLevels([base]).get('first'), 'سخت');
  assert.equal(computeAutoDifficultyLevels([variant, { ...base, id: 'harder', difficultyAnalysis: [{ ...analysis[0], score: 99 }] }]).get('first'), 'سخت');
});
test('manual and legacy labels stay unchanged rather than using legacy pace scores', () => {
  const legacy = { id: 'old', difficulty: 'آسان', difficultyScore: 99 } as ExamSession;
  assert.equal(computeAutoDifficultyLevels([legacy]).get('old'), 'آسان');
  assert.equal(computeAutoDifficultyLevels([{ ...legacy, difficultyAuto: false }]).size, 0);
});
