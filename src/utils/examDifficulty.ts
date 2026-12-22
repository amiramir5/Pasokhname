import type { DifficultyLevel, ExamSession } from '../types/exam';
import type { QuestionDifficulty } from './difficultyRubric';

/** Content scores are independent of the timer, paper length and other saved exams. */
export function estimateDifficultyScore(questions: QuestionDifficulty[]): number | undefined {
  if (!questions.length) return undefined;
  return Math.round(questions.reduce((sum, q) => sum + q.score, 0) / questions.length);
}

export function levelFromScore(score: number): DifficultyLevel {
  return score < 42 ? 'آسان' : score < 70 ? 'متوسط' : 'سخت';
}

export function deriveExamDifficultyScore(exam: ExamSession): number {
  if (exam.difficultyAnalysis?.length) return estimateDifficultyScore(exam.difficultyAnalysis)!;
  // Legacy scores used the time/count ratio. Preserve the old label, not that calculation.
  return exam.difficulty === 'آسان' ? 30 : exam.difficulty === 'سخت' ? 80 : 55;
}

export function computeAutoDifficultyLevels(exams: ExamSession[]): Map<string, DifficultyLevel> {
  return new Map(exams.filter(exam => exam.difficultyAuto !== false).map(exam =>
    [exam.id, exam.difficultyAnalysis?.length ? levelFromScore(deriveExamDifficultyScore(exam)) : exam.difficulty]));
}
