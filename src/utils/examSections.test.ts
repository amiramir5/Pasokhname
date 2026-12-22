import test from 'node:test';
import assert from 'node:assert/strict';
import { ExamSession, ExamSection, QuestionItemData } from '../types/exam';
import { getExamSections, getSectionRanges, validateSections, examIncludesSubject } from './examSections';
import { calculateExamScore, computeSubjectProgress, getSubjectResults } from './scoring';

const sections: ExamSection[] = [
  { id: 'bio', subject: 'زیست‌شناسی', topic: 'سلول', questionCount: 2, durationMinutes: 3 },
  { id: 'physics', subject: 'فیزیک', topic: 'حرکت', questionCount: 2, durationMinutes: 4 },
];
const questions: QuestionItemData[] = [1, 2, 3, 4].map(n => ({
  questionNumber: n, correctOption: 1, selectedOption: n < 3 ? 1 : n === 3 ? 2 : null,
  marker: 'none', bookmarked: false, timeSpentSeconds: 10,
}));
const exam: ExamSession = {
  id: 'mixed', title: 'زیست و فیزیک', subject: 'زیست‌شناسی + فیزیک', topic: '', sections,
  questionCount: 4, durationMinutes: 7, difficulty: 'متوسط', hasNegativeMarking: true,
  showScoreImmediately: true, status: 'completed', elapsedSeconds: 40,
  createdAt: '2026-12-20T10:00:00Z', questions, scoreSummary: calculateExamScore(questions),
};

test('continuous question ranges and independent section durations', () => {
  assert.deepEqual(getSectionRanges(sections).map(s => [s.start, s.end]), [[1, 2], [3, 4]]);
  assert.equal(examIncludesSubject(exam, 'فیزیک'), true);
  assert.equal(examIncludesSubject(exam, 'شیمی'), false);
  assert.equal(validateSections(sections), null);
});

test('mixed exams contribute separate correct scores to each subject trend', () => {
  const results = getSubjectResults(exam);
  assert.equal(results[0].score.netPercentage, 100);
  assert.equal(results[1].score.netPercentage, -16.7);
  const stats = computeSubjectProgress([exam]);
  assert.equal(stats.length, 2);
  assert.equal(stats.find(s => s.subject === 'زیست‌شناسی')?.averageNetPercentage, 100);
  assert.equal(stats.find(s => s.subject === 'فیزیک')?.averageNetPercentage, -16.7);
});

test('legacy sessions retain their subject, duration and saved score', () => {
  const legacy = { ...exam, sections: undefined, subject: 'فیزیک' };
  assert.equal(getExamSections(legacy).length, 1);
  assert.equal(getExamSections(legacy)[0].questionCount, 4);
  assert.equal(getSubjectResults(legacy)[0].score, exam.scoreSummary);
});

test('duplicate subjects across chapters aggregate once in progress', () => {
  const repeated = { ...exam, sections: sections.map(s => ({ ...s, subject: 'زیست‌شناسی' })) };
  const results = getSubjectResults(repeated);
  assert.equal(results.length, 1);
  assert.equal(results[0].score.totalQuestions, 4);
  assert.equal(computeSubjectProgress([repeated])[0].examCount, 1);
});

test('section limits reject empty, invalid and oversized papers', () => {
  for (const invalid of [[], [{ ...sections[0], subject: ' ' }], [{ ...sections[0], questionCount: 0 }], [{ ...sections[0], questionCount: 1.5 }], [{ ...sections[0], durationMinutes: 0 }], Array.from({ length: 4 }, () => ({ ...sections[0], questionCount: 200 })), Array.from({ length: 3 }, () => ({ ...sections[0], durationMinutes: 300 }))]) {
    assert.ok(validateSections(invalid));
  }
});
