import { ExamSection, ExamSession } from '../types/exam';

export function getExamSections(exam: ExamSession): ExamSection[] {
  return exam.sections?.length ? exam.sections : [{
    id: 'legacy', subject: exam.subject || 'عمومی', topic: exam.topic,
    questionCount: exam.questionCount, durationMinutes: exam.durationMinutes,
  }];
}

export function getSectionRanges(sections: ExamSection[]) {
  let offset = 0;
  return sections.map(section => {
    const start = offset + 1;
    offset += section.questionCount;
    return { ...section, start, end: offset };
  });
}

export function validateSections(sections: ExamSection[]): string | null {
  if (!sections.length) return 'حداقل یک درس به آزمون اضافه کنید.';
  if (sections.some(s => !s.subject.trim())) return 'نام همهٔ درس‌ها را وارد کنید.';
  if (sections.some(s => !Number.isInteger(s.questionCount) || s.questionCount < 1 || s.questionCount > 200))
    return 'تعداد سؤال هر درس باید بین ۱ تا ۲۰۰ باشد.';
  if (sections.some(s => !Number.isInteger(s.durationMinutes) || s.durationMinutes < 1 || s.durationMinutes > 360))
    return 'زمان هر درس باید بین ۱ تا ۳۶۰ دقیقه باشد.';
  if (sections.reduce((n, s) => n + s.questionCount, 0) > 600) return 'آزمون حداکثر می‌تواند ۶۰۰ سؤال داشته باشد.';
  if (sections.reduce((n, s) => n + s.durationMinutes, 0) > 720) return 'زمان کل آزمون نباید بیشتر از ۷۲۰ دقیقه باشد.';
  return null;
}

export function examIncludesSubject(exam: ExamSession, subject: string) {
  return getExamSections(exam).some(s => s.subject.trim() === subject);
}
