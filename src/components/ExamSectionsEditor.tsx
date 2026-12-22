import React from 'react';
import { Layers3, Check } from 'lucide-react';
import { ExamSection } from '../types/exam';
import { getSectionRanges } from '../utils/examSections';
import { comprehensiveSections, EXPERIMENTAL_SUBJECTS } from '../utils/experimentalExam';
import { parseFarsiInt, toFarsiDigits } from '../utils/farsi';

export const SUBJECTS = EXPERIMENTAL_SUBJECTS;
export function newSection(subject = SUBJECTS[0], questionCount = 20, durationMinutes = 20): ExamSection {
  return { id: crypto.randomUUID(), subject, topic: '', questionCount, durationMinutes };
}

export function ExamSectionsEditor({ sections, onChange }: {
  sections: ExamSection[]; onChange: (sections: ExamSection[]) => void;
}) {
  const comprehensive = sections.length === 5 && sections.every(s => s.booklet);
  const update = (id: string, patch: Partial<ExamSection>) => onChange(sections.map(s => s.id === id ? { ...s, ...patch } : s));
  const chooseCount = (count: number) => {
    const previous = comprehensive ? [] : sections;
    const next: ExamSection[] = previous.slice(0, count).map(s => ({ ...s, booklet: undefined }));
    while (next.length < count) next.push(newSection(SUBJECTS.find(name => !next.some(s => s.subject === name))!));
    onChange(next);
  };
  return <section className="section-builder" aria-labelledby="sections-heading">
    <div className="flex items-center gap-2 mb-2"><Layers3 size={20} /><h2 id="sections-heading" className="font-bold">آزمونت چند درسه؟</h2></div>
    <p className="text-sm text-slate-600 mb-4">ویژهٔ تجربی؛ ترکیب دلخواهت را انتخاب کن.</p>
    <div className="exam-presets" role="group" aria-label="تعداد درس‌های آزمون">
      {[1, 2, 3, 4].map(count => <button key={count} type="button" aria-pressed={!comprehensive && sections.length === count} onClick={() => chooseCount(count)}>{toFarsiDigits(count)} درس</button>)}
      <button type="button" aria-pressed={Boolean(comprehensive)} onClick={() => onChange(comprehensiveSections())}><Layers3 size={18} />+ جامع</button>
    </div>
    {comprehensive && <div className="mt-4 p-4 rounded-2xl bg-sky-50 text-sm leading-7">
      <strong>الگوی پیش‌فرض: ۳ دفترچه · ۱۵۵ سؤال · ۱۸۰ دقیقه</strong>
      <p>۱: زیست ۴۵ سؤال / ۴۵ دقیقه<br />۲: فیزیک ۳۰ + شیمی ۳۵ سؤال / ۷۵ دقیقه مشترک<br />۳: ریاضی ۳۰ + زمین ۱۵ سؤال / ۶۰ دقیقه مشترک</p>
      <p className="text-xs mt-2">الگوی قابل ویرایش؛ مشخصات را با دفترچهٔ سال آزمونت تطبیق بده. با پایان زمان، دفترچه بسته می‌شود و برگشت ممکن نیست.</p>
    </div>}
    <div className="space-y-3 mt-4">
      {getSectionRanges(sections).map((s, index) => <div className="subject-editor" key={s.id}>
        <div className="flex items-center gap-2 mb-3"><span className="section-number">{toFarsiDigits(index + 1)}</span><span className="text-xs text-slate-600">{s.booklet ? `دفترچهٔ ${toFarsiDigits(s.booklet)} · ` : ''}سؤال {toFarsiDigits(s.start)} تا {toFarsiDigits(s.end)}</span></div>
        <div className="grid grid-cols-2 gap-3">
          <label className="field-label">درس<select aria-label={`نام درس ${index + 1}`} value={s.subject} disabled={Boolean(comprehensive)} onChange={e => update(s.id, { subject: e.target.value })}>{SUBJECTS.map(name => <option key={name} disabled={sections.some(other => other.id !== s.id && other.subject === name)}>{name}</option>)}</select></label>
          <label className="field-label">مبحث / فصل<input aria-label={`مبحث درس ${index + 1}`} value={s.topic} placeholder="همهٔ مباحث" onChange={e => update(s.id, { topic: e.target.value })} /></label>
          <label className="field-label">تعداد سؤال<input aria-label={`تعداد سؤال ${s.subject}`} inputMode="numeric" value={toFarsiDigits(s.questionCount || '')} onChange={e => update(s.id, { questionCount: parseFarsiInt(e.target.value, 0) })} /></label>
          <label className="field-label">زمان (دقیقه)<input aria-label={`زمان ${s.subject}`} inputMode="numeric" value={toFarsiDigits(s.durationMinutes || '')} onChange={e => update(s.id, { durationMinutes: parseFarsiInt(e.target.value, 0) })} /></label>
        </div>
      </div>)}
    </div>
    <div className="builder-total"><Check size={18} /><span>{toFarsiDigits(sections.length)} درس</span><span>{toFarsiDigits(sections.reduce((n, s) => n + s.questionCount, 0))} سؤال</span><span>{toFarsiDigits(sections.reduce((n, s) => n + s.durationMinutes, 0))} دقیقه</span></div>
    <p className="text-xs text-slate-600 mt-3 leading-6">شماره‌گذاری پیوسته است؛ کلید و تصاویر را با همین شماره‌ها وارد کن. {comprehensive ? 'زمان درس‌های هر دفترچه با هم جمع می‌شود و داخل همان دفترچه مشترک است.' : 'زمان کل بین درس‌های انتخابی مشترک است.'}</p>
  </section>;
}
