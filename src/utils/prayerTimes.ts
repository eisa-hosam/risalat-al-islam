import { AsrJuristicMethod, PrayerKey, PrayerMethodId } from '../types';
import { CITY_PRESETS } from '../data/arabCities';
import { toArabicDigits } from '../data/quran';

export interface PrayerCalculationMethod {
  id: PrayerMethodId;
  name: string;
  fajrAngle: number;
  ishaAngle?: number;
  ishaMinutes?: number;
}

export const PRAYER_METHODS: PrayerCalculationMethod[] = [
  {
    id: 'egypt',
    name: 'الهيئة المصرية العامة للمساحة',
    fajrAngle: 19.5,
    ishaAngle: 17.5,
  },
  {
    id: 'makkah',
    name: 'أم القرى — مكة المكرمة',
    fajrAngle: 18.5,
    ishaMinutes: 90,
  },
  {
    id: 'gulf',
    name: 'الخليج والإمارات (تقدير ٩٠ دقيقة)',
    fajrAngle: 19.5,
    ishaMinutes: 90,
  },
  {
    id: 'mwl',
    name: 'رابطة العالم الإسلامي',
    fajrAngle: 18,
    ishaAngle: 17,
  },
  {
    id: 'karachi',
    name: 'جامعة العلوم الإسلامية بكراتشي',
    fajrAngle: 18,
    ishaAngle: 18,
  },
];

export const PRAYER_LABELS: Record<PrayerKey, string> = {
  fajr: 'الفجر',
  sunrise: 'الشروق',
  dhuhr: 'الظهر',
  asr: 'العصر',
  maghrib: 'المغرب',
  isha: 'العشاء',
};

const COUNTRY_TO_TIMEZONE: Record<string, string> = {
  مصر: 'Africa/Cairo',
  السعودية: 'Asia/Riyadh',
  الإمارات: 'Asia/Dubai',
  الكويت: 'Asia/Kuwait',
  قطر: 'Asia/Qatar',
  البحرين: 'Asia/Bahrain',
  عمان: 'Asia/Muscat',
  الأردن: 'Asia/Amman',
  فلسطين: 'Asia/Gaza',
  سوريا: 'Asia/Damascus',
  لبنان: 'Asia/Beirut',
  العراق: 'Asia/Baghdad',
  اليمن: 'Asia/Aden',
  السودان: 'Africa/Khartoum',
  ليبيا: 'Africa/Tripoli',
  تونس: 'Africa/Tunis',
  الجزائر: 'Africa/Algiers',
  المغرب: 'Africa/Casablanca',
  موريتانيا: 'Africa/Nouakchott',
  الصومال: 'Africa/Mogadishu',
  جيبوتي: 'Africa/Djibouti',
  'جزر القمر': 'Indian/Comoro',
};

export function inferMethodForLocation(
  cityId: string,
  label: string
): PrayerMethodId {
  const preset = CITY_PRESETS.find((c) => c.id === cityId);
  const country = preset?.country ?? '';
  const combined = `${country} ${label}`;

  if (combined.includes('مصر') || combined.includes('السودان') || combined.includes('ليبيا')) {
    return 'egypt';
  }
  if (combined.includes('السعودية') || combined.includes('مكة') || combined.includes('المدينة')) {
    return 'makkah';
  }
  if (
    combined.includes('الإمارات') ||
    combined.includes('قطر') ||
    combined.includes('البحرين') ||
    combined.includes('الكويت') ||
    combined.includes('عمان')
  ) {
    return 'gulf';
  }
  return 'mwl';
}

export function resolveTimeZoneForLocation(
  cityId: string,
  label: string
): string | undefined {
  const preset = CITY_PRESETS.find((c) => c.id === cityId);
  if (preset && COUNTRY_TO_TIMEZONE[preset.country]) {
    return COUNTRY_TO_TIMEZONE[preset.country];
  }
  for (const [country, tz] of Object.entries(COUNTRY_TO_TIMEZONE)) {
    if (label.includes(country)) {
      return tz;
    }
  }
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

function toDegrees(rad: number): number {
  return (rad * 180) / Math.PI;
}

function sinDeg(d: number): number {
  return Math.sin(toRadians(d));
}

function cosDeg(d: number): number {
  return Math.cos(toRadians(d));
}

function tanDeg(d: number): number {
  return Math.tan(toRadians(d));
}

function asinDeg(x: number): number {
  return toDegrees(Math.asin(Math.max(-1, Math.min(1, x))));
}

function acosDeg(x: number): number {
  return toDegrees(Math.acos(Math.max(-1, Math.min(1, x))));
}

function atanDeg(x: number): number {
  return toDegrees(Math.atan(x));
}

function atan2Deg(y: number, x: number): number {
  return toDegrees(Math.atan2(y, x));
}

function fixAngle(a: number): number {
  return ((a % 360) + 360) % 360;
}

function fixHour(h: number): number {
  return ((h % 24) + 24) % 24;
}

function julianDate(year: number, month: number, day: number): number {
  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const A = Math.floor(y / 100);
  const B = 2 - A + Math.floor(A / 4);
  return (
    Math.floor(365.25 * (y + 4716)) +
    Math.floor(30.6001 * (m + 1)) +
    day +
    B -
    1524.5
  );
}

function getCalendarPartsInTimeZone(
  date: Date,
  timeZone?: string
): { year: number; month: number; day: number } {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(date);
    const y = Number(parts.find((p) => p.type === 'year')?.value);
    const m = Number(parts.find((p) => p.type === 'month')?.value);
    const d = Number(parts.find((p) => p.type === 'day')?.value);
    if (Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d)) {
      return { year: y, month: m, day: d };
    }
  } catch {
    // fallback below
  }
  return {
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
  };
}

export interface ComputedPrayerTimes {
  timesMs: Record<PrayerKey, number>;
  formattedTimes: Record<PrayerKey, string>;
  timeZoneLabel: string;
}

function formatEpochInZone(epochMs: number, timeZone?: string): string {
  try {
    const str = new Intl.DateTimeFormat('ar-EG', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(epochMs));
    return str;
  } catch {
    const d = new Date(epochMs);
    const h = d.getHours();
    const m = d.getMinutes();
    const period = h >= 12 ? 'م' : 'ص';
    const h12 = h % 12 || 12;
    return `${toArabicDigits(String(h12).padStart(2, '0'))}:${toArabicDigits(
      String(m).padStart(2, '0')
    )} ${period}`;
  }
}

export function calculatePrayerTimesForDate(
  date: Date,
  lat: number,
  lng: number,
  methodId: PrayerMethodId,
  asrMethod: AsrJuristicMethod,
  timeZone?: string
): ComputedPrayerTimes {
  const method =
    PRAYER_METHODS.find((m) => m.id === methodId) ?? PRAYER_METHODS[0];
  const { year, month, day } = getCalendarPartsInTimeZone(date, timeZone);

  const jd = julianDate(year, month, day) - lng / (15 * 24);

  const sunPosition = (jdVal: number) => {
    const D = jdVal - 2451545.0;
    const g = fixAngle(357.529 + 0.98560028 * D);
    const q = fixAngle(280.459 + 0.98564736 * D);
    const L = fixAngle(q + 1.915 * sinDeg(g) + 0.02 * sinDeg(2 * g));
    const e = 23.439 - 0.00000036 * D;
    const RA = atan2Deg(cosDeg(e) * sinDeg(L), cosDeg(L)) / 15;
    const decl = asinDeg(sinDeg(e) * sinDeg(L));
    const eqTime = q / 15 - fixHour(RA);
    return { decl, eqTime };
  };

  const midDayUtc = (jdVal: number, fractionDay: number) => {
    const { eqTime } = sunPosition(jdVal + fractionDay);
    return 12 - eqTime - lng / 15;
  };

  const hourAngleOffset = (
    jdVal: number,
    fractionDay: number,
    altitudeDeg: number
  ) => {
    const { decl } = sunPosition(jdVal + fractionDay);
    const cosHA =
      (sinDeg(altitudeDeg) - sinDeg(lat) * sinDeg(decl)) /
      (cosDeg(lat) * cosDeg(decl));
    return acosDeg(cosHA) / 15;
  };

  // Iterative precision pass using approximate prayer day fractions
  const dhuhrUtc = midDayUtc(jd, 0.5);
  const sunriseUtc = dhuhrUtc - hourAngleOffset(jd, 0.25, -0.833);
  const sunsetUtc = dhuhrUtc + hourAngleOffset(jd, 0.75, -0.833);
  const fajrUtc = dhuhrUtc - hourAngleOffset(jd, 0.2, -method.fajrAngle);

  const asrFactor = asrMethod === 'hanafi' ? 2 : 1;
  const { decl: asrDecl } = sunPosition(jd + 0.625);
  const asrAltitude = atanDeg(1 / (asrFactor + tanDeg(Math.abs(lat - asrDecl))));
  const asrUtc = dhuhrUtc + hourAngleOffset(jd, 0.625, asrAltitude);

  const ishaUtc =
    typeof method.ishaMinutes === 'number'
      ? sunsetUtc + method.ishaMinutes / 60
      : dhuhrUtc + hourAngleOffset(jd, 0.8, -(method.ishaAngle ?? 17.5));

  const dayStartUtcMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  const toRoundedEpoch = (utcHours: number) =>
    Math.round((dayStartUtcMs + utcHours * 3600000) / 60000) * 60000;

  const timesMs: Record<PrayerKey, number> = {
    fajr: toRoundedEpoch(fajrUtc),
    sunrise: toRoundedEpoch(sunriseUtc),
    dhuhr: toRoundedEpoch(dhuhrUtc),
    asr: toRoundedEpoch(asrUtc),
    maghrib: toRoundedEpoch(sunsetUtc),
    isha: toRoundedEpoch(ishaUtc),
  };

  const formattedTimes: Record<PrayerKey, string> = {
    fajr: formatEpochInZone(timesMs.fajr, timeZone),
    sunrise: formatEpochInZone(timesMs.sunrise, timeZone),
    dhuhr: formatEpochInZone(timesMs.dhuhr, timeZone),
    asr: formatEpochInZone(timesMs.asr, timeZone),
    maghrib: formatEpochInZone(timesMs.maghrib, timeZone),
    isha: formatEpochInZone(timesMs.isha, timeZone),
  };

  return {
    timesMs,
    formattedTimes,
    timeZoneLabel: timeZone ?? 'التوقيت المحلي',
  };
}

export interface NextPrayerInfo {
  key: PrayerKey;
  label: string;
  targetMs: number;
  remainingMs: number;
  isTomorrow: boolean;
}

const ORDERED_PRAYER_KEYS: PrayerKey[] = [
  'fajr',
  'sunrise',
  'dhuhr',
  'asr',
  'maghrib',
  'isha',
];

export function getNextPrayerInfo(
  nowMs: number,
  todayTimes: ComputedPrayerTimes,
  tomorrowTimes: ComputedPrayerTimes
): NextPrayerInfo {
  for (const key of ORDERED_PRAYER_KEYS) {
    const t = todayTimes.timesMs[key];
    if (t > nowMs) {
      return {
        key,
        label: PRAYER_LABELS[key],
        targetMs: t,
        remainingMs: t - nowMs,
        isTomorrow: false,
      };
    }
  }
  const fajrTomorrow = tomorrowTimes.timesMs.fajr;
  return {
    key: 'fajr',
    label: PRAYER_LABELS.fajr,
    targetMs: fajrTomorrow,
    remainingMs: Math.max(0, fajrTomorrow - nowMs),
    isTomorrow: true,
  };
}

export function formatCountdownArabic(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return `${toArabicDigits(String(hours).padStart(2, '0'))}:${toArabicDigits(
    String(minutes).padStart(2, '0')
  )}:${toArabicDigits(String(seconds).padStart(2, '0'))}`;
}

export function getHijriDateLabel(date: Date, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', {
      timeZone,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
  } catch {
    return '';
  }
}

export function getGregorianDateLabel(date: Date, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      timeZone,
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
  } catch {
    return date.toLocaleDateString('ar-EG');
  }
}

/**
 * Gentle two-note Web Audio chime when user enables prayer alerts (no external audio assets required).
 */
export function playGentleAdhanChime(): void {
  if (typeof window === 'undefined') return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + idx * 0.22;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.09, start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.75);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.8);
    });
  } catch {
    // ignore Web Audio autoplay restrictions silently
  }
}
