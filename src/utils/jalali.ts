/**
 * تبدیل تاریخ میلادی به شمسی و قالب‌بندی کوتاه فارسی برای محور زمان نمودارها.
 * (بدون وابستگی خارجی، مطابق الگوریتم استاندارد تبدیل تقویم جلالی)
 */

const JALALI_MONTHS = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
];

const div = (a: number, b: number) => Math.floor(a / b);

export function toJalali(gy: number, gm: number, gd: number): { jy: number; jm: number; jd: number } {
  const gDaysInMonth = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

  let jy = gy <= 1600 ? 0 : 979;
  let year = gy <= 1600 ? gy - 621 : gy - 1600;
  const leapBase = gm > 2 ? year + 1 : year;

  let days =
    365 * year +
    div(leapBase + 3, 4) -
    div(leapBase + 99, 100) +
    div(leapBase + 399, 400) -
    80 +
    gd +
    gDaysInMonth[gm - 1];

  jy += 33 * div(days, 12053);
  days %= 12053;

  jy += 4 * div(days, 1461);
  days %= 1461;

  if (days > 365) {
    jy += div(days - 1, 365);
    days = (days - 1) % 365;
  }

  const jm = days < 186 ? 1 + div(days, 31) : 7 + div(days - 186, 30);
  const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);

  return { jy, jm, jd };
}

const faDigits = (value: number | string) =>
  String(value).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

/** تاریخ شمسی کوتاه، مثل «۴ دی» یا «۴ دی ۱۴۰۳» */
export function formatJalaliShort(date: Date, withYear = false): string {
  if (Number.isNaN(date.getTime())) return '';
  const { jy, jm, jd } = toJalali(
    date.getFullYear(),
    date.getMonth() + 1,
    date.getDate()
  );
  const monthName = JALALI_MONTHS[jm - 1] ?? '';
  return withYear
    ? `${faDigits(jd)} ${monthName} ${faDigits(jy)}`
    : `${faDigits(jd)} ${monthName}`;
}

/** تاریخ شمسی کامل، مثل «جمعه ۴ دی ۱۴۰۳» */
export function formatJalaliFull(date: Date): string {
  if (Number.isNaN(date.getTime())) return '';
  const short = formatJalaliShort(date, true);
  try {
    const weekday = new Intl.DateTimeFormat('fa-IR', { weekday: 'long' }).format(date);
    return `${weekday} ${short}`;
  } catch {
    return short;
  }
}

/** کلید یکتای روز (برای گروه‌بندی نقاط هم‌روز) */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}
