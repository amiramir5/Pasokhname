import React, { useRef, useState } from 'react';
import type { BoundingBoxQuestion } from '../types/exam';
import type { RenderedPageImage } from '../utils/pdfAndVision';
import { moveBox, setBound, type Bounds } from '../utils/questionLayout';
import { toFarsiDigits } from '../utils/farsi';

interface Props {
  box: BoundingBoxQuestion;
  page: RenderedPageImage;
  onChange: (bounds: Bounds, wholePage?: boolean) => void;
  onUndo: () => void;
  canUndo: boolean;
  onReset: () => void;
  onConfirm: () => void;
  warnings: string[];
}
const fields = [['ymin', 'بالا'], ['ymax', 'پایین'], ['xmin', 'چپ'], ['xmax', 'راست']] as const;
const button = 'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-violet-600 disabled:opacity-40';

export function CropEditor({ box, page, onChange, onUndo, canUndo, onReset, onConfirm, warnings }: Props) {
  const [zoom, setZoom] = useState(1);
  const [step, setStep] = useState(3);
  const [wholePage, setWholePage] = useState(false);
  const [draft, setDraft] = useState<Bounds | null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; initial: Bounds; mode: keyof Bounds | 'move'; current: Bounds } | null>(null);
  const active = draft || box;
  const start = (event: React.PointerEvent, mode: keyof Bounds | 'move') => {
    event.preventDefault(); event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, initial: box, mode, current: box };
  };
  const move = (event: React.PointerEvent) => {
    if (!drag.current || !surface.current) return;
    const d = drag.current, rect = surface.current.getBoundingClientRect();
    const dx = (event.clientX - d.x) / rect.width * 1000, dy = (event.clientY - d.y) / rect.height * 1000;
    d.current = d.mode === 'move' ? moveBox(d.initial, dx, dy) : setBound(d.initial, d.mode,
      d.initial[d.mode] + (d.mode.startsWith('x') ? dx : dy));
    setDraft(d.current);
  };
  const finish = () => {
    if (drag.current) onChange(drag.current.current);
    drag.current = null; setDraft(null);
  };
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      <label className="text-xs">بزرگ‌نمایی <select aria-label="بزرگ‌نمایی صفحه" value={zoom} onChange={e => setZoom(Number(e.target.value))} className={button}>
        <option value={1}>۱×</option><option value={1.5}>۱٫۵×</option><option value={2}>۲×</option><option value={3}>۳×</option>
      </select></label>
      <button type="button" className={button} onClick={onUndo} disabled={!canUndo}>واگرد</button>
      <button type="button" className={button} onClick={onReset}>کادر اولیه</button>
    </div>
    <div className="overflow-auto max-h-[34rem] rounded-lg border border-slate-300 bg-white" dir="ltr">
      <div ref={surface} style={{ width: `${zoom * 100}%`, position: 'relative', lineHeight: 0 }}>
        <img src={page.dataUrl} alt="صفحهٔ اصلی؛ کادر بنفش محدودهٔ دقیق برش است" draggable={false} className="w-full max-w-none" />
        <div role="group" aria-label="کادر برش؛ با ماوس جابه‌جا کن یا از دکمه‌های زیر استفاده کن" onPointerDown={e => start(e, 'move')} onPointerMove={move} onPointerUp={finish}
          onPointerCancel={() => { drag.current = null; setDraft(null); }}
          style={{ position: 'absolute', left: `${active.xmin / 10}%`, top: `${active.ymin / 10}%`, width: `${(active.xmax - active.xmin) / 10}%`, height: `${(active.ymax - active.ymin) / 10}%`,
            border: '2px solid #6338F9', background: 'rgb(99 56 249 / .06)', cursor: 'move', touchAction: 'none' }}>
          {fields.map(([field, label]) => <span key={field} aria-hidden="true" title={`کشیدن مرز ${label}`} onPointerDown={e => start(e, field)}
            style={{ position: 'absolute', background: '#6338F9', border: '2px solid white', borderRadius: 4, width: field.startsWith('y') ? 32 : 14, height: field.startsWith('y') ? 14 : 32,
              top: field === 'ymin' ? -8 : field === 'ymax' ? 'calc(100% - 6px)' : 'calc(50% - 16px)',
              left: field === 'xmin' ? -8 : field === 'xmax' ? 'calc(100% - 6px)' : 'calc(50% - 16px)', cursor: field.startsWith('y') ? 'ns-resize' : 'ew-resize', touchAction: 'none' }} />)}
        </div>
      </div>
    </div>
    {box.croppedDataUrl && <img src={box.croppedDataUrl} alt="پیش‌نمایش دقیق خروجی کادر فعلی" className="w-full rounded-lg border border-slate-300 bg-white" />}
    <div className="flex flex-wrap gap-2 items-center text-xs">
      <label>گام <select aria-label="گام اصلاح کادر" className={button} value={step} onChange={e => setStep(Number(e.target.value))}>
        <option value={1}>۰٫۱٪</option><option value={3}>۰٫۳٪</option><option value={10}>۱٪</option>
      </select></label>
      <label className="flex items-center gap-1"><input type="checkbox" checked={wholePage} onChange={e => setWholePage(e.target.checked)} />جابه‌جایی همهٔ کادرهای همین صفحه</label>
      {([['↑', 0, -step], ['↓', 0, step], ['←', -step, 0], ['→', step, 0]] as const).map(([label, dx, dy]) =>
        <button key={label} type="button" className={button} aria-label={`جابه‌جایی کادر ${label}`} onClick={() => onChange(moveBox(box, dx, dy), wholePage)}>{label}</button>)}
    </div>
    <div className="grid grid-cols-1 gap-2">
      {fields.map(([field, label]) => <label key={field} className="text-xs flex items-center gap-1">{label}
        <input aria-label={`مختصات دقیق مرز ${label}`} type="number" min={0} max={1000} step={1} value={Math.round(box[field])}
          onChange={e => { if (e.target.value !== '') onChange(setBound(box, field, Number(e.target.value))); }} className="w-16 rounded border border-slate-300 bg-white p-1 text-center" />
        <button type="button" aria-label={`کاهش مرز ${label}`} className={button} onClick={() => onChange(setBound(box, field, box[field] - step))}>−</button>
        <button type="button" aria-label={`افزایش مرز ${label}`} className={button} onClick={() => onChange(setBound(box, field, box[field] + step))}>+</button>
      </label>)}
    </div>
    <p className="text-xs text-slate-600 leading-relaxed">کادر را بکش؛ برای تغییر اندازه دستگیرهٔ لبه‌ها را بکش. اعداد از ۰ تا ۱۰۰۰ نسبت به کل صفحه‌اند. خروجی دقیقاً همین محدوده است.</p>
    {warnings.length > 0 && <ul className="text-xs text-amber-800 list-disc list-inside space-y-1">{warnings.map(reason => <li key={reason}>{reason}</li>)}</ul>}
    <button type="button" className={button} onClick={onConfirm}>{box.reviewed ? '✓ بازبینی شد' : `تأیید بازبینی سؤال ${toFarsiDigits(box.questionNumber)}`}</button>
  </div>;
}
