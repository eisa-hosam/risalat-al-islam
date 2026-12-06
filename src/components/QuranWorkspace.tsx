import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  BookText,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Loader2,
  Moon,
  Pause,
  Play,
  Search,
  Sun,
  Volume2,
  X,
} from 'lucide-react';
import {
  AyahItem,
  MushafPageAyah,
  SavedAyahBookmark,
  SurahMeta,
} from '../types';
import {
  getAyahAudioUrl,
  getSurahAudioUrl,
  RECITERS,
  SURAH_LIST_114,
  toArabicDigits,
} from '../data/quran';
import { downloadMediaFile, sanitizeFilename } from '../utils/download';

interface QuranWorkspaceProps {
  initialSurahNumber?: number;
  savedSurahNumbers: number[];
  savedAyahs: SavedAyahBookmark[];
  isDark: boolean;
  onToggleDark: () => void;
  onToggleSaveSurah: (surahNumber: number) => void;
  onToggleSaveAyah: (bookmark: SavedAyahBookmark) => void;
}

type RevelationFilter = 'all' | 'Meccan' | 'Medinan';
type QuranViewMode = 'mushaf' | 'ayahs';
type SidebarMode = 'surahs' | 'verse_search';

interface QuranSearchMatch {
  number: number;
  numberInSurah: number;
  text: string;
  surah: {
    number: number;
    name: string;
    englishName: string;
    revelationType: 'Meccan' | 'Medinan';
  };
}

const SURAHS_CACHE_KEY = 'risalat_surahs_meta_v1';
const surahAyahsCache = new Map<number, AyahItem[]>();
const mushafPageCache = new Map<number, MushafPageAyah[]>();
const surahTafsirCache = new Map<number, Map<number, string>>();

function normalizeArabic(text: string): string {
  return text
    .replace(/\uFEFF/g, '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .trim();
}

function stripLeadingBasmalah(
  text: string,
  surahNumber: number,
  numberInSurah: number
): string {
  const clean = text.replace(/^\uFEFF/, '');
  if (surahNumber === 1 || surahNumber === 9 || numberInSurah !== 1) {
    return clean;
  }
  const basmalahForms = [
    'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ ',
    'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ ',
    'بِسْمِ اللهِ الرَّحْمنِ الرَّحِيمِ ',
  ];
  for (const form of basmalahForms) {
    if (clean.startsWith(form)) {
      return clean.slice(form.length).trim();
    }
  }
  return clean;
}

function formatSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const QuranWorkspace: React.FC<QuranWorkspaceProps> = ({
  initialSurahNumber = 1,
  savedSurahNumbers,
  savedAyahs,
  isDark,
  onToggleDark,
  onToggleSaveSurah,
  onToggleSaveAyah,
}) => {
  const [surahs, setSurahs] = useState<SurahMeta[]>(() => {
    try {
      const cached = localStorage.getItem(SURAHS_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as SurahMeta[];
        if (Array.isArray(parsed) && parsed.length === 114) return parsed;
      }
    } catch {
      // fallback to built-in 114 surahs
    }
    return SURAH_LIST_114;
  });

  const [viewMode, setViewMode] = useState<QuranViewMode>('mushaf');
  const [activeSurahNumber, setActiveSurahNumber] = useState<number>(initialSurahNumber);
  const [ayahs, setAyahs] = useState<AyahItem[]>([]);
  const [loadingAyahs, setLoadingAyahs] = useState(true);
  const [ayahsError, setAyahsError] = useState('');
  const [ayahRetryNonce, setAyahRetryNonce] = useState(0);

  // Mushaf 604-page state
  const [activePageNumber, setActivePageNumber] = useState<number>(1);
  const [pageJumpInput, setPageJumpInput] = useState<string>('1');
  const [mushafPageAyahs, setMushafPageAyahs] = useState<MushafPageAyah[]>([]);
  const [loadingPage, setLoadingPage] = useState<boolean>(true);
  const [pageError, setPageError] = useState<string>('');
  const [pageRetryNonce, setPageRetryNonce] = useState(0);
  const [selectedMushafAyah, setSelectedMushafAyah] = useState<MushafPageAyah | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [revelationFilter, setRevelationFilter] = useState<RevelationFilter>('all');
  const [fontSizePx, setFontSizePx] = useState<number>(27);

  // Quran Verse Search state
  const [sidebarMode, setSidebarMode] = useState<SidebarMode>('surahs');
  const [verseQuery, setVerseQuery] = useState('');
  const [verseResults, setVerseResults] = useState<QuranSearchMatch[]>([]);
  const [searchingVerses, setSearchingVerses] = useState(false);
  const [verseSearchError, setVerseSearchError] = useState('');
  const [pendingTargetAyah, setPendingTargetAyah] = useState<{
    surahNumber: number;
    numberInSurah: number;
  } | null>(null);

  // Tafsir Al-Muyassar state
  const [showTafsir, setShowTafsir] = useState<boolean>(false);
  const [tafsirBySurah, setTafsirBySurah] = useState<
    Record<number, Map<number, string>>
  >({});
  const [loadingTafsirSurah, setLoadingTafsirSurah] = useState<number | null>(null);
  const [tafsirError, setTafsirError] = useState('');
  const [expandedAyahTafsir, setExpandedAyahTafsir] = useState<number | null>(null);

  // Audio state
  const [selectedReciterId, setSelectedReciterId] = useState<string>(RECITERS[0].id);
  const [isPlayingSurah, setIsPlayingSurah] = useState(false);
  const [isAudioBuffering, setIsAudioBuffering] = useState(false);
  const [playingAyahNumber, setPlayingAyahNumber] = useState<number | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [audioError, setAudioError] = useState('');
  const [audioDownloadPct, setAudioDownloadPct] = useState<number | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ayahAudioRef = useRef<HTMLAudioElement | null>(null);
  const skipNextPageSyncRef = useRef<boolean>(false);
  const pageFlipOriginRef = useRef<boolean>(false);

  useEffect(() => {
    setActiveSurahNumber(initialSurahNumber);
  }, [initialSurahNumber]);

  const ensureTafsirLoaded = async (surahNum: number) => {
    const cached = surahTafsirCache.get(surahNum);
    if (cached) {
      setTafsirBySurah((prev) =>
        prev[surahNum] ? prev : { ...prev, [surahNum]: cached }
      );
      setTafsirError('');
      return;
    }

    setLoadingTafsirSurah(surahNum);
    setTafsirError('');
    try {
      const res = await fetch(
        `https://api.alquran.cloud/v1/surah/${surahNum}/ar.muyassar`
      );
      if (!res.ok) throw new Error('تعذر تحميل التفسير الميسر');
      const json = (await res.json()) as {
        data?: {
          ayahs?: { numberInSurah?: number; text?: string }[];
        };
      };
      const map = new Map<number, string>();
      for (const item of json.data?.ayahs ?? []) {
        if (typeof item.numberInSurah === 'number' && typeof item.text === 'string') {
          map.set(item.numberInSurah, item.text);
        }
      }
      surahTafsirCache.set(surahNum, map);
      setTafsirBySurah((prev) => ({ ...prev, [surahNum]: map }));
    } catch {
      setTafsirError('تعذر تحميل التفسير الميسر حالياً. يرجى المحاولة مجدداً.');
    } finally {
      setLoadingTafsirSurah((curr) => (curr === surahNum ? null : curr));
    }
  };

  useEffect(() => {
    if (showTafsir) {
      void ensureTafsirLoaded(activeSurahNumber);
    }
  }, [showTafsir, activeSurahNumber]);

  useEffect(() => {
    if (selectedMushafAyah) {
      void ensureTafsirLoaded(selectedMushafAyah.surah.number);
    }
  }, [selectedMushafAyah]);

  // Execute Quran verse search via AlQuran Cloud
  const runVerseSearch = async (queryText: string) => {
    const clean = queryText.trim();
    if (clean.length < 2) {
      setVerseResults([]);
      setVerseSearchError('');
      return;
    }
    setSearchingVerses(true);
    setVerseSearchError('');
    try {
      const res = await fetch(
        `https://api.alquran.cloud/v1/search/${encodeURIComponent(
          clean
        )}/all/quran-simple-clean`
      );
      const json = (await res.json().catch(() => null)) as {
        code?: number;
        data?: { matches?: QuranSearchMatch[] };
      } | null;
      if (!res.ok) {
        throw new Error('تعذر البحث في آيات القرآن الكريم حالياً.');
      }
      const matches = Array.isArray(json?.data?.matches)
        ? json.data.matches.slice(0, 40)
        : [];
      setVerseResults(matches);
    } catch {
      setVerseSearchError('تعذر البحث في آيات القرآن حالياً. تحقق من الاتصال.');
      setVerseResults([]);
    } finally {
      setSearchingVerses(false);
    }
  };

  useEffect(() => {
    if (sidebarMode !== 'verse_search') return;
    const clean = verseQuery.trim();
    if (clean.length < 2) {
      setVerseResults([]);
      setVerseSearchError('');
      return;
    }
    const timer = window.setTimeout(() => {
      void runVerseSearch(clean);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [verseQuery, sidebarMode]);

  const handleOpenSearchMatch = (match: QuranSearchMatch) => {
    setPendingTargetAyah({
      surahNumber: match.surah.number,
      numberInSurah: match.numberInSurah,
    });
    setActiveSurahNumber(match.surah.number);
    setExpandedAyahTafsir(match.numberInSurah);
  };

  // Sync pending search target once surah ayahs load
  useEffect(() => {
    if (!pendingTargetAyah) return;
    if (pendingTargetAyah.surahNumber !== activeSurahNumber) return;
    const found = ayahs.find(
      (a) => a.numberInSurah === pendingTargetAyah.numberInSurah
    );
    if (!found) return;

    if (typeof found.page === 'number') {
      skipNextPageSyncRef.current = false;
      pageFlipOriginRef.current = false;
      setActivePageNumber(found.page);
      setPageJumpInput(String(found.page));
    }
    setPendingTargetAyah(null);
  }, [pendingTargetAyah, activeSurahNumber, ayahs]);

  // Background refresh of 114 Surahs metadata
  useEffect(() => {
    let cancelled = false;
    fetch('https://api.alquran.cloud/v1/surah')
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!cancelled && json && Array.isArray(json.data) && json.data.length === 114) {
          setSurahs(json.data);
          try {
            localStorage.setItem(SURAHS_CACHE_KEY, JSON.stringify(json.data));
          } catch {
            // ignore storage quota errors
          }
        }
      })
      .catch(() => {
        // Keep built-in SURAH_LIST_114 silently
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch Ayahs for active Surah (also resolves starting Mushaf page for that Surah)
  useEffect(() => {
    let cancelled = false;
    const loadAyahs = async () => {
      const cached = surahAyahsCache.get(activeSurahNumber);
      if (cached) {
        setAyahs(cached);
        setAyahsError('');
        setLoadingAyahs(false);
        const firstPage = cached[0]?.page;
        if (typeof firstPage === 'number') {
          if (skipNextPageSyncRef.current) {
            skipNextPageSyncRef.current = false;
          } else {
            pageFlipOriginRef.current = false;
            setActivePageNumber(firstPage);
            setPageJumpInput(String(firstPage));
          }
        }
        return;
      }

      setLoadingAyahs(true);
      setAyahsError('');
      try {
        const res = await fetch(
          `https://api.alquran.cloud/v1/surah/${activeSurahNumber}/quran-uthmani`
        );
        if (!res.ok) throw new Error('تعذر تحميل آيات السورة');
        const json = await res.json();
        if (!cancelled && Array.isArray(json.data?.ayahs)) {
          const list = json.data.ayahs as AyahItem[];
          surahAyahsCache.set(activeSurahNumber, list);
          setAyahs(list);
          const firstPage = list[0]?.page;
          if (typeof firstPage === 'number') {
            if (skipNextPageSyncRef.current) {
              skipNextPageSyncRef.current = false;
            } else {
              pageFlipOriginRef.current = false;
              setActivePageNumber(firstPage);
              setPageJumpInput(String(firstPage));
            }
          }
        }
      } catch {
        if (!cancelled) {
          setAyahsError('تعذر تحميل نص السورة الكريمة. يرجى التحقق من الاتصال.');
        }
      } finally {
        if (!cancelled) setLoadingAyahs(false);
      }
    };
    loadAyahs();
    return () => {
      cancelled = true;
    };
  }, [activeSurahNumber, ayahRetryNonce]);

  // Fetch Mushaf page (1..604)
  useEffect(() => {
    let cancelled = false;
    const applyLoadedPage = (pageAyahs: MushafPageAyah[]) => {
      setMushafPageAyahs(pageAyahs);
      if (pageFlipOriginRef.current && pageAyahs.length > 0) {
        pageFlipOriginRef.current = false;
        const primarySurah = pageAyahs[0].surah.number;
        if (primarySurah && primarySurah !== activeSurahNumber) {
          skipNextPageSyncRef.current = true;
          setActiveSurahNumber(primarySurah);
        }
      }
    };

    const loadPage = async () => {
      setSelectedMushafAyah(null);
      setPageError('');
      const cached = mushafPageCache.get(activePageNumber);
      if (cached) {
        applyLoadedPage(cached);
        setLoadingPage(false);
        return;
      }

      setLoadingPage(true);
      try {
        const res = await fetch(
          `https://api.alquran.cloud/v1/page/${activePageNumber}/quran-uthmani`
        );
        if (!res.ok) throw new Error('تعذر تحميل صفحة المصحف');
        const json = await res.json();
        if (!cancelled && Array.isArray(json.data?.ayahs)) {
          const pageAyahs = json.data.ayahs as MushafPageAyah[];
          mushafPageCache.set(activePageNumber, pageAyahs);
          applyLoadedPage(pageAyahs);
        }
      } catch {
        if (!cancelled) {
          setPageError('تعذر تحميل صفحة المصحف الشريف. يرجى التحقق من الاتصال.');
        }
      } finally {
        if (!cancelled) setLoadingPage(false);
      }
    };
    loadPage();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePageNumber, pageRetryNonce]);

  const selectedReciter = useMemo(
    () => RECITERS.find((r) => r.id === selectedReciterId) ?? RECITERS[0],
    [selectedReciterId]
  );

  const activeSurahMeta = useMemo(
    () => surahs.find((s) => s.number === activeSurahNumber),
    [surahs, activeSurahNumber]
  );

  // Sync Surah audio source when reciter or surah changes
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const wasPlaying = isPlayingSurah;
    const url = getSurahAudioUrl(selectedReciter, activeSurahNumber);
    audio.src = url;
    audio.load();
    setCurrentTime(0);
    setDuration(0);
    setAudioError('');

    if (wasPlaying) {
      audio.play().catch(() => {
        setIsPlayingSurah(false);
        setAudioError('تعذر بدء التلاوة تلقائياً، اضغط على زر التشغيل.');
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSurahNumber, selectedReciterId]);

  const togglePlaySurah = () => {
    const audio = audioRef.current;
    if (!audio) return;

    if (ayahAudioRef.current) {
      ayahAudioRef.current.pause();
      setPlayingAyahNumber(null);
    }

    if (isPlayingSurah) {
      audio.pause();
      setIsPlayingSurah(false);
      setIsAudioBuffering(false);
    } else {
      setAudioError('');
      setIsAudioBuffering(true);
      audio
        .play()
        .then(() => {
          setIsPlayingSurah(true);
          setIsAudioBuffering(false);
        })
        .catch(() => {
          setIsPlayingSurah(false);
          setIsAudioBuffering(false);
          setAudioError('تعذر تشغيل الملف الصوتي لهذه السورة.');
        });
    }
  };

  const handlePlaySingleAyah = (ayah: AyahItem) => {
    if (!selectedReciter.ayahEdition) return;
    if (audioRef.current && isPlayingSurah) {
      audioRef.current.pause();
      setIsPlayingSurah(false);
    }

    const ayahAudio = ayahAudioRef.current;
    if (!ayahAudio) return;

    if (playingAyahNumber === ayah.number) {
      ayahAudio.pause();
      setPlayingAyahNumber(null);
      return;
    }

    ayahAudio.src = getAyahAudioUrl(selectedReciter.ayahEdition, ayah.number);
    ayahAudio
      .play()
      .then(() => setPlayingAyahNumber(ayah.number))
      .catch(() => setPlayingAyahNumber(null));
  };

  const handleDownloadSurahAudio = async () => {
    if (audioDownloadPct !== null) return;
    setAudioDownloadPct(0);
    try {
      const url = getSurahAudioUrl(selectedReciter, activeSurahNumber);
      const surahLabel = activeSurahMeta?.name ?? `سورة_${activeSurahNumber}`;
      const filename = `${sanitizeFilename(surahLabel)}_${sanitizeFilename(
        selectedReciter.shortName
      )}.mp3`;
      await downloadMediaFile(url, filename, (pct) => setAudioDownloadPct(pct));
    } finally {
      setTimeout(() => setAudioDownloadPct(null), 1200);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    if (audioRef.current) {
      audioRef.current.currentTime = val;
      setCurrentTime(val);
    }
  };

  const goToMushafPage = (page: number) => {
    const clamped = Math.min(604, Math.max(1, page));
    pageFlipOriginRef.current = true;
    setActivePageNumber(clamped);
    setPageJumpInput(String(clamped));
  };

  const handlePageJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseInt(pageJumpInput, 10);
    if (!Number.isNaN(num)) {
      goToMushafPage(num);
    }
  };

  const filteredSurahs = useMemo(() => {
    const normQuery = normalizeArabic(searchQuery);
    return surahs.filter((surah) => {
      if (revelationFilter !== 'all' && surah.revelationType !== revelationFilter) {
        return false;
      }
      if (!normQuery) return true;
      const normName = normalizeArabic(surah.name);
      return (
        normName.includes(normQuery) ||
        String(surah.number) === normQuery ||
        toArabicDigits(surah.number).includes(normQuery)
      );
    });
  }, [surahs, searchQuery, revelationFilter]);

  const isSurahSaved = savedSurahNumbers.includes(activeSurahNumber);

  // Group Mushaf page ayahs by Surah runs so each new Surah starting on the page gets its banner
  const mushafRuns = useMemo(() => {
    const runs: {
      surah: MushafPageAyah['surah'];
      ayahs: MushafPageAyah[];
    }[] = [];
    for (const ayah of mushafPageAyahs) {
      const last = runs[runs.length - 1];
      if (!last || last.surah.number !== ayah.surah.number) {
        runs.push({ surah: ayah.surah, ayahs: [ayah] });
      } else {
        last.ayahs.push(ayah);
      }
    }
    return runs;
  }, [mushafPageAyahs]);

  const currentPageJuz = mushafPageAyahs[0]?.juz;
  const currentPageSurahLabel = mushafRuns.map((r) => r.surah.name).join(' · ');

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
      {/* Hidden native audio elements */}
      <audio
        ref={audioRef}
        preload="metadata"
        onTimeUpdate={() => setCurrentTime(audioRef.current?.currentTime ?? 0)}
        onLoadedMetadata={() => setDuration(audioRef.current?.duration ?? 0)}
        onWaiting={() => setIsAudioBuffering(true)}
        onCanPlay={() => setIsAudioBuffering(false)}
        onPlaying={() => setIsAudioBuffering(false)}
        onEnded={() => {
          setIsPlayingSurah(false);
          setIsAudioBuffering(false);
        }}
        onError={() => {
          setIsPlayingSurah(false);
          setIsAudioBuffering(false);
          setAudioError('تعذر تحميل التلاوة الصوتية حالياً.');
        }}
      />
      <audio
        ref={ayahAudioRef}
        onEnded={() => setPlayingAyahNumber(null)}
        onError={() => setPlayingAyahNumber(null)}
      />

      {/* Section Header + Reading Mode Toolbar */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 dark:border-stone-800 pb-6">
        <div>
          <p className="text-xs text-stone-500 dark:text-stone-400 mb-1">
            المصحف الشريف مكتوباً ومسموعاً · {toArabicDigits(604)} صفحة بالرسم العثماني
          </p>
          <h1 className="font-editorial text-3xl sm:text-4xl font-bold text-stone-900 dark:text-stone-100">
            القرآن الكريم
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* View Mode Segmented Control: Mushaf vs Ayahs List */}
          <div className="inline-flex items-center p-1 rounded-lg bg-stone-200/70 dark:bg-[#141B18] border border-stone-200 dark:border-stone-800">
            <button
              type="button"
              onClick={() => setViewMode('mushaf')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'mushaf'
                  ? 'bg-white dark:bg-[#0F4C3A] text-[#0F4C3A] dark:text-white shadow-sm'
                  : 'text-stone-600 dark:text-stone-300 hover:text-stone-900'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>المصحف المكتوب</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('ayahs')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'ayahs'
                  ? 'bg-white dark:bg-[#0F4C3A] text-[#0F4C3A] dark:text-white shadow-sm'
                  : 'text-stone-600 dark:text-stone-300 hover:text-stone-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>قائمة الآيات</span>
            </button>
          </div>

          {/* Font size stepper */}
          <div className="inline-flex items-center border border-stone-200 dark:border-stone-800 rounded-lg bg-white dark:bg-[#141B18] overflow-hidden">
            <button
              type="button"
              onClick={() => setFontSizePx((s) => Math.max(20, s - 2))}
              aria-label="تصغير خط القرآن"
              className="px-3 py-2 text-xs font-semibold text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
            >
              أ-
            </button>
            <span className="px-2.5 text-xs text-stone-500 dark:text-stone-400 tabular-nums border-x border-stone-200 dark:border-stone-800">
              {toArabicDigits(fontSizePx)}
            </span>
            <button
              type="button"
              onClick={() => setFontSizePx((s) => Math.min(40, s + 2))}
              aria-label="تكبير خط القرآن"
              className="px-3 py-2 text-xs font-semibold text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
            >
              أ+
            </button>
          </div>

          {/* Tafsir Al-Muyassar toggle */}
          <button
            type="button"
            onClick={() => setShowTafsir((v) => !v)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showTafsir
                ? 'bg-[#0F4C3A] text-white border-[#0F4C3A]'
                : 'border-stone-200 dark:border-stone-800 bg-white dark:bg-[#141B18] text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800'
            }`}
          >
            <BookText className="w-4 h-4" />
            <span>التفسير الميسر</span>
          </button>

          {/* Search inside Quran shortcut */}
          <button
            type="button"
            onClick={() => setSidebarMode('verse_search')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              sidebarMode === 'verse_search'
                ? 'bg-[#0F4C3A] text-white border-[#0F4C3A]'
                : 'border-stone-200 dark:border-stone-800 bg-white dark:bg-[#141B18] text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800'
            }`}
          >
            <Search className="w-4 h-4" />
            <span>البحث في الآيات</span>
          </button>

          {/* Reading theme switch */}
          <button
            type="button"
            onClick={onToggleDark}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#141B18] text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isDark ? (
              <>
                <Sun className="w-4 h-4 text-amber-400" />
                <span>الوضع النهاري</span>
              </>
            ) : (
              <>
                <Moon className="w-4 h-4 text-[#0F4C3A]" />
                <span>الوضع الليلي</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Persistent Audio Recitation Console */}
      <div className="bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Play controls & current surah */}
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={togglePlaySurah}
              aria-label={isPlayingSurah ? 'إيقاف التلاوة' : 'تشغيل تلاوة السورة'}
              className="w-12 h-12 rounded-full bg-[#0F4C3A] hover:bg-[#0B3B2D] text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              {isAudioBuffering ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : isPlayingSurah ? (
                <Pause className="w-5 h-5 fill-current" />
              ) : (
                <Play className="w-5 h-5 fill-current -mr-0.5" />
              )}
            </button>

            <div className="min-w-0">
              <p className="font-editorial text-xl font-bold text-stone-900 dark:text-stone-100 truncate">
                {activeSurahMeta?.name ?? `سورة رقم ${toArabicDigits(activeSurahNumber)}`}
              </p>
              <p className="text-xs text-stone-500 dark:text-stone-400 truncate">
                {selectedReciter.name} · {selectedReciter.rewaya}
              </p>
            </div>
          </div>

          {/* Reciter dropdown, Download MP3 & prev/next surah */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-[#0F4C3A] dark:text-[#86D1B1] shrink-0" />
              <label htmlFor="reciter-select" className="sr-only">
                اختر القارئ أو الشيخ
              </label>
              <select
                id="reciter-select"
                value={selectedReciterId}
                onChange={(e) => setSelectedReciterId(e.target.value)}
                className="px-3 py-2 rounded-lg bg-[#F9F8F4] dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-xs sm:text-sm font-medium text-stone-800 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
              >
                {RECITERS.map((reciter) => (
                  <option key={reciter.id} value={reciter.id}>
                    {reciter.name} — {reciter.rewaya}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleDownloadSurahAudio}
              disabled={audioDownloadPct !== null}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F4C3A] hover:bg-[#0B3B2D] text-white text-xs sm:text-sm font-medium disabled:opacity-70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {audioDownloadPct !== null ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span className="tabular-nums">
                    {audioDownloadPct > 0
                      ? `تنزيل ${audioDownloadPct}%`
                      : 'جاري التنزيل...'}
                  </span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>تنزيل الصوت (MP3)</span>
                </>
              )}
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={activeSurahNumber <= 1}
                onClick={() => setActiveSurahNumber((n) => Math.max(1, n - 1))}
                aria-label="السورة السابقة"
                className="p-2 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-40 transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={activeSurahNumber >= 114}
                onClick={() => setActiveSurahNumber((n) => Math.min(114, n + 1))}
                aria-label="السورة التالية"
                className="p-2 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-40 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Interactive Sheikh / Reciter Selector Strip */}
        <div className="pt-3 border-t border-stone-100 dark:border-stone-800/80 space-y-2">
          <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
            اختر القارئ أو الشيخ ({toArabicDigits(RECITERS.length)}):
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {RECITERS.map((reciter) => {
              const active = reciter.id === selectedReciterId;
              return (
                <button
                  key={reciter.id}
                  type="button"
                  onClick={() => setSelectedReciterId(reciter.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#0F4C3A] text-white border-[#0F4C3A]'
                      : 'bg-[#F9F8F4] dark:bg-[#0D1210] text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-800 hover:border-[#0F4C3A] dark:hover:border-[#86D1B1]'
                  }`}
                >
                  {reciter.shortName}
                </button>
              );
            })}
          </div>
          {selectedReciter.id === 'shaarawi' && activeSurahNumber > 50 && (
            <p className="text-xs text-stone-500 dark:text-stone-400">
              {activeSurahNumber <= 60
                ? 'يشمل الملف الصوتي خواطر الشيخ الشعراوي للسور من الذاريات إلى الممتحنة (٥١ – ٦٠).'
                : 'يشمل الملف الصوتي خواطر الشيخ الشعراوي لقصار السور من الصف إلى الناس (٦١ – ١١٤).'}
            </p>
          )}
        </div>

        {/* Audio Scrubber */}
        <div className="flex items-center gap-3">
          <span className="text-xs text-stone-500 dark:text-stone-400 tabular-nums w-11 text-center">
            {formatSeconds(currentTime)}
          </span>
          <input
            type="range"
            min={0}
            max={duration || 100}
            value={Math.min(currentTime, duration || 100)}
            onChange={handleSeek}
            aria-label="تقدم التلاوة الصوتية"
            className="flex-1 h-1.5 bg-stone-200 dark:bg-stone-800 rounded-lg accent-[#0F4C3A] cursor-pointer"
          />
          <span className="text-xs text-stone-500 dark:text-stone-400 tabular-nums w-11 text-center">
            {formatSeconds(duration)}
          </span>
        </div>

        {audioError && (
          <p className="text-xs text-red-700 dark:text-red-400">{audioError}</p>
        )}
      </div>

      {/* Main Split: Surah Directory (4 cols) + Mushaf / Ayahs Canvas (8 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Surah Directory & Verse Search Sidebar */}
        <aside className="lg:col-span-4 bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-xl overflow-hidden">
          {/* Sidebar Mode Switch: Surahs Index vs Search inside Quran */}
          <div className="grid grid-cols-2 border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-[#101614]">
            <button
              type="button"
              onClick={() => setSidebarMode('surahs')}
              className={`py-3 text-xs font-semibold transition-colors cursor-pointer ${
                sidebarMode === 'surahs'
                  ? 'bg-white dark:bg-[#141B18] text-[#0F4C3A] dark:text-[#86D1B1] border-b-2 border-[#0F4C3A]'
                  : 'text-stone-500 dark:text-stone-400 hover:text-stone-800'
              }`}
            >
              فهرس السور ({toArabicDigits(114)})
            </button>
            <button
              type="button"
              onClick={() => setSidebarMode('verse_search')}
              className={`py-3 text-xs font-semibold transition-colors cursor-pointer ${
                sidebarMode === 'verse_search'
                  ? 'bg-white dark:bg-[#141B18] text-[#0F4C3A] dark:text-[#86D1B1] border-b-2 border-[#0F4C3A]'
                  : 'text-stone-500 dark:text-stone-400 hover:text-stone-800'
              }`}
            >
              البحث في الآيات
            </button>
          </div>

          {sidebarMode === 'surahs' ? (
            <>
              <div className="p-4 border-b border-stone-200 dark:border-stone-800 space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-stone-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ابحث باسم السورة أو رقمها..."
                    className="w-full pr-9 pl-3 py-2 rounded-lg bg-[#F9F8F4] dark:bg-[#0D1210] border border-stone-200 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
                  />
                </div>

                <div className="grid grid-cols-3 gap-1 p-1 bg-stone-100 dark:bg-[#0D1210] rounded-lg">
                  {(
                    [
                      { id: 'all', label: 'الكل (١١٤)' },
                      { id: 'Meccan', label: 'مكية' },
                      { id: 'Medinan', label: 'مدنية' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setRevelationFilter(tab.id)}
                      className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        revelationFilter === tab.id
                          ? 'bg-white dark:bg-[#1B2420] text-[#0F4C3A] dark:text-[#86D1B1] shadow-sm'
                          : 'text-stone-600 dark:text-stone-400 hover:text-stone-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="max-h-[580px] overflow-y-auto divide-y divide-stone-100 dark:divide-stone-800/80">
                {filteredSurahs.length === 0 ? (
                  <div className="p-6 text-sm text-stone-500 text-center">
                    لا توجد سورة مطابقة لبحثك.
                  </div>
                ) : (
                  filteredSurahs.map((surah) => {
                    const isSelected = surah.number === activeSurahNumber;
                    return (
                      <button
                        key={surah.number}
                        type="button"
                        onClick={() => setActiveSurahNumber(surah.number)}
                        className={`w-full text-right px-4 py-3 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#0F4C3A]/10 dark:bg-[#86D1B1]/15'
                            : 'hover:bg-stone-50 dark:hover:bg-stone-800/40'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-semibold tabular-nums shrink-0 ${
                              isSelected
                                ? 'bg-[#0F4C3A] text-white'
                                : 'bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300'
                            }`}
                          >
                            {toArabicDigits(surah.number)}
                          </span>
                          <div className="min-w-0">
                            <p className="font-editorial text-lg font-bold text-stone-900 dark:text-stone-100 truncate">
                              {surah.name}
                            </p>
                            <p className="text-xs text-stone-500 dark:text-stone-400">
                              {surah.revelationType === 'Meccan' ? 'مكية' : 'مدنية'} ·{' '}
                              <span className="tabular-nums">
                                {toArabicDigits(surah.numberOfAyahs)} آيات
                              </span>
                            </p>
                          </div>
                        </div>

                        {savedSurahNumbers.includes(surah.number) && (
                          <Bookmark className="w-4 h-4 text-[#0F4C3A] dark:text-[#86D1B1] fill-current shrink-0" />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </>
          ) : (
            /* QURAN KEYWORD SEARCH SIDEBAR */
            <div className="flex flex-col">
              <div className="p-4 border-b border-stone-200 dark:border-stone-800 space-y-2.5">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-stone-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={verseQuery}
                      onChange={(e) => setVerseQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void runVerseSearch(verseQuery);
                        }
                      }}
                      placeholder="اكتب كلمة قرآنية (مثل: الصبر، التقوى)..."
                      className="w-full pr-9 pl-3 py-2 rounded-lg bg-[#F9F8F4] dark:bg-[#0D1210] border border-stone-200 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void runVerseSearch(verseQuery)}
                    disabled={searchingVerses || verseQuery.trim().length < 2}
                    className="px-3 py-2 rounded-lg bg-[#0F4C3A] text-white text-xs font-medium disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    بحث
                  </button>
                </div>
                <p className="text-[11px] text-stone-500 dark:text-stone-400">
                  ابحث بدون تشكيل في نص القرآن الكريم للانتقال مباشرة إلى السورة والآية.
                </p>
              </div>

              <div className="max-h-[580px] overflow-y-auto divide-y divide-stone-100 dark:divide-stone-800/80">
                {searchingVerses ? (
                  <div className="p-8 flex flex-col items-center gap-2 text-xs text-stone-500">
                    <Loader2 className="w-5 h-5 animate-spin text-[#0F4C3A]" />
                    <span>جاري البحث في آيات القرآن الكريم...</span>
                  </div>
                ) : verseSearchError ? (
                  <div className="p-6 text-xs text-red-700 dark:text-red-400 text-center">
                    {verseSearchError}
                  </div>
                ) : verseQuery.trim().length < 2 ? (
                  <div className="p-6 text-xs text-stone-500 text-center leading-relaxed">
                    اكتب كلمتين أو كلمة من حرفين فأكثر للبحث في جميع سور القرآن الكريم.
                  </div>
                ) : verseResults.length === 0 ? (
                  <div className="p-6 text-xs text-stone-500 text-center">
                    لم يُعثر على آيات مطابقة لـ "{verseQuery.trim()}".
                  </div>
                ) : (
                  verseResults.map((match) => (
                    <button
                      key={match.number}
                      type="button"
                      onClick={() => handleOpenSearchMatch(match)}
                      className="w-full text-right p-4 space-y-1.5 hover:bg-stone-50 dark:hover:bg-stone-800/40 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-xs font-semibold text-[#0F4C3A] dark:text-[#86D1B1]">
                        <span>{match.surah.name}</span>
                        <span className="tabular-nums">
                          الآية {toArabicDigits(match.numberInSurah)}
                        </span>
                      </div>
                      <p className="font-quran text-base text-stone-800 dark:text-stone-200 leading-relaxed line-clamp-2">
                        {match.text}
                      </p>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </aside>

        {/* Right Reading Column */}
        <div className="lg:col-span-8">
          {viewMode === 'mushaf' ? (
            /* AUTHENTIC WRITTEN MUSHAF PAGE CANVAS */
            <div className="bg-[#FCF8EC] dark:bg-[#121916] border border-[#D4C39A] dark:border-[#3A3527] rounded-2xl p-3 sm:p-5 shadow-sm">
              {/* Inner Ornate Double-Hairline Mushaf Frame */}
              <div className="border-2 border-[#C8B282]/80 dark:border-[#5C4E32]/70 rounded-xl p-4 sm:p-8 space-y-6">
                {/* Mushaf Page Top Header: Juz & Surah */}
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#D8C9A6] dark:border-[#343025] text-xs sm:text-sm font-medium text-[#7A6132] dark:text-[#D4B475]">
                  <span>
                    {currentPageJuz
                      ? `الجزء ${toArabicDigits(currentPageJuz)}`
                      : 'المصحف الشريف'}
                  </span>
                  <span className="font-editorial text-base sm:text-lg font-bold text-[#0F4C3A] dark:text-[#86D1B1]">
                    {currentPageSurahLabel || activeSurahMeta?.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => onToggleSaveSurah(activeSurahNumber)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs border transition-colors cursor-pointer ${
                      isSurahSaved
                        ? 'bg-[#0F4C3A] text-white border-[#0F4C3A]'
                        : 'border-[#C8B282] dark:border-[#5C4E32] text-[#6E5629] dark:text-[#D4B475] hover:bg-[#EFE6CE] dark:hover:bg-[#1D2621]'
                    }`}
                  >
                    <Bookmark className={`w-3.5 h-3.5 ${isSurahSaved ? 'fill-current' : ''}`} />
                    <span>{isSurahSaved ? 'السورة محفوظة' : 'حفظ السورة'}</span>
                  </button>
                </div>

                {/* Mushaf Page Content */}
                {loadingPage ? (
                  <div className="py-24 flex flex-col items-center justify-center gap-3 text-stone-500">
                    <Loader2 className="w-6 h-6 animate-spin text-[#0F4C3A]" />
                    <p className="text-sm">جاري فتح صفحة المصحف الشريف...</p>
                  </div>
                ) : pageError ? (
                  <div className="py-16 text-center space-y-3">
                    <p className="text-sm text-red-700 dark:text-red-400">
                      {pageError}
                    </p>
                    <button
                      type="button"
                      onClick={() => setPageRetryNonce((n) => n + 1)}
                      className="px-4 py-2 rounded-lg bg-[#0F4C3A] text-white text-xs font-medium cursor-pointer"
                    >
                      إعادة المحاولة
                    </button>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {mushafRuns.map((run) => {
                      const startsSurah = run.ayahs[0]?.numberInSurah === 1;
                      return (
                        <div key={`${run.surah.number}-${run.ayahs[0]?.number}`} className="space-y-4">
                          {startsSurah && (
                            <div className="space-y-4">
                              {/* Classical Surah Cartouche Banner */}
                              <div className="py-3 px-6 rounded-xl border border-[#C8B282] dark:border-[#5C4E32] bg-[#F5EDD6]/80 dark:bg-[#18221D] text-center">
                                <h2 className="font-editorial text-2xl sm:text-3xl font-bold text-[#0F4C3A] dark:text-[#86D1B1]">
                                  {run.surah.name}
                                </h2>
                                <p className="text-xs text-[#7A6132] dark:text-[#D4B475] mt-0.5">
                                  {run.surah.revelationType === 'Meccan' ? 'مكية' : 'مدنية'} ·{' '}
                                  <span className="tabular-nums">
                                    آياتها {toArabicDigits(run.surah.numberOfAyahs)}
                                  </span>
                                </p>
                              </div>

                              {run.surah.number !== 1 && run.surah.number !== 9 && (
                                <p className="font-quran text-center text-2xl sm:text-3xl text-[#0F4C3A] dark:text-[#86D1B1] py-1">
                                  بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ
                                </p>
                              )}
                            </div>
                          )}

                          {/* Continuous Justified Mushaf Text */}
                          <p
                            className="font-quran text-stone-900 dark:text-[#F2EFE6] text-justify leading-[2.45] sm:leading-[2.55]"
                            style={{ fontSize: `${fontSizePx}px` }}
                          >
                            {run.ayahs.map((ayah) => {
                              const cleanText = stripLeadingBasmalah(
                                ayah.text,
                                run.surah.number,
                                ayah.numberInSurah
                              );
                              const isSelected =
                                selectedMushafAyah?.number === ayah.number;
                              const isPlayingThis = playingAyahNumber === ayah.number;
                              const isBookmarked = savedAyahs.some(
                                (b) =>
                                  b.surahNumber === run.surah.number &&
                                  b.ayahNumberInSurah === ayah.numberInSurah
                              );

                              return (
                                <React.Fragment key={ayah.number}>
                                  <span
                                    onClick={() => setSelectedMushafAyah(ayah)}
                                    className={`rounded px-0.5 transition-colors cursor-pointer ${
                                      isPlayingThis || isSelected
                                        ? 'bg-[#0F4C3A]/15 dark:bg-[#86D1B1]/20'
                                        : 'hover:bg-[#EADFC1]/60 dark:hover:bg-stone-800/60'
                                    }`}
                                  >
                                    {cleanText}
                                  </span>{' '}
                                  <button
                                    type="button"
                                    onClick={() => setSelectedMushafAyah(ayah)}
                                    title={`الآية ${toArabicDigits(ayah.numberInSurah)}`}
                                    className={`inline-block mx-1 text-[0.78em] tabular-nums select-none cursor-pointer transition-transform hover:scale-110 ${
                                      isBookmarked
                                        ? 'text-[#0F4C3A] dark:text-[#86D1B1] font-bold'
                                        : 'text-[#8B6F3A] dark:text-[#D4B475]'
                                    }`}
                                  >
                                    ﴿{toArabicDigits(ayah.numberInSurah)}﴾
                                  </button>{' '}
                                </React.Fragment>
                              );
                            })}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Interactive Action & Tafsir Strip when an Ayah in Mushaf is clicked */}
                {selectedMushafAyah && (
                  <div className="p-4 rounded-xl bg-white/95 dark:bg-[#18211D] border border-[#D4C39A] dark:border-[#3A3527] space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="font-semibold text-stone-800 dark:text-stone-100">
                        {selectedMushafAyah.surah.name} · الآية{' '}
                        {toArabicDigits(selectedMushafAyah.numberInSurah)}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {selectedReciter.ayahEdition && (
                          <button
                            type="button"
                            onClick={() => handlePlaySingleAyah(selectedMushafAyah)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F4C3A] text-white font-medium cursor-pointer"
                          >
                            {playingAyahNumber === selectedMushafAyah.number ? (
                              <>
                                <Pause className="w-3.5 h-3.5" />
                                <span>إيقاف الآية</span>
                              </>
                            ) : (
                              <>
                                <Play className="w-3.5 h-3.5" />
                                <span>استماع للآية</span>
                              </>
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const clean = stripLeadingBasmalah(
                              selectedMushafAyah.text,
                              selectedMushafAyah.surah.number,
                              selectedMushafAyah.numberInSurah
                            );
                            onToggleSaveAyah({
                              surahNumber: selectedMushafAyah.surah.number,
                              surahName: selectedMushafAyah.surah.name,
                              ayahNumberInSurah: selectedMushafAyah.numberInSurah,
                              ayahText: clean,
                              savedAt: new Date().toISOString().slice(0, 10),
                            });
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                        >
                          <Bookmark className="w-3.5 h-3.5" />
                          <span>حفظ / إزالة من قائمتي</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedMushafAyah(null)}
                          aria-label="إغلاق شريط الآية"
                          className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Inline Tafsir Al-Muyassar for clicked Mushaf Ayah */}
                    <div className="pt-2.5 border-t border-[#E6D9B8] dark:border-[#343025] space-y-1">
                      <p className="font-semibold text-[#0F4C3A] dark:text-[#86D1B1] flex items-center gap-1.5">
                        <BookText className="w-3.5 h-3.5" />
                        <span>التفسير الميسر:</span>
                      </p>
                      {loadingTafsirSurah === selectedMushafAyah.surah.number ? (
                        <p className="text-stone-500 flex items-center gap-1.5">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>جاري تحميل التفسير...</span>
                        </p>
                      ) : tafsirError ? (
                        <p className="text-red-700 dark:text-red-400">{tafsirError}</p>
                      ) : (
                        <p className="text-sm text-stone-700 dark:text-stone-200 leading-relaxed">
                          {tafsirBySurah[selectedMushafAyah.surah.number]?.get(
                            selectedMushafAyah.numberInSurah
                          ) || 'اضغط لتحميل التفسير الميسر لهذه الآية.'}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {!selectedMushafAyah && showTafsir && (
                  <div className="p-3 rounded-xl bg-white/80 dark:bg-[#18211D] border border-[#D4C39A] dark:border-[#3A3527] text-xs text-stone-600 dark:text-stone-300">
                    اضغط على أي آية في صفحة المصحف لعرض تفسيرها الميسر والاستماع إليها.
                  </div>
                )}

                {/* Mushaf Page Footer & Pagination (Pages 1 - 604) */}
                <div className="pt-4 border-t border-[#D8C9A6] dark:border-[#343025] flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={activePageNumber <= 1}
                    onClick={() => goToMushafPage(activePageNumber - 1)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#C8B282] dark:border-[#5C4E32] text-xs sm:text-sm font-medium text-[#5E4921] dark:text-[#DFC388] hover:bg-[#EFE6CE] dark:hover:bg-[#1D2621] disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                    <span>الصفحة السابقة</span>
                  </button>

                  <form
                    onSubmit={handlePageJumpSubmit}
                    className="flex items-center gap-2 text-xs sm:text-sm text-[#6E5629] dark:text-[#D4B475]"
                  >
                    <span>صفحة</span>
                    <input
                      type="number"
                      min={1}
                      max={604}
                      value={pageJumpInput}
                      onChange={(e) => setPageJumpInput(e.target.value)}
                      aria-label="رقم صفحة المصحف"
                      className="w-16 px-2 py-1 rounded-md bg-white dark:bg-[#0D1210] border border-[#C8B282] dark:border-[#5C4E32] text-center tabular-nums text-stone-900 dark:text-stone-100"
                    />
                    <span className="tabular-nums">من {toArabicDigits(604)}</span>
                    <button
                      type="submit"
                      className="px-2.5 py-1 rounded-md bg-[#0F4C3A] text-white text-xs cursor-pointer"
                    >
                      انتقال
                    </button>
                  </form>

                  <button
                    type="button"
                    disabled={activePageNumber >= 604}
                    onClick={() => goToMushafPage(activePageNumber + 1)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#C8B282] dark:border-[#5C4E32] text-xs sm:text-sm font-medium text-[#5E4921] dark:text-[#DFC388] hover:bg-[#EFE6CE] dark:hover:bg-[#1D2621] disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    <span>الصفحة التالية</span>
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* AYAH-BY-AYAH READING LIST */
            <div className="bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-xl p-5 sm:p-8 lg:p-10">
              {/* Surah Banner Header */}
              <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-stone-200 dark:border-stone-800">
                <div>
                  <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400 mb-1">
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>سورة رقم {toArabicDigits(activeSurahNumber)}</span>
                    {activeSurahMeta && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {activeSurahMeta.revelationType === 'Meccan' ? 'مكية' : 'مدنية'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {toArabicDigits(activeSurahMeta.numberOfAyahs)} آية
                        </span>
                      </>
                    )}
                  </div>
                  <h2 className="font-editorial text-3xl sm:text-4xl font-bold text-stone-900 dark:text-stone-100">
                    {activeSurahMeta?.name ?? `سورة ${toArabicDigits(activeSurahNumber)}`}
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={() => onToggleSaveSurah(activeSurahNumber)}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isSurahSaved
                      ? 'bg-[#0F4C3A] text-white border-[#0F4C3A]'
                      : 'border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800'
                  }`}
                >
                  <Bookmark className={`w-4 h-4 ${isSurahSaved ? 'fill-current' : ''}`} />
                  <span>{isSurahSaved ? 'السورة محفوظة' : 'حفظ السورة'}</span>
                </button>
              </div>

              {/* Basmalah */}
              {activeSurahNumber !== 1 && activeSurahNumber !== 9 && !loadingAyahs && !ayahsError && (
                <div className="py-7 text-center border-b border-stone-100 dark:border-stone-800/80">
                  <p className="font-quran text-2xl sm:text-3xl text-[#0F4C3A] dark:text-[#86D1B1]">
                    بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ
                  </p>
                </div>
              )}

              {/* Ayahs Body */}
              {loadingAyahs ? (
                <div className="py-20 flex flex-col items-center justify-center gap-3 text-stone-500">
                  <Loader2 className="w-6 h-6 animate-spin text-[#0F4C3A]" />
                  <p className="text-sm">جاري عرض الآيات المباركة...</p>
                </div>
              ) : ayahsError ? (
                <div className="py-16 text-center space-y-3">
                  <p className="text-sm text-red-700 dark:text-red-400">
                    {ayahsError}
                  </p>
                  <button
                    type="button"
                    onClick={() => setAyahRetryNonce((n) => n + 1)}
                    className="px-4 py-2 rounded-lg bg-[#0F4C3A] text-white text-xs font-medium cursor-pointer"
                  >
                    إعادة المحاولة
                  </button>
                </div>
              ) : (
                <div className="mt-6 space-y-4">
                  {ayahs.map((ayah) => {
                    const cleanText = stripLeadingBasmalah(
                      ayah.text,
                      activeSurahNumber,
                      ayah.numberInSurah
                    );
                    const isAyahPlaying = playingAyahNumber === ayah.number;
                    const isAyahBookmarked = savedAyahs.some(
                      (b) =>
                        b.surahNumber === activeSurahNumber &&
                        b.ayahNumberInSurah === ayah.numberInSurah
                    );

                    return (
                      <div
                        key={ayah.number}
                        className={`p-4 sm:p-5 rounded-xl border transition-colors ${
                          isAyahPlaying
                            ? 'bg-[#0F4C3A]/8 dark:bg-[#86D1B1]/10 border-[#0F4C3A]/35 dark:border-[#86D1B1]/35'
                            : 'bg-[#FAF9F6] dark:bg-[#101614] border-stone-200/70 dark:border-stone-800/80'
                        }`}
                      >
                        <p
                          className="font-quran text-stone-900 dark:text-stone-100 text-right leading-[2.35]"
                          style={{ fontSize: `${fontSizePx}px` }}
                        >
                          {cleanText}{' '}
                          <span className="inline-block text-[#8B6F3A] dark:text-[#D4B475] text-[0.78em] mx-1 select-none tabular-nums">
                            ﴿{toArabicDigits(ayah.numberInSurah)}﴾
                          </span>
                        </p>

                        <div className="mt-3 pt-2.5 border-t border-stone-200/60 dark:border-stone-800/70 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400">
                          <span className="tabular-nums">
                            الآية {toArabicDigits(ayah.numberInSurah)}
                            {ayah.page ? ` · صفحة ${toArabicDigits(ayah.page)}` : ''}
                          </span>
                          <div className="flex flex-wrap items-center gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                const nextOpen =
                                  expandedAyahTafsir === ayah.numberInSurah
                                    ? null
                                    : ayah.numberInSurah;
                                setExpandedAyahTafsir(nextOpen);
                                if (nextOpen !== null) {
                                  void ensureTafsirLoaded(activeSurahNumber);
                                }
                              }}
                              className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
                                showTafsir || expandedAyahTafsir === ayah.numberInSurah
                                  ? 'text-[#0F4C3A] dark:text-[#86D1B1] font-medium'
                                  : 'hover:text-[#0F4C3A] dark:hover:text-[#86D1B1]'
                              }`}
                            >
                              <BookText className="w-3.5 h-3.5" />
                              <span>التفسير الميسر</span>
                            </button>

                            {selectedReciter.ayahEdition && (
                              <button
                                type="button"
                                onClick={() => handlePlaySingleAyah(ayah)}
                                className="inline-flex items-center gap-1 hover:text-[#0F4C3A] dark:hover:text-[#86D1B1] transition-colors cursor-pointer"
                              >
                                {isAyahPlaying ? (
                                  <>
                                    <Pause className="w-3.5 h-3.5" />
                                    <span>إيقاف الآية</span>
                                  </>
                                ) : (
                                  <>
                                    <Play className="w-3.5 h-3.5" />
                                    <span>استماع للآية</span>
                                  </>
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                onToggleSaveAyah({
                                  surahNumber: activeSurahNumber,
                                  surahName:
                                    activeSurahMeta?.name ??
                                    `سورة ${toArabicDigits(activeSurahNumber)}`,
                                  ayahNumberInSurah: ayah.numberInSurah,
                                  ayahText: cleanText,
                                  savedAt: new Date().toISOString().slice(0, 10),
                                })
                              }
                              className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
                                isAyahBookmarked
                                  ? 'text-[#0F4C3A] dark:text-[#86D1B1] font-medium'
                                  : 'hover:text-stone-800 dark:hover:text-stone-200'
                              }`}
                            >
                              <Bookmark
                                className={`w-3.5 h-3.5 ${
                                  isAyahBookmarked ? 'fill-current' : ''
                                }`}
                              />
                              <span>{isAyahBookmarked ? 'آية محفوظة' : 'حفظ الآية'}</span>
                            </button>
                          </div>
                        </div>

                        {(showTafsir || expandedAyahTafsir === ayah.numberInSurah) && (
                          <div className="mt-3 pt-3 border-t border-stone-200/70 dark:border-stone-800 text-sm text-stone-700 dark:text-stone-300 leading-relaxed space-y-1">
                            <p className="text-xs font-semibold text-[#0F4C3A] dark:text-[#86D1B1]">
                              التفسير الميسر:
                            </p>
                            {loadingTafsirSurah === activeSurahNumber ? (
                              <p className="text-xs text-stone-500">
                                جاري تحميل التفسير...
                              </p>
                            ) : (
                              <p>
                                {tafsirBySurah[activeSurahNumber]?.get(
                                  ayah.numberInSurah
                                ) || 'تعذر تحميل تفسير هذه الآية حالياً.'}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
