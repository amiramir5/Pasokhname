import React, { useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { QuestionItemData } from '../types/exam';
import { formatFarsiTimer, getOptionLabel, toFarsiDigits } from '../utils/farsi';

interface QuestionReviewDialogProps {
  question: QuestionItemData;
  optionLabelStyle: 'numeric' | 'alphabetic';
  hasPrevious: boolean;
  hasNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
  onClose: () => void;
}

function QuestionImage({ url, questionNumber }: { url?: string; questionNumber: number }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) {
    return (
      <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-7 text-amber-900">
        {url ? 'تصویر این سؤال بارگذاری نشد.' : 'تصویری برای این سؤال ذخیره نشده است.'}
      </p>
    );
  }
  return (
    <img
      src={url}
      alt={`تصویر سؤال ${toFarsiDigits(questionNumber)}`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="mx-auto h-auto max-w-full rounded-xl border border-slate-200 bg-white"
    />
  );
}

export function QuestionReviewDialog({
  question, optionLabelStyle, hasPrevious, hasNext, onPrevious, onNext, onClose,
}: QuestionReviewDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const previousOverflow = document.body.style.overflow;
    dialog?.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      dialog?.close();
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useLayoutEffect(() => {
    contentRef.current?.scrollTo(0, 0);
  }, [question.questionNumber]);

  const label = (option: QuestionItemData['selectedOption']) =>
    option === null ? 'ثبت نشده' : getOptionLabel(option, optionLabelStyle);
  const outcome = question.selectedOption === null
    ? 'بدون پاسخ'
    : question.correctOption === null
      ? 'کلید ثبت نشده'
      : question.selectedOption === question.correctOption ? 'پاسخ صحیح' : 'پاسخ غلط';

  return (
    <dialog
      ref={dialogRef}
      dir="rtl"
      aria-labelledby="question-review-title"
      className="m-auto w-[calc(100%-2rem)] max-w-4xl max-h-[90dvh] overflow-hidden rounded-2xl border border-indigo-100 bg-white p-0 text-slate-800 shadow-xl backdrop:bg-slate-950/50"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
      }}
    >
      <div className="flex max-h-[90dvh] flex-col">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
          <h2 id="question-review-title" className="font-bold text-slate-900" aria-live="polite">
            بررسی سؤال {toFarsiDigits(question.questionNumber)}
          </h2>
          <button type="button" autoFocus onClick={onClose} aria-label="بستن بررسی سؤال" className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-600">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>
        <div ref={contentRef} className="min-h-0 space-y-4 overflow-y-auto p-4 sm:p-6">
          <div className="flex flex-wrap gap-x-6 gap-y-2 rounded-xl bg-slate-50 p-4 text-sm leading-7">
            <span className="font-bold">{outcome}</span>
            <span>پاسخ شما {label(question.selectedOption)}</span>
            <span>گزینهٔ صحیح {label(question.correctOption)}</span>
            <span>زمان پاسخ {formatFarsiTimer(question.timeSpentSeconds)}</span>
          </div>
          <QuestionImage key={`${question.questionNumber}:${question.croppedImageUrl}`} url={question.croppedImageUrl} questionNumber={question.questionNumber} />
          <section className="space-y-2 text-sm leading-8">
            <h3 className="font-bold text-indigo-700">پاسخ تشریحی</h3>
            <p className="whitespace-pre-wrap break-words">{question.explanation || 'پاسخ تشریحی برای این سؤال ثبت نشده است.'}</p>
          </section>
          {question.note && (
            <section className="space-y-2 rounded-xl bg-slate-50 p-4 text-sm leading-8">
              <h3 className="font-bold">یادداشت شما</h3>
              <p className="whitespace-pre-wrap break-words">{question.note}</p>
            </section>
          )}
        </div>
        <footer className="flex shrink-0 justify-between gap-3 border-t border-slate-100 p-4">
          <button type="button" disabled={!hasPrevious} onClick={onPrevious} className="min-h-11 cursor-pointer rounded-xl border border-indigo-200 px-4 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:cursor-default disabled:opacity-40">سؤال قبلی</button>
          <button type="button" disabled={!hasNext} onClick={onNext} className="min-h-11 cursor-pointer rounded-xl border border-indigo-200 px-4 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:cursor-default disabled:opacity-40">سؤال بعدی</button>
        </footer>
      </div>
    </dialog>
  );
}
