import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  CheckCircle2,
  Clock,
  Compass,
  Loader2,
  LocateFixed,
  MapPin,
  Moon,
  Search,
  Sun,
  Sunrise,
  Sunset,
  Volume2,
} from 'lucide-react';
import {
  AsrJuristicMethod,
  PrayerKey,
  PrayerMethodId,
  SharedLocationCoords,
} from '../types';
import {
  ARAB_COUNTRIES_ORDER,
  CITY_PRESETS,
  normalizeArabicCityQuery,
} from '../data/arabCities';
import { toArabicDigits } from '../data/quran';
import {
  calculatePrayerTimesForDate,
  formatCountdownArabic,
  getGregorianDateLabel,
  getHijriDateLabel,
  getNextPrayerInfo,
  inferMethodForLocation,
  playGentleAdhanChime,
  PRAYER_LABELS,
  PRAYER_METHODS,
  resolveTimeZoneForLocation,
} from '../utils/prayerTimes';

interface PrayerTimesWorkspaceProps {
  coords: SharedLocationCoords;
  onChangeCoords: (next: SharedLocationCoords) => void;
  onOpenQibla: () => void;
}

interface RemotePlaceResult {
  id: string;
  name: string;
  displayName: string;
  placeTypeAr: string;
  lat: number;
  lng: number;
}

const STORAGE_PRAYER_SETTINGS = 'risalat_prayer_settings_v1';

interface StoredPrayerSettings {
  methodId?: PrayerMethodId;
  asrMethod: AsrJuristicMethod;
  chimeEnabled: boolean;
  autoMethod: boolean;
}

const PRAYER_ICON_MAP: Record<PrayerKey, React.FC<{ className?: string }>> = {
  fajr: Sunrise,
  sunrise: Sun,
  dhuhr: Sun,
  asr: Sun,
  maghrib: Sunset,
  isha: Moon,
};

const PRAYER_ORDER: PrayerKey[] = [
  'fajr',
  'sunrise',
  'dhuhr',
  'asr',
  'maghrib',
  'isha',
];

export const PrayerTimesWorkspace: React.FC<PrayerTimesWorkspaceProps> = ({
  coords,
  onChangeCoords,
  onOpenQibla,
}) => {
  const [settings, setSettings] = useState<StoredPrayerSettings>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_PRAYER_SETTINGS);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredPrayerSettings>;
        return {
          methodId: parsed.methodId,
          asrMethod: parsed.asrMethod === 'hanafi' ? 'hanafi' : 'shafii',
          chimeEnabled: Boolean(parsed.chimeEnabled),
          autoMethod: parsed.autoMethod !== false,
        };
      }
    } catch {
      // ignore storage errors
    }
    return {
      asrMethod: 'shafii',
      chimeEnabled: false,
      autoMethod: true,
    };
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PRAYER_SETTINGS, JSON.stringify(settings));
    } catch {
      // ignore
    }
  }, [settings]);

  const effectiveMethodId: PrayerMethodId = useMemo(() => {
    if (!settings.autoMethod && settings.methodId) {
      return settings.methodId;
    }
    return inferMethodForLocation(coords.cityId, coords.label);
  }, [settings.autoMethod, settings.methodId, coords.cityId, coords.label]);

  const activeTimeZone = useMemo(
    () => resolveTimeZoneForLocation(coords.cityId, coords.label),
    [coords.cityId, coords.label]
  );

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const todayTimes = useMemo(
    () =>
      calculatePrayerTimesForDate(
        new Date(nowMs),
        coords.lat,
        coords.lng,
        effectiveMethodId,
        settings.asrMethod,
        activeTimeZone
      ),
    // Recalculate when date string, coords, or method changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      Math.floor(nowMs / 60000),
      coords.lat,
      coords.lng,
      effectiveMethodId,
      settings.asrMethod,
      activeTimeZone,
    ]
  );

  const tomorrowTimes = useMemo(
    () =>
      calculatePrayerTimesForDate(
        new Date(nowMs + 86400000),
        coords.lat,
        coords.lng,
        effectiveMethodId,
        settings.asrMethod,
        activeTimeZone
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      Math.floor(nowMs / 60000),
      coords.lat,
      coords.lng,
      effectiveMethodId,
      settings.asrMethod,
      activeTimeZone,
    ]
  );

  const nextPrayer = useMemo(
    () => getNextPrayerInfo(nowMs, todayTimes, tomorrowTimes),
    [nowMs, todayTimes, tomorrowTimes]
  );

  // Trigger optional gentle chime right when a prayer enters
  const lastChimedPrayerRef = useRef<number | null>(null);
  useEffect(() => {
    if (!settings.chimeEnabled) return;
    for (const key of PRAYER_ORDER) {
      if (key === 'sunrise') continue;
      const t = todayTimes.timesMs[key];
      const diff = nowMs - t;
      if (diff >= 0 && diff < 2500 && lastChimedPrayerRef.current !== t) {
        lastChimedPrayerRef.current = t;
        playGentleAdhanChime();
        break;
      }
    }
  }, [nowMs, todayTimes, settings.chimeEnabled]);

  // Location picker state (synced with Qibla)
  const [citySearch, setCitySearch] = useState('');
  const [selectedCountryFilter, setSelectedCountryFilter] = useState('الكل');
  const [remoteResults, setRemoteResults] = useState<RemotePlaceResult[]>([]);
  const [searchingRemote, setSearchingRemote] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationNotice, setLocationNotice] = useState('');
  const [locationError, setLocationError] = useState('');

  const filteredPresetCities = useMemo(() => {
    const q = normalizeArabicCityQuery(citySearch);
    return CITY_PRESETS.filter((city) => {
      if (
        selectedCountryFilter !== 'الكل' &&
        city.country !== selectedCountryFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        normalizeArabicCityQuery(city.name).includes(q) ||
        normalizeArabicCityQuery(city.country).includes(q)
      );
    }).slice(0, 32);
  }, [citySearch, selectedCountryFilter]);

  const runRemoteSearch = useCallback(
    async (queryText: string, countryFilter: string) => {
      const trimmed = queryText.trim();
      if (trimmed.length < 2) {
        setRemoteResults([]);
        return;
      }
      setSearchingRemote(true);
      try {
        const params = new URLSearchParams({
          q: trimmed,
          country: countryFilter,
        });
        const resp = await fetch(`/api/qibla/search?${params.toString()}`);
        const data = (await resp.json().catch(() => null)) as {
          results?: RemotePlaceResult[];
        } | null;
        if (resp.ok && Array.isArray(data?.results)) {
          setRemoteResults(data.results);
        }
      } catch {
        // fail quietly and leave preset matches available
      } finally {
        setSearchingRemote(false);
      }
    },
    []
  );

  useEffect(() => {
    const trimmed = citySearch.trim();
    if (trimmed.length < 2) {
      setRemoteResults([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void runRemoteSearch(trimmed, selectedCountryFilter);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [citySearch, selectedCountryFilter, runRemoteSearch]);

  const handleLocateGps = () => {
    setLocationError('');
    setLocationNotice('');
    if (!('geolocation' in navigator)) {
      setLocationError('متصفحك لا يدعم تحديد الموقع التلقائي.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        onChangeCoords({
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
          label: 'موقعك الحالي (GPS)',
          cityId: 'custom',
        });
        setLocationNotice('تم تحديث مواقيت الصلاة والقبلة لموقعك الحالي.');
      },
      () => {
        setLocating(false);
        setLocationError(
          'تعذر الحصول على الموقع تلقائياً. يمكنك البحث باسم مدينتك أو قريتك أدناه.'
        );
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  };

  const hijriDate = useMemo(
    () => getHijriDateLabel(new Date(nowMs), activeTimeZone),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [Math.floor(nowMs / 60000), activeTimeZone]
  );

  const gregorianDate = useMemo(
    () => getGregorianDateLabel(new Date(nowMs), activeTimeZone),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [Math.floor(nowMs / 60000), activeTimeZone]
  );

  const activeMethodObj =
    PRAYER_METHODS.find((m) => m.id === effectiveMethodId) ?? PRAYER_METHODS[0];

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* Page Header */}
      <div className="border-b border-stone-200 dark:border-stone-800 pb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs text-stone-500 dark:text-stone-400">
            {hijriDate ? `${hijriDate} · ` : ''}
            {gregorianDate}
          </p>
          <h1 className="font-editorial text-3xl sm:text-4xl font-bold text-stone-900 dark:text-stone-100">
            مواقيت الصلاة
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400 flex items-center gap-1.5 pt-0.5">
            <MapPin className="w-4 h-4 text-[#0F4C3A] dark:text-[#86D1B1] shrink-0" />
            <span>{coords.label}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleLocateGps}
            disabled={locating}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold text-white bg-[#0F4C3A] hover:bg-[#0B3B2D] disabled:opacity-70 transition-colors cursor-pointer"
          >
            {locating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <LocateFixed className="w-4 h-4" />
            )}
            <span>تحديث موقعي (GPS)</span>
          </button>

          <button
            type="button"
            onClick={onOpenQibla}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm font-medium border border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
          >
            <Compass className="w-4 h-4 text-[#0F4C3A] dark:text-[#86D1B1]" />
            <span>اتجاه القبلة</span>
          </button>
        </div>
      </div>

      {/* Prominent Next-Prayer Countdown Banner */}
      <div className="bg-[#0F4C3A] dark:bg-[#113B2E] text-white rounded-2xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6 border border-[#0B3B2D] dark:border-[#1E5947]">
        <div className="space-y-2">
          <p className="text-xs sm:text-sm text-[#DFC388] font-medium flex items-center gap-2">
            <Clock className="w-4 h-4" />
            <span>
              {nextPrayer.isTomorrow
                ? 'الصلاة القادمة (فجر الغد)'
                : 'الوقت المتبقي حتى أذان'}
            </span>
          </p>
          <h2 className="font-editorial text-3xl sm:text-4xl font-bold">
            صلاة {nextPrayer.label}
          </h2>
          <p className="text-xs sm:text-sm text-white/80">
            موعد الأذان:{' '}
            <span className="font-semibold text-white tabular-nums">
              {nextPrayer.isTomorrow
                ? tomorrowTimes.formattedTimes[nextPrayer.key]
                : todayTimes.formattedTimes[nextPrayer.key]}
            </span>{' '}
            · حسب {activeMethodObj.name}
          </p>
        </div>

        <div className="flex flex-col sm:items-end gap-3">
          <div
            dir="ltr"
            className="font-editorial text-4xl sm:text-5xl font-bold tracking-wider tabular-nums text-[#F9F8F4]"
          >
            {formatCountdownArabic(nextPrayer.remainingMs)}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setSettings((prev) => {
                  const nextVal = !prev.chimeEnabled;
                  if (nextVal) playGentleAdhanChime();
                  return { ...prev, chimeEnabled: nextVal };
                })
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                settings.chimeEnabled
                  ? 'bg-white text-[#0F4C3A] border-white'
                  : 'border-white/30 text-white/90 hover:bg-white/10'
              }`}
            >
              {settings.chimeEnabled ? (
                <>
                  <Bell className="w-3.5 h-3.5" />
                  <span>تنبيه صوتي لطيف: مفعّل</span>
                </>
              ) : (
                <>
                  <BellOff className="w-3.5 h-3.5" />
                  <span>تفعيل التنبيه الصوتي</span>
                </>
              )}
            </button>

            {settings.chimeEnabled && (
              <button
                type="button"
                onClick={playGentleAdhanChime}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-white/25 text-white/90 hover:bg-white/10 cursor-pointer"
                title="تجربة نغمة التنبيه"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>تجربة</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 6 Prayer Schedule Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {PRAYER_ORDER.map((key) => {
          const Icon = PRAYER_ICON_MAP[key];
          const isNext = !nextPrayer.isTomorrow && nextPrayer.key === key;
          const isPassed = todayTimes.timesMs[key] <= nowMs;

          return (
            <div
              key={key}
              className={`rounded-2xl p-5 border transition-colors flex flex-col justify-between space-y-4 ${
                isNext
                  ? 'bg-[#0F4C3A]/8 dark:bg-[#86D1B1]/12 border-[#0F4C3A] dark:border-[#86D1B1]'
                  : 'bg-white dark:bg-[#141B18] border-stone-200 dark:border-stone-800'
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`font-editorial text-lg font-bold ${
                    isNext
                      ? 'text-[#0F4C3A] dark:text-[#86D1B1]'
                      : 'text-stone-900 dark:text-stone-100'
                  }`}
                >
                  {PRAYER_LABELS[key]}
                </span>
                <Icon
                  className={`w-4 h-4 ${
                    isNext
                      ? 'text-[#0F4C3A] dark:text-[#86D1B1]'
                      : 'text-stone-400 dark:text-stone-500'
                  }`}
                />
              </div>

              <div className="space-y-1">
                <p className="font-editorial text-2xl font-bold text-stone-900 dark:text-stone-100 tabular-nums">
                  {todayTimes.formattedTimes[key]}
                </p>
                <p className="text-xs">
                  {isNext ? (
                    <span className="font-semibold text-[#0F4C3A] dark:text-[#86D1B1]">
                      الصلاة القادمة
                    </span>
                  ) : isPassed ? (
                    <span className="inline-flex items-center gap-1 text-stone-500 dark:text-stone-400">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>مضى وقتها</span>
                    </span>
                  ) : (
                    <span className="text-stone-500 dark:text-stone-400">
                      اليوم
                    </span>
                  )}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Location Picker (Synced with Qibla) + Juristic Method Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* City / Village / Ezba Synced Selector */}
        <div className="lg:col-span-7 bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-2xl p-6 space-y-4">
          <div>
            <h2 className="font-editorial text-xl font-bold text-stone-900 dark:text-stone-100">
              اختر المدينة أو القرية أو العزبة
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
              الموقع المختار هنا يتزامن تلقائياً مع بوصلة القبلة في جميع أرجاء المنصة.
            </p>
          </div>

          {locationError && (
            <p className="text-xs text-red-700 dark:text-red-400">{locationError}</p>
          )}
          {locationNotice && (
            <p className="text-xs text-emerald-700 dark:text-emerald-400">
              {locationNotice}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="sm:col-span-2 relative">
              <Search className="w-4 h-4 text-stone-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={citySearch}
                onChange={(e) => setCitySearch(e.target.value)}
                placeholder="ابحث باسم مدينتك أو قريتك..."
                className="w-full pr-9 pl-3 py-2.5 rounded-lg bg-[#F9F8F4] dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
              />
            </div>

            <select
              value={selectedCountryFilter}
              onChange={(e) => setSelectedCountryFilter(e.target.value)}
              aria-label="تصفية حسب الدولة"
              className="px-3 py-2.5 rounded-lg bg-[#F9F8F4] dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
            >
              <option value="الكل">كل الدول العربية</option>
              {ARAB_COUNTRIES_ORDER.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          {citySearch.trim().length >= 2 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-stone-500">
                <span>نتائج القرى والعزب والمناطق</span>
                {searchingRemote && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              </div>
              {remoteResults.length > 0 && (
                <div className="max-h-40 overflow-y-auto space-y-1.5">
                  {remoteResults.map((place) => (
                    <button
                      key={place.id}
                      type="button"
                      onClick={() => {
                        onChangeCoords({
                          lat: Number(place.lat.toFixed(5)),
                          lng: Number(place.lng.toFixed(5)),
                          label: place.displayName,
                          cityId: 'custom',
                        });
                        setLocationNotice(`تم اختيار "${place.name}".`);
                      }}
                      className="w-full text-right px-3 py-2 rounded-lg bg-[#F9F8F4] dark:bg-[#0D1210] border border-stone-200 dark:border-stone-800 hover:border-[#0F4C3A] text-xs cursor-pointer flex items-center justify-between gap-2"
                    >
                      <span className="font-semibold text-stone-900 dark:text-stone-100 truncate">
                        {place.displayName}
                      </span>
                      <span className="text-[#0F4C3A] dark:text-[#86D1B1] shrink-0">
                        {place.placeTypeAr}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-1.5 pt-1">
            {filteredPresetCities.map((city) => {
              const active = coords.cityId === city.id;
              return (
                <button
                  key={city.id}
                  type="button"
                  onClick={() => {
                    onChangeCoords({
                      lat: city.lat,
                      lng: city.lng,
                      label: `${city.name}، ${city.country}`,
                      cityId: city.id,
                    });
                    setLocationNotice(`تم اختيار ${city.name} (${city.country}).`);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0F4C3A] text-white'
                      : 'bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-700'
                  }`}
                >
                  {city.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* Calculation Method & Asr Madhhab */}
        <div className="lg:col-span-5 bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-2xl p-6 space-y-4">
          <h2 className="font-editorial text-xl font-bold text-stone-900 dark:text-stone-100">
            إعدادات الحساب الفلكي
          </h2>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="prayer-method-select"
                className="text-xs font-medium text-stone-600 dark:text-stone-400"
              >
                طريقة الحساب المعتمدة
              </label>
              <button
                type="button"
                onClick={() =>
                  setSettings((prev) => ({
                    ...prev,
                    autoMethod: !prev.autoMethod,
                  }))
                }
                className="text-xs font-medium text-[#0F4C3A] dark:text-[#86D1B1] hover:underline cursor-pointer"
              >
                {settings.autoMethod ? 'تلقائي حسب البلد' : 'تبديل للتلقائي'}
              </button>
            </div>
            <select
              id="prayer-method-select"
              value={effectiveMethodId}
              onChange={(e) =>
                setSettings((prev) => ({
                  ...prev,
                  autoMethod: false,
                  methodId: e.target.value as PrayerMethodId,
                }))
              }
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#F9F8F4] dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
            >
              {PRAYER_METHODS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-medium text-stone-600 dark:text-stone-400">
              مذهب وقت صلاة العصر
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  setSettings((prev) => ({ ...prev, asrMethod: 'shafii' }))
                }
                className={`py-2 px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  settings.asrMethod === 'shafii'
                    ? 'bg-[#0F4C3A] text-white border-[#0F4C3A]'
                    : 'bg-[#F9F8F4] dark:bg-[#0D1210] border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-300'
                }`}
              >
                الجمهور (الشافعي والمالكي والحنبلي)
              </button>
              <button
                type="button"
                onClick={() =>
                  setSettings((prev) => ({ ...prev, asrMethod: 'hanafi' }))
                }
                className={`py-2 px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  settings.asrMethod === 'hanafi'
                    ? 'bg-[#0F4C3A] text-white border-[#0F4C3A]'
                    : 'bg-[#F9F8F4] dark:bg-[#0D1210] border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-300'
                }`}
              >
                المذهب الحنفي
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
