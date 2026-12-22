import React, { useMemo, useState } from 'react';
import { ExamSession } from '../types/exam';
import { formatJalaliFull, formatJalaliShort } from '../utils/jalali';
import { formatFarsiPercent, toFarsiDigits } from '../utils/farsi';
import { getSubjectResults } from '../utils/scoring';

interface SubjectTrendChartProps {
  exams: ExamSession[];
  /** 'ALL' برای نمایش هم‌زمان همه دروس، یا نام دقیق درس برای نمایش تک‌درس */
  subjectFilter: string;
  onSelectExam?: (exam: ExamSession) => void;
}

/** رنگ ثابت هر درس تا خطوط در نمودار قاطی نشوند */
const SUBJECT_PALETTE: Array<{ pattern: RegExp; color: string; label: string }> = [
  { pattern: /زیست/, color: '#10B981', label: 'زیست‌شناسی' },
  { pattern: /شیمی/, color: '#F59E0B', label: 'شیمی' },
  { pattern: /فیزیک/, color: '#3B82F6', label: 'فیزیک' },
  { pattern: /ریاضی/, color: '#8B5CF6', label: 'ریاضی' },
  { pattern: /زمین/, color: '#14B8A6', label: 'زمین‌شناسی' },
  { pattern: /ادبیات|فارسی/, color: '#EC4899', label: 'ادبیات' },
  { pattern: /عربی/, color: '#EF4444', label: 'عربی' },
  { pattern: /دینی|دین و زندگی|قرابت/, color: '#6366F1', label: 'دینی' },
  { pattern: /زبان/, color: '#0EA5E9', label: 'زبان' },
  { pattern: /آمار|هندسه|گسسته/, color: '#A855F7', label: 'ریاضی' },
];

const FALLBACK_COLORS = ['#64748B', '#D946EF', '#0F766E', '#B45309', '#1D4ED8'];

function colorForSubject(subject: string): string {
  const found = SUBJECT_PALETTE.find((item) => item.pattern.test(subject));
  if (found) return found.color;
  // رنگ پایدار برای دروس ناشناخته بر اساس نام
  let hash = 0;
  for (let i = 0; i < subject.length; i++) hash = (hash * 31 + subject.charCodeAt(i)) % 997;
  return FALLBACK_COLORS[hash % FALLBACK_COLORS.length];
}

function subjectName(exam: ExamSession): string {
  return (exam.subject || exam.title || 'عمومی').trim();
}

const toDayStart = (iso: string): number => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return Date.now();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

export const SubjectTrendChart: React.FC<SubjectTrendChartProps> = ({
  exams,
  subjectFilter,
  onSelectExam,
}) => {
  const [activeExam, setActiveExam] = useState<string | null>(null);

  const series = useMemo(() => {
    const usable = exams
      .filter((exam) => exam.scoreSummary)
      .flatMap((exam) => {
        const takenAt = exam.completedAt || exam.createdAt;
        return getSubjectResults(exam).map(result => ({
          exam,
          x: toDayStart(takenAt),
          date: new Date(takenAt),
          subject: result.subject,
          net: exam.hasNegativeMarking ? result.score.netPercentage : result.score.rawPercentage,
          raw: result.score.rawPercentage,
        }));
      })
      .sort((a, b) => a.x - b.x);

    const groups = new Map<
      string,
      { subject: string; color: string; points: typeof usable }
    >();
    for (const point of usable) {
      const existing = groups.get(point.subject);
      if (existing) {
        existing.points.push(point);
      } else {
        groups.set(point.subject, {
          subject: point.subject,
          color: colorForSubject(point.subject),
          points: [point],
        });
      }
    }
    return { points: usable, groups: Array.from(groups.values()) };
  }, [exams]);

  const isAll = subjectFilter === 'ALL';
  const visibleGroups = useMemo(
    () => (isAll ? series.groups : series.groups.filter((g) => g.subject === subjectFilter)),
    [isAll, series.groups, subjectFilter]
  );
  const visiblePoints = useMemo(
    () => visibleGroups.flatMap((g) => g.points).sort((a, b) => a.x - b.x),
    [visibleGroups]
  );

  if (visiblePoints.length === 0) {
    return (
      <p className="text-xs text-slate-500 bg-white rounded-xl border border-slate-200 p-4 text-center">
        برای این درس هنوز آزمون تصحیح‌شده‌ای ثبت نشده است.
      </p>
    );
  }

  const W = 560;
  const H = 236;
  const left = 46;
  const right = 14;
  const top = 16;
  const plotBottom = 190;
  const plotW = W - left - right;
  const plotH = plotBottom - top;

  const minX = Math.min(...visiblePoints.map((p) => p.x));
  const maxX = Math.max(...visiblePoints.map((p) => p.x));
  const span = maxX - minX;
  const getX = (x: number) =>
    span === 0 ? left + plotW / 2 : left + ((x - minX) / span) * plotW;
  const getY = (pct: number) =>
    plotBottom - (Math.max(0, Math.min(100, pct)) / 100) * plotH;

  // یک برچسب برای هر روز یکتا (حداکثر ۶ برچسب برای خوانایی)
  const uniqueDays = Array.from(new Set(visiblePoints.map((p) => p.x))).sort((a, b) => a - b);
  const tickIndexes =
    uniqueDays.length <= 6
      ? uniqueDays.map((_, i) => i)
      : Array.from({ length: 6 }, (_, i) =>
          Math.round((i * (uniqueDays.length - 1)) / 5)
        ).filter((v, i, arr) => arr.indexOf(v) === i);
  const xTicks = tickIndexes.map((i) => uniqueDays[i]);

  const activePoint = series.points.find((p) => p.exam.id === activeExam) || null;

  return (
    <div className="space-y-3">
      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-56 min-w-[340px]">
          {/* خطوط راهنما */}
          {[0, 25, 50, 75, 100].map((val) => {
            const y = getY(val);
            return (
              <g key={val}>
                <line
                  x1={left}
                  y1={y}
                  x2={W - right}
                  y2={y}
                  stroke="#E2E8F0"
                  strokeDasharray="4 4"
                  strokeWidth="1"
                />
                <text
                  x={left - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="text-[10px] fill-slate-400 tabular-farsi"
                >
                  {toFarsiDigits(val)}٪
                </text>
              </g>
            );
          })}

          {/* برچسب‌های تاریخ روی محور افقی */}
          {xTicks.map((tick, idx) => {
            const x = getX(tick);
            const date = new Date(tick);
            return (
              <g key={`tick-${idx}`}>
                <line
                  x1={x}
                  y1={plotBottom}
                  x2={x}
                  y2={plotBottom + 4}
                  stroke="#CBD5E1"
                  strokeWidth="1"
                />
                <text
                  x={x}
                  y={plotBottom + 18}
                  textAnchor="middle"
                  className="text-[10px] fill-slate-500"
                >
                  {formatJalaliShort(date)}
                </text>
              </g>
            );
          })}

          {/* خطوط هر درس (هر درس یک رنگ ثابت) */}
          {visibleGroups.map((group) => {
            const points = group.points;
            const lineColor = isAll ? group.color : '#6338F9';
            return (
              <g key={`series-${group.subject}`}>
                {points.length > 1 && (
                  <polyline
                    fill="none"
                    stroke={lineColor}
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={points.map((p) => `${getX(p.x)},${getY(p.net)}`).join(' ')}
                  />
                )}
                {!isAll && (
                  <polyline
                    fill="none"
                    stroke="#10B981"
                    strokeWidth="2"
                    strokeDasharray="5 3"
                    strokeLinejoin="round"
                    points={points.map((p) => `${getX(p.x)},${getY(p.raw)}`).join(' ')}
                  />
                )}
                {points.map((p) => (
                  <g key={p.exam.id}>
                    <circle
                      cx={getX(p.x)}
                      cy={getY(p.net)}
                      r={activeExam === p.exam.id ? 7 : 4.5}
                      fill={lineColor}
                      stroke="#FFFFFF"
                      strokeWidth="2"
                      className={onSelectExam ? 'cursor-pointer' : ''}
                      onMouseEnter={() => setActiveExam(p.exam.id)}
                      onMouseLeave={() => setActiveExam((prev) => (prev === p.exam.id ? null : prev))}
                      onClick={() => onSelectExam?.(p.exam)}
                    >
                      <title>
                        {`${p.exam.title} — ${formatJalaliFull(p.date)}\nدرصد با نمره منفی: ${formatFarsiPercent(p.net, 1)} | خام: ${formatFarsiPercent(p.raw, 1)}`}
                      </title>
                    </circle>
                    {!isAll && (
                      <circle
                        cx={getX(p.x)}
                        cy={getY(p.raw)}
                        r="3.5"
                        fill="#10B981"
                        stroke="#FFFFFF"
                        strokeWidth="1.5"
                      />
                    )}
                  </g>
                ))}
              </g>
            );
          })}

          {/* راهنمای نقطه فعال */}
          {activePoint && (
            <g pointerEvents="none">
              <text
                x={Math.min(W - right, Math.max(left, getX(activePoint.x)))}
                y={Math.max(top + 10, getY(activePoint.net) - 12)}
                textAnchor="middle"
                className="text-[10px] font-bold fill-slate-700"
              >
                {formatFarsiPercent(activePoint.net, 0)}
              </text>
            </g>
          )}
        </svg>
      </div>

      {/* راهنمای رنگ دروس */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {isAll ? (
          visibleGroups.map((group) => (
            <span
              key={group.subject}
              className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600"
            >
              <span
                className="w-2.5 h-2.5 rounded-full inline-block"
                style={{ backgroundColor: group.color }}
              />
              {group.subject}
              <span className="text-slate-400 tabular-farsi">
                ({toFarsiDigits(group.points.length)})
              </span>
            </span>
          ))
        ) : (
          <>
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
              <span className="w-2.5 h-2.5 rounded-full bg-[#6338F9] inline-block" />
              درصد با نمره منفی
            </span>
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
              درصد خام
            </span>
          </>
        )}
      </div>
    </div>
  );
};
