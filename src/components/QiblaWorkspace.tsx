import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  Loader2,
  LocateFixed,
  MapPin,
  Navigation,
  RotateCcw,
  Search,
  Sun,
} from 'lucide-react';
import { toArabicDigits } from '../data/quran';
import { SharedLocationCoords } from '../types';
import {
  ARAB_COUNTRIES_ORDER,
  CITY_PRESETS,
  CityPreset,
  normalizeArabicCityQuery,
} from '../data/arabCities';

// Precise coordinates of the Holy Kaaba, Makkah
const KAABA_LAT = 21.422487;
const KAABA_LNG = 39.826206;

interface RemotePlaceResult {
  id: string;
  name: string;
  displayName: string;
  placeTypeAr: string;
  lat: number;
  lng: number;
}

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

function toDegrees(rad: number): number {
  return (rad * 180) / Math.PI;
}

/**
 * Great-circle initial bearing from (lat, lng) to the Holy Kaaba in degrees [0, 360).
 */
function calculateQiblaBearing(lat: number, lng: number): number {
  const phi1 = toRadians(lat);
  const phi2 = toRadians(KAABA_LAT);
  const deltaLambda = toRadians(KAABA_LNG - lng);

  const y = Math.sin(deltaLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(deltaLambda);

  const theta = Math.atan2(y, x);
  return (toDegrees(theta) + 360) % 360;
}

/**
 * Haversine distance from (lat, lng) to the Holy Kaaba in kilometers.
 */
function calculateDistanceToKaabaKm(lat: number, lng: number): number {
  const R = 6371;
  const dLat = toRadians(KAABA_LAT - lat);
  const dLng = toRadians(KAABA_LNG - lng);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat)) *
      Math.cos(toRadians(KAABA_LAT)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Solar azimuth & altitude using NOAA astronomical formulas for daytime visual orientation.
 */
function calculateSunPosition(
  lat: number,
  lng: number,
  date: Date
): { azimuth: number; altitude: number } {
  const dayStart = Date.UTC(date.getUTCFullYear(), 0, 0);
  const dayOfYear = Math.floor((date.getTime() - dayStart) / 86400000);
  const utcHours =
    date.getUTCHours() +
    date.getUTCMinutes() / 60 +
    date.getUTCSeconds() / 3600;

  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (utcHours - 12) / 24);
  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const trueSolarTimeMin = ((utcHours * 60 + eqTime + 4 * lng) % 1440 + 1440) % 1440;
  const hourAngleDeg = trueSolarTimeMin / 4 - 180;
  const ha = toRadians(hourAngleDeg);
  const phi = toRadians(lat);

  const sinAlt =
    Math.sin(phi) * Math.sin(decl) +
    Math.cos(phi) * Math.cos(decl) * Math.cos(ha);
  const altRad = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  const cosAlt = Math.cos(altRad);

  let azDeg = 0;
  if (Math.abs(cosAlt) > 1e-5) {
    const cosAz =
      (Math.sin(decl) - Math.sin(phi) * sinAlt) / (Math.cos(phi) * cosAlt);
    const clampedCosAz = Math.max(-1, Math.min(1, cosAz));
    azDeg = toDegrees(Math.acos(clampedCosAz));
    if (hourAngleDeg > 0) {
      azDeg = 360 - azDeg;
    }
  }

  return {
    azimuth: (azDeg + 360) % 360,
    altitude: toDegrees(altRad),
  };
}

/**
 * Tilt-compensated heading (clockwise degrees from North) from W3C DeviceOrientation Euler angles.
 */
function compassHeadingFromEuler(
  alpha: number,
  beta: number,
  gamma: number
): number | null {
  if (
    !Number.isFinite(alpha) ||
    !Number.isFinite(beta) ||
    !Number.isFinite(gamma)
  ) {
    return null;
  }
  const a = toRadians(alpha);
  const b = toRadians(beta);
  const g = toRadians(gamma);

  // If the phone is held mostly flat (|beta| < 50°), project top edge Y_dev = (0,1,0)
  // If held more upright, project back-of-phone -Z_dev = (0,0,-1)
  let east: number;
  let north: number;

  if (Math.abs(beta) < 50) {
    east = -Math.sin(a) * Math.cos(b);
    north = Math.cos(a) * Math.cos(b);
  } else {
    east = -Math.cos(a) * Math.sin(g) - Math.sin(a) * Math.sin(b) * Math.cos(g);
    north = -Math.sin(a) * Math.sin(g) + Math.cos(a) * Math.sin(b) * Math.cos(g);
  }

  if (Math.hypot(east, north) < 1e-4) {
    return (360 - alpha + 360) % 360;
  }

  return (toDegrees(Math.atan2(east, north)) + 360) % 360;
}

function getArabicCardinalDirection(deg: number): string {
  const dirs = [
    'الشمال',
    'الشمال الشرقي',
    'الشرق',
    'الجنوب الشرقي',
    'الجنوب',
    'الجنوب الغربي',
    'الغرب',
    'الشمال الغربي',
  ];
  const idx = Math.round((deg % 360) / 45) % 8;
  return dirs[idx];
}

function normalizeSignedDelta(target: number, heading: number): number {
  let diff = ((target - heading + 540) % 360) - 180;
  if (diff === -180) diff = 180;
  return diff;
}

function nearestContinuousAngle(previous: number, target: number): number {
  const diff = (((target - previous) % 360) + 540) % 360 - 180;
  return previous + diff;
}

const STORAGE_QIBLA_COORDS = 'risalat_qibla_coords_v1';

interface QiblaWorkspaceProps {
  coords?: SharedLocationCoords;
  onChangeCoords?: (next: SharedLocationCoords) => void;
}

export const QiblaWorkspace: React.FC<QiblaWorkspaceProps> = ({
  coords: externalCoords,
  onChangeCoords,
}) => {
  const [internalCoords, setInternalCoords] = useState<SharedLocationCoords>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_QIBLA_COORDS);
      if (raw) {
        const parsed = JSON.parse(raw) as SharedLocationCoords;
        if (
          typeof parsed.lat === 'number' &&
          typeof parsed.lng === 'number' &&
          Number.isFinite(parsed.lat) &&
          Number.isFinite(parsed.lng)
        ) {
          return parsed;
        }
      }
    } catch {
      // ignore storage errors
    }
    return {
      lat: CITY_PRESETS[0].lat,
      lng: CITY_PRESETS[0].lng,
      label: `${CITY_PRESETS[0].name}، ${CITY_PRESETS[0].country}`,
      cityId: CITY_PRESETS[0].id,
    };
  });

  const coords = externalCoords ?? internalCoords;
  const setCoords = useCallback(
    (next: SharedLocationCoords) => {
      if (onChangeCoords) {
        onChangeCoords(next);
      } else {
        setInternalCoords(next);
      }
    },
    [onChangeCoords]
  );

  const [latInput, setLatInput] = useState<string>(String(coords.lat));
  const [lngInput, setLngInput] = useState<string>(String(coords.lng));
  const [selectedCountryFilter, setSelectedCountryFilter] = useState<string>('الكل');
  const [citySearch, setCitySearch] = useState('');
  const [remoteResults, setRemoteResults] = useState<RemotePlaceResult[]>([]);
  const [searchingRemote, setSearchingRemote] = useState(false);
  const [remoteSearchError, setRemoteSearchError] = useState('');

  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [locationNotice, setLocationNotice] = useState('');

  // Manual orientation (when user knows which direction they face on desktop/indoor)
  const [manualFacingDeg, setManualFacingDeg] = useState<number>(0);

  // Live mobile magnetometer state
  const [liveCompassActive, setLiveCompassActive] = useState(false);
  const [deviceHeading, setDeviceHeading] = useState<number | null>(null);
  const [compassError, setCompassError] = useState('');
  const smoothedHeadingRef = useRef<number | null>(null);
  const continuousDialRef = useRef<number>(0);
  const continuousPointerRef = useRef<number>(0);

  // Periodic clock for Sun azimuth helper
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 60000);
    return () => window.clearInterval(id);
  }, []);

  const filteredCities = useMemo(() => {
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
    });
  }, [selectedCountryFilter, citySearch]);

  const groupedFilteredCities = useMemo(() => {
    const groups = new Map<string, CityPreset[]>();
    for (const country of ARAB_COUNTRIES_ORDER) {
      groups.set(country, []);
    }
    for (const city of filteredCities) {
      const list = groups.get(city.country) ?? [];
      list.push(city);
      groups.set(city.country, list);
    }
    return Array.from(groups.entries()).filter(([, list]) => list.length > 0);
  }, [filteredCities]);

  useEffect(() => {
    setLatInput(coords.lat.toFixed(4));
    setLngInput(coords.lng.toFixed(4));
    try {
      localStorage.setItem(STORAGE_QIBLA_COORDS, JSON.stringify(coords));
    } catch {
      // ignore
    }
  }, [coords]);

  // Live backend search for any Arab village, ezba, naga, or neighborhood
  const runRemoteSearch = useCallback(
    async (queryText: string, countryFilter: string) => {
      const trimmed = queryText.trim();
      if (trimmed.length < 2) {
        setRemoteResults([]);
        setRemoteSearchError('');
        return;
      }
      setSearchingRemote(true);
      setRemoteSearchError('');
      try {
        const params = new URLSearchParams({
          q: trimmed,
          country: countryFilter,
        });
        const resp = await fetch(`/api/qibla/search?${params.toString()}`);
        const data = (await resp.json().catch(() => null)) as {
          results?: RemotePlaceResult[];
          error?: string;
        } | null;
        if (!resp.ok) {
          throw new Error(
            data?.error || 'تعذر البحث في قاعدة القرى والعزب حالياً.'
          );
        }
        setRemoteResults(Array.isArray(data?.results) ? data.results : []);
      } catch (err) {
        setRemoteSearchError(
          err instanceof Error && err.message
            ? err.message
            : 'تعذر البحث في قاعدة القرى والعزب حالياً.'
        );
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
      setRemoteSearchError('');
      return;
    }
    const timer = window.setTimeout(() => {
      void runRemoteSearch(trimmed, selectedCountryFilter);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [citySearch, selectedCountryFilter, runRemoteSearch]);

  const qiblaBearing = useMemo(
    () => calculateQiblaBearing(coords.lat, coords.lng),
    [coords.lat, coords.lng]
  );

  const distanceKm = useMemo(
    () => calculateDistanceToKaabaKm(coords.lat, coords.lng),
    [coords.lat, coords.lng]
  );

  const sunPosition = useMemo(
    () => calculateSunPosition(coords.lat, coords.lng, new Date(nowTick)),
    [coords.lat, coords.lng, nowTick]
  );

  const isInsideHaramArea = distanceKm < 0.5;
  const cardinalLabel = useMemo(
    () => getArabicCardinalDirection(qiblaBearing),
    [qiblaBearing]
  );

  const handleCitySelect = (cityId: string) => {
    const preset = CITY_PRESETS.find((c) => c.id === cityId);
    if (!preset) return;
    setLocationError('');
    setLocationNotice(`تم اختيار ${preset.name} (${preset.country}).`);
    setCoords({
      lat: preset.lat,
      lng: preset.lng,
      label: `${preset.name}، ${preset.country}`,
      cityId: preset.id,
    });
  };

  const handleSelectRemotePlace = (place: RemotePlaceResult) => {
    setLocationError('');
    setLocationNotice(`تم تحديد "${place.name}" وحساب اتجاه القبلة بدقة.`);
    setCoords({
      lat: Number(place.lat.toFixed(5)),
      lng: Number(place.lng.toFixed(5)),
      label: place.displayName,
      cityId: 'custom',
    });
  };

  const handleLocateMe = () => {
    setLocationError('');
    setLocationNotice('');
    if (!('geolocation' in navigator)) {
      setLocationError(
        'متصفحك لا يدعم تحديد الموقع التلقائي. ابحث باسم قريتك أو مدينتك أدناه.'
      );
      return;
    }

    setLocating(true);
    const onSuccess = (pos: GeolocationPosition) => {
      setLocating(false);
      const lat = Number(pos.coords.latitude.toFixed(5));
      const lng = Number(pos.coords.longitude.toFixed(5));
      setCoords({
        lat,
        lng,
        label: 'موقعك الحالي (GPS)',
        cityId: 'custom',
      });
      setLocationNotice(
        `تم تحديد إحداثيات موقعك بدقة (${toArabicDigits(
          Math.round(pos.coords.accuracy || 0)
        )} متر تقريباً).`
      );
    };

    const onFinalError = (err: GeolocationPositionError) => {
      setLocating(false);
      if (err.code === err.PERMISSION_DENIED) {
        setLocationError(
          'تم رفض إذن الوصول للموقع من المتصفح أو الإطار. يمكنك البحث باسم قريتك أو عزبتك مباشرة أدناه.'
        );
      } else if (err.code === err.TIMEOUT) {
        setLocationError(
          'انتهت مهلة تحديد الموقع. ابحث باسم قريتك أو مدينتك من القائمة أدناه.'
        );
      } else {
        setLocationError(
          'تعذر تحديد موقعك تلقائياً. ابحث باسم قريتك أو مدينتك أدناه.'
        );
      }
    };

    // First try high accuracy, then fall back to coarse/network geolocation indoors
    navigator.geolocation.getCurrentPosition(
      onSuccess,
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          onFinalError(err);
          return;
        }
        navigator.geolocation.getCurrentPosition(onSuccess, onFinalError, {
          enableHighAccuracy: false,
          timeout: 10000,
          maximumAge: 300000,
        });
      },
      {
        enableHighAccuracy: true,
        timeout: 8000,
        maximumAge: 60000,
      }
    );
  };

  const handleApplyManualCoords = (e: React.FormEvent) => {
    e.preventDefault();
    setLocationError('');
    setLocationNotice('');
    const parsedLat = Number(latInput.trim());
    const parsedLng = Number(lngInput.trim());
    if (
      !Number.isFinite(parsedLat) ||
      !Number.isFinite(parsedLng) ||
      parsedLat < -90 ||
      parsedLat > 90 ||
      parsedLng < -180 ||
      parsedLng > 180
    ) {
      setLocationError(
        'يرجى إدخال خط عرض بين ٩٠- و٩٠، وخط طول بين ١٨٠- و١٨٠.'
      );
      return;
    }
    setCoords({
      lat: parsedLat,
      lng: parsedLng,
      label: 'إحداثيات مخصصة',
      cityId: 'custom',
    });
    setLocationNotice('تم تحديث اتجاه القبلة حسب الإحداثيات المدخلة.');
  };

  useEffect(() => {
    if (!liveCompassActive) {
      setDeviceHeading(null);
      smoothedHeadingRef.current = null;
      return;
    }

    let gotAbsoluteReading = false;
    let sawOnlyRelativeReadings = false;

    const processReading = (rawHeading: number) => {
      gotAbsoluteReading = true;
      const prev = smoothedHeadingRef.current;
      if (prev === null) {
        smoothedHeadingRef.current = rawHeading;
        setDeviceHeading(rawHeading);
      } else {
        // Low-pass angular filter to keep needle smooth and accurate
        const diff = (((rawHeading - prev) % 360) + 540) % 360 - 180;
        const next = (prev + diff * 0.25 + 360) % 360;
        smoothedHeadingRef.current = next;
        setDeviceHeading(next);
      }
    };

    const handleAbsoluteOrientation = (event: DeviceOrientationEvent) => {
      const evtWithWebkit = event as DeviceOrientationEvent & {
        webkitCompassHeading?: number;
      };
      if (
        typeof evtWithWebkit.webkitCompassHeading === 'number' &&
        Number.isFinite(evtWithWebkit.webkitCompassHeading)
      ) {
        processReading((evtWithWebkit.webkitCompassHeading + 360) % 360);
        return;
      }
      if (
        event.absolute &&
        typeof event.alpha === 'number' &&
        Number.isFinite(event.alpha)
      ) {
        const computed = compassHeadingFromEuler(
          event.alpha,
          event.beta ?? 0,
          event.gamma ?? 0
        );
        if (computed !== null) {
          processReading(computed);
        }
      } else if (typeof event.alpha === 'number') {
        sawOnlyRelativeReadings = true;
      }
    };

    window.addEventListener(
      'deviceorientationabsolute',
      handleAbsoluteOrientation as EventListener
    );
    window.addEventListener(
      'deviceorientation',
      handleAbsoluteOrientation as EventListener
    );

    const sensorTimeout = window.setTimeout(() => {
      if (!gotAbsoluteReading) {
        setLiveCompassActive(false);
        setCompassError(
          sawOnlyRelativeReadings
            ? 'متصفح هذا الجهاز لا يوفر بوصلة مغناطيسية حقيقية (يعطي اتجاهاً نسبياً فقط). استخدم خيار "أنا أنظر نحو..." أو دليل الشمس أدناه لضبط القبلة بدقة.'
            : 'لم يتم رصد مستشعر بوصلة نشط في هذا الجهاز. استخدم خيار "أنا أنظر نحو..." أو دليل الشمس أدناه لضبط القبلة بدقة.'
        );
      }
    }, 2200);

    return () => {
      window.clearTimeout(sensorTimeout);
      window.removeEventListener(
        'deviceorientationabsolute',
        handleAbsoluteOrientation as EventListener
      );
      window.removeEventListener(
        'deviceorientation',
        handleAbsoluteOrientation as EventListener
      );
    };
  }, [liveCompassActive]);

  const toggleLiveCompass = async () => {
    setCompassError('');
    if (liveCompassActive) {
      setLiveCompassActive(false);
      return;
    }

    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      setCompassError(
        'متصفحك الحالي لا يوفر مستشعر البوصلة المغناطيسية. استخدم توجيه الاتجاه اليدوي أو دليل الشمس.'
      );
      return;
    }

    const DeviceOrient = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };

    if (typeof DeviceOrient.requestPermission === 'function') {
      try {
        const perm = await DeviceOrient.requestPermission();
        if (perm !== 'granted') {
          setCompassError('تم رفض إذن مستشعر الحركة والبوصلة على الجهاز.');
          return;
        }
      } catch {
        setCompassError('تعذر طلب إذن مستشعر البوصلة على هذا الجهاز.');
        return;
      }
    }

    setLiveCompassActive(true);
  };

  // Effective reference heading: live magnetometer when available, else manual facing direction
  const activeReferenceHeading =
    liveCompassActive && deviceHeading !== null
      ? deviceHeading
      : manualFacingDeg;

  const targetDialDeg = -activeReferenceHeading;
  const targetPointerDeg = qiblaBearing - activeReferenceHeading;

  continuousDialRef.current = nearestContinuousAngle(
    continuousDialRef.current,
    targetDialDeg
  );
  continuousPointerRef.current = nearestContinuousAngle(
    continuousPointerRef.current,
    targetPointerDeg
  );

  const dialRotation = continuousDialRef.current;
  const qiblaPointerRotation = continuousPointerRef.current;

  const deltaDeg = normalizeSignedDelta(qiblaBearing, activeReferenceHeading);
  const isAligned = Math.abs(deltaDeg) <= 5;

  const formattedDegree = toArabicDigits(Math.round(qiblaBearing));
  const formattedDistance = toArabicDigits(
    Math.round(distanceKm).toLocaleString('en-US')
  );
  const sunVisible = sunPosition.altitude > 1;
  const sunRelativeDeg = sunPosition.azimuth;

  const degreeTicks = useMemo(() => {
    const ticks: { angle: number; major: boolean; medium: boolean }[] = [];
    for (let deg = 0; deg < 360; deg += 5) {
      ticks.push({
        angle: deg,
        major: deg % 45 === 0,
        medium: deg % 15 === 0 && deg % 45 !== 0,
      });
    }
    return ticks;
  }, []);

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* Header Strip */}
      <div className="border-b border-stone-200 dark:border-stone-800 pb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-stone-500 dark:text-stone-400 mb-1">
            حساب فلكي دقيق لزاوية القبلة لجميع مدن وقرى وعزب الوطن العربي
          </p>
          <h1 className="font-editorial text-3xl sm:text-4xl font-bold text-stone-900 dark:text-stone-100">
            تحديد اتجاه القبلة
          </h1>
        </div>

        <button
          type="button"
          onClick={handleLocateMe}
          disabled={locating}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold text-white bg-[#0F4C3A] hover:bg-[#0B3B2D] disabled:opacity-70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {locating ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <LocateFixed className="w-4 h-4" />
          )}
          <span>
            {locating ? 'جاري تحديد موقعك...' : 'تحديد موقعي تلقائياً (GPS)'}
          </span>
        </button>
      </div>

      {/* Main 12-column Qibla Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Compass Canvas (7 cols) */}
        <div className="lg:col-span-7 bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-2xl p-6 sm:p-8 flex flex-col items-center space-y-5">
          <div className="w-full flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2 text-sm text-stone-700 dark:text-stone-200 min-w-0 flex-1">
              <MapPin className="w-4 h-4 text-[#0F4C3A] dark:text-[#86D1B1] shrink-0 mt-0.5" />
              <span className="font-semibold leading-snug">{coords.label}</span>
            </div>

            <button
              type="button"
              onClick={toggleLiveCompass}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors shrink-0 cursor-pointer ${
                liveCompassActive
                  ? 'bg-[#0F4C3A] text-white border-[#0F4C3A]'
                  : 'border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800'
              }`}
            >
              <Compass className="w-4 h-4" />
              <span>
                {liveCompassActive
                  ? 'إيقاف البوصلة الحية'
                  : 'تفعيل البوصلة الحية (للجوال)'}
              </span>
            </button>
          </div>

          {compassError && (
            <div className="w-full px-4 py-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
              {compassError}
            </div>
          )}

          {/* Turn-Guidance Alignment Banner */}
          {!isInsideHaramArea && (
            <div
              className={`w-full px-4 py-3 rounded-xl border flex flex-wrap items-center justify-between gap-3 text-sm ${
                isAligned
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  : 'bg-[#F9F8F4] dark:bg-[#0D1210] border-stone-200 dark:border-stone-800 text-stone-800 dark:text-stone-200'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {isAligned ? (
                  <>
                    <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span>
                      {liveCompassActive && deviceHeading !== null
                        ? 'أنت مواجه لاتجاه القبلة الآن بإذن الله'
                        : 'اتجاهك المختار مطابق للقبلة'}
                    </span>
                  </>
                ) : (
                  <>
                    <Navigation className="w-4 h-4 text-[#0F4C3A] dark:text-[#86D1B1] shrink-0" />
                    <span>
                      {deltaDeg > 0
                        ? `من اتجاهك الحالي، استدر يميناً بمقدار ${toArabicDigits(
                            Math.round(Math.abs(deltaDeg))
                          )}°`
                        : `من اتجاهك الحالي، استدر يساراً بمقدار ${toArabicDigits(
                            Math.round(Math.abs(deltaDeg))
                          )}°`}
                    </span>
                  </>
                )}
              </div>
              <span className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
                اتجاه الواجهة:{' '}
                {toArabicDigits(Math.round(activeReferenceHeading))}° (
                {getArabicCardinalDirection(activeReferenceHeading)})
              </span>
            </div>
          )}

          {/* SVG Compass Dial */}
          <div className="relative w-full max-w-[340px] aspect-square flex flex-col items-center justify-center select-none">
            {/* Fixed Reference Marker at Top (Where you/screen top point) */}
            <div className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 mb-1">
              ▲ أمامك الآن (أعلى الشاشة)
            </div>

            <svg
              viewBox="0 0 320 320"
              className="w-full h-full"
              role="img"
              aria-label={`بوصلة القبلة تشير إلى ${formattedDegree} درجة`}
            >
              {/* Fixed Top Lubber Triangle */}
              <polygon
                points="160,3 154,13 166,13"
                fill={isAligned ? '#15803d' : '#0F4C3A'}
              />

              {/* Outer Ornamental Ring */}
              <circle
                cx="160"
                cy="160"
                r="146"
                fill="none"
                stroke={isAligned ? '#15803d' : '#B89B5E'}
                strokeWidth={isAligned ? '3' : '2'}
                strokeOpacity={isAligned ? '0.9' : '0.55'}
              />
              <circle
                cx="160"
                cy="160"
                r="134"
                className="fill-[#F9F8F4] dark:fill-[#0F1512] stroke-stone-300 dark:stroke-stone-700"
                strokeWidth="1.25"
              />

              {/* Rotating Cardinal Rose + Sun Marker */}
              <g
                style={{
                  transform: `rotate(${dialRotation}deg)`,
                  transformOrigin: '160px 160px',
                  transformBox: 'view-box',
                  transition: 'transform 160ms ease-out',
                }}
              >
                {degreeTicks.map((t) => {
                  const len = t.major ? 12 : t.medium ? 8 : 4;
                  return (
                    <line
                      key={t.angle}
                      x1="160"
                      y1="28"
                      x2="160"
                      y2={28 + len}
                      stroke={t.major ? '#0F4C3A' : '#94a3b8'}
                      strokeWidth={t.major ? '2' : '1'}
                      strokeOpacity={t.major ? '0.85' : '0.45'}
                      transform={`rotate(${t.angle} 160 160)`}
                    />
                  );
                })}

                {/* Cardinal Arabic Labels */}
                <text
                  x="160"
                  y="56"
                  textAnchor="middle"
                  className="fill-[#B91C1C] dark:fill-red-400 text-xs font-bold"
                >
                  شمال
                </text>
                <text
                  x="266"
                  y="165"
                  textAnchor="middle"
                  className="fill-stone-600 dark:fill-stone-300 text-xs font-semibold"
                >
                  شرق
                </text>
                <text
                  x="160"
                  y="272"
                  textAnchor="middle"
                  className="fill-stone-600 dark:fill-stone-300 text-xs font-semibold"
                >
                  جنوب
                </text>
                <text
                  x="54"
                  y="165"
                  textAnchor="middle"
                  className="fill-stone-600 dark:fill-stone-300 text-xs font-semibold"
                >
                  غرب
                </text>

                {/* Daytime Astronomical Sun Azimuth Marker */}
                {sunVisible && (
                  <g transform={`rotate(${sunRelativeDeg} 160 160)`}>
                    <circle
                      cx="160"
                      cy="20"
                      r="7"
                      fill="#F59E0B"
                      stroke="#FEF3C7"
                      strokeWidth="1.5"
                    />
                  </g>
                )}

                <circle
                  cx="160"
                  cy="160"
                  r="86"
                  fill="none"
                  stroke="#B89B5E"
                  strokeOpacity="0.3"
                  strokeDasharray="3 5"
                  strokeWidth="1"
                />
              </g>

              {/* Qibla Bearing Pointer */}
              {!isInsideHaramArea && (
                <g
                  style={{
                    transform: `rotate(${qiblaPointerRotation}deg)`,
                    transformOrigin: '160px 160px',
                    transformBox: 'view-box',
                    transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
                  }}
                >
                  {/* Kaaba Target Badge at Tip */}
                  <rect
                    x="149"
                    y="34"
                    width="22"
                    height="22"
                    rx="4"
                    fill="#111827"
                    stroke="#DFC388"
                    strokeWidth="2"
                  />
                  <line
                    x1="150"
                    y1="41"
                    x2="170"
                    y2="41"
                    stroke="#DFC388"
                    strokeWidth="2"
                  />

                  {/* Main Needle */}
                  <polygon
                    points="160,59 167,160 160,152 153,160"
                    fill={isAligned ? '#15803d' : '#0F4C3A'}
                  />
                  <polygon
                    points="160,246 165,160 160,168 155,160"
                    fill="#B89B5E"
                    fillOpacity="0.6"
                  />
                </g>
              )}

              {/* Center Pivot */}
              <circle
                cx="160"
                cy="160"
                r="8"
                fill="#0F4C3A"
                stroke="#DFC388"
                strokeWidth="2.5"
              />
            </svg>
          </div>

          {/* Manual Orientation Controls (shown when live mobile sensor is off) */}
          {(!liveCompassActive || deviceHeading === null) && (
            <div className="w-full rounded-xl bg-[#F9F8F4] dark:bg-[#0D1210] border border-stone-200 dark:border-stone-800 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-stone-800 dark:text-stone-200">
                  اضبط البوصلة حسب الاتجاه الذي تنظر إليه الآن:
                </p>
                <span className="text-xs text-[#0F4C3A] dark:text-[#86D1B1] tabular-nums font-medium">
                  {toArabicDigits(manualFacingDeg)}°
                </span>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { deg: 0, label: 'الشمال' },
                  { deg: 90, label: 'الشرق' },
                  { deg: 180, label: 'الجنوب' },
                  { deg: 270, label: 'الغرب' },
                ].map((dir) => (
                  <button
                    key={dir.deg}
                    type="button"
                    onClick={() => setManualFacingDeg(dir.deg)}
                    className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      manualFacingDeg === dir.deg
                        ? 'bg-[#0F4C3A] text-white'
                        : 'bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800'
                    }`}
                  >
                    {dir.label}
                  </button>
                ))}
              </div>

              <input
                type="range"
                min={0}
                max={359}
                value={manualFacingDeg}
                onChange={(e) => setManualFacingDeg(Number(e.target.value))}
                aria-label="زاوية اتجاهك الحالي من الشمال"
                className="w-full accent-[#0F4C3A] cursor-pointer"
              />
            </div>
          )}

          {/* Daytime Astronomical Sun Orientation Guide */}
          {sunVisible && !isInsideHaramArea && (
            <div className="w-full px-4 py-2.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-900/60 flex items-center gap-2.5 text-xs text-amber-900 dark:text-amber-200">
              <Sun className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                دليل الشمس الآن: موقع الشمس الحالي عند الزاوية{' '}
                <strong className="tabular-nums">
                  {toArabicDigits(Math.round(sunPosition.azimuth))}°
                </strong>{' '}
                ({getArabicCardinalDirection(sunPosition.azimuth)}). وجّه دائرة الشمس الصفراء نحو الشمس الحقيقية ليشير السهم الأخضر إلى القبلة.
              </span>
            </div>
          )}

          {/* Primary Readout Strip */}
          <div className="w-full grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-stone-200 dark:border-stone-800 text-center">
            <div className="p-3 rounded-xl bg-[#F9F8F4] dark:bg-[#0D1210]">
              <p className="text-xs text-stone-500 dark:text-stone-400">
                زاوية القبلة من الشمال
              </p>
              <p className="mt-1 font-editorial text-2xl font-bold text-[#0F4C3A] dark:text-[#86D1B1] tabular-nums">
                {isInsideHaramArea ? 'في الحرم' : `${formattedDegree}°`}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-[#F9F8F4] dark:bg-[#0D1210]">
              <p className="text-xs text-stone-500 dark:text-stone-400">
                الاتجاه العام
              </p>
              <p className="mt-1 font-editorial text-xl font-bold text-stone-900 dark:text-stone-100">
                {isInsideHaramArea ? 'الكعبة المشرفة' : cardinalLabel}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-[#F9F8F4] dark:bg-[#0D1210]">
              <p className="text-xs text-stone-500 dark:text-stone-400">
                المسافة إلى مكة
              </p>
              <p className="mt-1 font-editorial text-2xl font-bold text-stone-900 dark:text-stone-100 tabular-nums">
                {formattedDistance} كم
              </p>
            </div>
          </div>
        </div>

        {/* Location Controls & Universal Village/Ezba Search (5 cols) */}
        <div className="lg:col-span-5 space-y-6">
          {locationError && (
            <div
              role="alert"
              className="px-4 py-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-800 dark:text-red-300"
            >
              {locationError}
            </div>
          )}

          {locationNotice && (
            <div className="px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-300">
              {locationNotice}
            </div>
          )}

          {/* Search ANY City, Village, Ezba, Naga across all 22 Arab Countries */}
          <div className="bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-2xl p-6 space-y-4">
            <div>
              <h2 className="font-editorial text-xl font-bold text-stone-900 dark:text-stone-100">
                جميع مدن وقرى وعزب الوطن العربي
              </h2>
              <p className="mt-1 text-xs sm:text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
                اكتب اسم مدينتك أو قريتك أو عزبتك أو نجعك (مثل: عزبة البرج، دلهمو، الحامول، صلالة...) أو اختر الدولة:
              </p>
            </div>

            {/* Search + Country Filter */}
            <div className="space-y-2.5">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-stone-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={citySearch}
                    onChange={(e) => setCitySearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void runRemoteSearch(citySearch, selectedCountryFilter);
                      }
                    }}
                    placeholder="ابحث عن أي مدينة أو قرية أو عزبة..."
                    aria-label="ابحث عن أي مدينة أو قرية أو عزبة"
                    className="w-full pr-9 pl-3 py-2.5 rounded-lg bg-[#F9F8F4] dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void runRemoteSearch(citySearch, selectedCountryFilter)
                  }
                  disabled={searchingRemote || citySearch.trim().length < 2}
                  className="px-3.5 py-2.5 rounded-lg text-xs font-semibold bg-[#0F4C3A] text-white hover:bg-[#0B3B2D] disabled:opacity-50 transition-colors shrink-0 cursor-pointer"
                >
                  {searchingRemote ? 'جاري...' : 'بحث'}
                </button>
              </div>

              <select
                value={selectedCountryFilter}
                onChange={(e) => setSelectedCountryFilter(e.target.value)}
                aria-label="تصفية حسب الدولة"
                className="w-full px-3 py-2 rounded-lg bg-[#F9F8F4] dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
              >
                <option value="الكل">كل الدول العربية الـ ٢٢ والعالمية</option>
                {ARAB_COUNTRIES_ORDER.map((country) => (
                  <option key={country} value={country}>
                    {country}
                  </option>
                ))}
              </select>
            </div>

            {/* Live Remote Village & Ezba Search Results */}
            {citySearch.trim().length >= 2 && (
              <div className="space-y-2 pt-1 border-t border-stone-200 dark:border-stone-800">
                <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400">
                  <span>نتائج القرى والعزب والمناطق الشاملة</span>
                  {searchingRemote && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F4C3A]" />
                  )}
                </div>

                {remoteSearchError && (
                  <p className="text-xs text-red-700 dark:text-red-400">
                    {remoteSearchError}
                  </p>
                )}

                {!searchingRemote &&
                  !remoteSearchError &&
                  remoteResults.length === 0 && (
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      لم تظهر نتائج مطابقة على الخريطة، جرّب إضافة اسم المركز أو المحافظة مع اسم القرية أو العزبة.
                    </p>
                  )}

                {remoteResults.length > 0 && (
                  <div className="max-h-52 overflow-y-auto space-y-1.5 pl-1">
                    {remoteResults.map((place) => (
                      <button
                        key={place.id}
                        type="button"
                        onClick={() => handleSelectRemotePlace(place)}
                        className="w-full text-right p-2.5 rounded-lg bg-[#F9F8F4] dark:bg-[#0D1210] border border-stone-200 dark:border-stone-800 hover:border-[#0F4C3A] dark:hover:border-[#86D1B1] transition-colors cursor-pointer space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                            {place.name}
                          </span>
                          <span className="text-[11px] text-[#0F4C3A] dark:text-[#86D1B1] shrink-0">
                            {place.placeTypeAr}
                          </span>
                        </div>
                        <p className="text-xs text-stone-500 dark:text-stone-400 line-clamp-2">
                          {place.displayName}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Grouped Offline Dropdown (Cities & Marakiz) */}
            <div>
              <label
                htmlFor="qibla-city-select"
                className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1.5"
              >
                القائمة السريعة للمدن والمراكز ({toArabicDigits(filteredCities.length)})
              </label>
              <select
                id="qibla-city-select"
                value={
                  filteredCities.some((c) => c.id === coords.cityId)
                    ? coords.cityId
                    : 'custom'
                }
                onChange={(e) => handleCitySelect(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#F9F8F4] dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
              >
                {(!filteredCities.some((c) => c.id === coords.cityId) ||
                  coords.cityId === 'custom') && (
                  <option value="custom">{coords.label}</option>
                )}
                {groupedFilteredCities.map(([country, cities]) => (
                  <optgroup key={country} label={country}>
                    {cities.map((city) => (
                      <option key={city.id} value={city.id}>
                        {city.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            {filteredCities.length > 0 && (
              <div className="max-h-36 overflow-y-auto pl-1 flex flex-wrap gap-1.5 pt-1">
                {filteredCities.slice(0, 60).map((c) => {
                  const active = coords.cityId === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleCitySelect(c.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0F4C3A] text-white'
                          : 'bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-700'
                      }`}
                    >
                      {c.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Manual Coordinates Form */}
          <form
            onSubmit={handleApplyManualCoords}
            className="bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-editorial text-xl font-bold text-stone-900 dark:text-stone-100">
                إحداثيات مخصصة
              </h2>
              <button
                type="button"
                onClick={() => handleCitySelect('eg-cairo')}
                className="inline-flex items-center gap-1 text-xs text-stone-500 hover:text-[#0F4C3A] dark:hover:text-[#86D1B1] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>الافتراضي</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                  خط العرض (Latitude)
                </label>
                <input
                  type="number"
                  step="any"
                  dir="ltr"
                  value={latInput}
                  onChange={(e) => setLatInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#F9F8F4] dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                  خط الطول (Longitude)
                </label>
                <input
                  type="number"
                  step="any"
                  dir="ltr"
                  value={lngInput}
                  onChange={(e) => setLngInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#F9F8F4] dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-2.5 px-4 rounded-lg text-sm font-semibold border border-[#0F4C3A] text-[#0F4C3A] dark:text-[#86D1B1] dark:border-[#86D1B1] hover:bg-[#0F4C3A]/5 transition-colors cursor-pointer"
            >
              تطبيق الإحداثيات
            </button>
          </form>
        </div>
      </div>
    </section>
  );
};
