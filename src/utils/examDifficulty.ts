import { DifficultyLevel, ExamSession } from '../types/exam';

/**
 * سطح سختی خودکار
 * -----------------
 * دو لایه داریم:
 *  ۱) یک «امتیاز خام» ۰ تا ۱۰۰ که از مشخصات خود آزمون ساخته می‌شود
 *     (زمان هر سوال، تعداد سوال، درس، نمره منفی و واژه‌های مبحث).
 *  ۲) یک «سطح‌بندی نسبی» نسبت به سابقه‌ی خود کاربر: اگر بعداً آزمون بسیار سخت‌تری
 *     اضافه شود، آزمون‌های قبلی یک پله پایین می‌آیند (مثلاً سخت ← متوسط).
 */

export interface DifficultyInput {
  questionCount: number;
  durationMinutes: number;
  subject?: string;
  topic?: string;
  hasNegativeMarking?: boolean;
}

/** وزن نسبی دروس بر اساس معمول کنکور (۰ تا ۱) */
function subjectWeight(subject?: string): number {
  if (!subject) return 0.04;
  const value = subject.trim();
  if (/ریاضی|حساب|هندسه|گسسته/.test(value)) return 0.12;
  if (/فیزیک/.test(value)) return 0.11;
  if (/شیمی/.test(value)) return 0.09;
  if (/زیست/.test(value)) return 0.07;
  if (/عربی|ادبیات|زبان فارسی/.test(value)) return 0.05;
  if (/زبان انگلیسی/.test(value)) return 0.03;
  if (/دینی|اندیشه|زمین/.test(value)) return 0.02;
  return 0.05;
}

/** واژه‌هایی که نشان می‌دهند آزمون جمع‌بندی/جامع است */
function topicComplexityBonus(topic?: string): number {
  if (!topic) return 0;
  const text = topic.trim();
  if (!text) return 0;
  let bonus = 0;
  if (/جامع|جمع‌بندی|جمع بندی|کنکور|آزمون سراسری/.test(text)) bonus += 0.06;
  if (/پیشرفته|دشوار|سخت|ترکیبی|چندفصلی/.test(text)) bonus += 0.04;
  return Math.min(bonus, 0.1);
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** امتیاز خام سختی از مشخصات آزمون (۰ تا ۱۰۰) */
export function estimateDifficultyScore(input: DifficultyInput): number {
  const questionCount = Math.max(1, input.questionCount || 1);
  const durationMinutes = Math.max(1, input.durationMinutes || 1);

  // ثانیه‌ی اختصاص‌یافته به هر سوال: هرچه کمتر، آزمون فشرده‌تر و سخت‌تر
  const secondsPerQuestion = (durationMinutes * 60) / questionCount;
  const pace = clamp((120 - secondsPerQuestion) / 80, 0, 1);

  // گستردگی آزمون: تعداد سوال بیشتر معمولاً یعنی پوشش بیشتر و سختی بالاتر
  const breadth = clamp((questionCount - 10) / 40, 0, 1);

  const negative = input.hasNegativeMarking ? 0.08 : 0;
  const subject = subjectWeight(input.subject);
  const topic = topicComplexityBonus(input.topic);

  const raw =
    14 + pace * 52 + breadth * 16 + subject * 100 * 0.12 + negative * 100 * 0.4 + topic * 100;

  return Math.round(clamp(raw, 8, 98));
}

const ABSOLUTE_EASY_MAX = 42;
const ABSOLUTE_MEDIUM_MAX = 70;

export function levelFromScore(score: number): DifficultyLevel {
  if (score < ABSOLUTE_EASY_MAX) return 'آسان';
  if (score < ABSOLUTE_MEDIUM_MAX) return 'متوسط';
  return 'سخت';
}

/**
 * سطح یک آزمون با توجه به سابقه:اگر آزمون سخت‌تری در تاریخچه باشد، سطح پایین می‌آید.
 */
function relativeLevel(
  score: number,
  maxScore: number,
  totalAutoExams: number
): DifficultyLevel {
  const absolute = levelFromScore(score);
  if (totalAutoExams < 2) return absolute;

  const ratio = score / Math.max(1, maxScore);
  if (ratio < 0.55) return 'آسان';
  if (ratio < 0.8) return absolute === 'سخت' ? 'متوسط' : absolute;
  return absolute === 'آسان' ? 'متوسط' : absolute;
}

/** امتیاز ذخیره‌شده هر آزمون؛ اگر نبود از مشخصات و سطح قبلی تخمین زده می‌شود */
export function deriveExamDifficultyScore(exam: ExamSession): number {
  if (typeof exam.difficultyScore === 'number' && Number.isFinite(exam.difficultyScore)) {
    return exam.difficultyScore;
  }
  const estimated = estimateDifficultyScore({
    questionCount: exam.questionCount,
    durationMinutes: exam.durationMinutes,
    subject: exam.subject,
    topic: exam.topic,
    hasNegativeMarking: exam.hasNegativeMarking,
  });
  const legacyBase = exam.difficulty === 'آسان' ? 35 : exam.difficulty === 'سخت' ? 80 : 58;
  return Math.round(legacyBase * 0.6 + estimated * 0.4);
}

/**
 * محاسبه‌ی سطح خودکار همه‌ی آزمون‌هایی که حالت خودکار دارند.
 * آزمون‌هایی که کاربر سطحشان را دستی انتخاب کرده (difficultyAuto === false) دست‌نخورده می‌مانند.
 */
export function computeAutoDifficultyLevels(
  exams: ExamSession[]
): Map<string, DifficultyLevel> {
  const autoExams = exams.filter((exam) => exam.difficultyAuto !== false);
  const scored = autoExams.map((exam) => ({
    id: exam.id,
    score: deriveExamDifficultyScore(exam),
  }));

  const maxScore = scored.reduce((max, item) => Math.max(max, item.score), 0);
  const result = new Map<string, DifficultyLevel>();
  for (const item of scored) {
    result.set(item.id, relativeLevel(item.score, maxScore, scored.length));
  }
  return result;
}
