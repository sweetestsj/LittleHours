const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function daysInUtcMonth(year: number, monthOneBased: number): number {
  return new Date(Date.UTC(year, monthOneBased, 0)).getUTCDate();
}

function parseIsoDateUtc(isoDate: string): {
  year: number;
  month: number;
  day: number;
} {
  const match = ISO_DATE_RE.exec(isoDate.trim());
  if (!match) {
    throw new Error(`Invalid ISO birthdate "${isoDate}". Expected YYYY-MM-DD.`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12) {
    throw new Error(`Invalid month in birthdate "${isoDate}".`);
  }

  const maxDay = daysInUtcMonth(year, month);
  if (day < 1 || day > maxDay) {
    throw new Error(`Invalid day in birthdate "${isoDate}".`);
  }

  return { year, month, day };
}

/**
 * Calculates age in whole months from an ISO `YYYY-MM-DD` birthdate
 * using UTC calendar components to avoid local timezone drift.
 */
export function calculateAgeInMonths(
  birthdate: string,
  referenceDate: Date = new Date()
): number {
  const { year: birthYear, month: birthMonth, day: birthDay } =
    parseIsoDateUtc(birthdate);

  const refYear = referenceDate.getUTCFullYear();
  const refMonth = referenceDate.getUTCMonth() + 1;
  const refDay = referenceDate.getUTCDate();

  let months = (refYear - birthYear) * 12 + (refMonth - birthMonth);
  if (refDay < birthDay) {
    months -= 1;
  }

  return Math.max(0, months);
}

/**
 * Formats an age in months into a warm, parent-friendly label.
 * Examples:
 * - 1  -> "1 month"
 * - 22 -> "22 months"
 * - 36 -> "3 yrs"
 * - 38 -> "3 yrs 2 mo"
 */
export function formatAgeLabel(months: number): string {
  const safeMonths = Math.max(0, Math.floor(months));

  if (safeMonths < 36) {
    return safeMonths === 1 ? "1 month" : `${safeMonths} months`;
  }

  const years = Math.floor(safeMonths / 12);
  const remainingMonths = safeMonths % 12;

  if (remainingMonths === 0) {
    return `${years} yrs`;
  }

  return `${years} yrs ${remainingMonths} mo`;
}

/**
 * Returns an ISO `YYYY-MM-DD` date string representing `monthsAgo` months
 * before `referenceDate` (in UTC), clamping day-of-month when needed.
 */
export function getDefaultBirthdateForMonths(
  monthsAgo: number,
  referenceDate: Date = new Date()
): string {
  const safeMonthsAgo = Math.max(0, Math.floor(monthsAgo));

  const refYear = referenceDate.getUTCFullYear();
  const refMonthIndex = referenceDate.getUTCMonth(); // 0-based
  const refDay = referenceDate.getUTCDate();

  const totalMonths = refYear * 12 + refMonthIndex - safeMonthsAgo;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIndex = ((totalMonths % 12) + 12) % 12;
  const targetMonth = targetMonthIndex + 1;

  const clampedDay = Math.min(refDay, daysInUtcMonth(targetYear, targetMonth));

  const yyyy = String(targetYear).padStart(4, "0");
  const mm = String(targetMonth).padStart(2, "0");
  const dd = String(clampedDay).padStart(2, "0");

  return `${yyyy}-${mm}-${dd}`;
}
