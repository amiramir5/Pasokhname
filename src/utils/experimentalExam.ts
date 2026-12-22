import { ExamSection, ExamSession } from '../types/exam';
import { getExamSections, getSectionRanges } from './examSections';

export const EXPERIMENTAL_SUBJECTS = ['زیست‌شناسی', 'شیمی', 'فیزیک', 'ریاضیات', 'زمین‌شناسی'];
export function comprehensiveSections(): ExamSection[] {
  return [
    ['زیست‌شناسی', 45, 45, 1], ['فیزیک', 30, 40, 2], ['شیمی', 35, 35, 2],
    ['ریاضیات', 30, 45, 3], ['زمین‌شناسی', 15, 15, 3],
  ].map(([subject, questionCount, durationMinutes, booklet]) => ({
    id: crypto.randomUUID(), subject: String(subject), topic: '',
    questionCount: Number(questionCount), durationMinutes: Number(durationMinutes), booklet: Number(booklet),
  }));
}

export function getBooklets(exam: ExamSession) {
  const sections = getSectionRanges(getExamSections(exam));
  if (!sections.every(s => s.booklet)) return [];
  const groups = new Map<number, { number: number; start: number; end: number; seconds: number; subjects: string[] }>();
  for (const section of sections) {
    const number = section.booklet!;
    const group = groups.get(number) || { number, start: section.start, end: section.end, seconds: 0, subjects: [] };
    group.end = section.end;
    group.seconds += section.durationMinutes * 60;
    group.subjects.push(section.subject);
    groups.set(number, group);
  }
  let elapsed = 0;
  return [...groups.values()].map(group => {
    const result = { ...group, startsAt: elapsed, endsAt: elapsed + group.seconds };
    elapsed += group.seconds;
    return result;
  });
}
