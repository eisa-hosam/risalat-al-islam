export type NavSection =
  | 'home'
  | 'videos'
  | 'quran'
  | 'prayer'
  | 'qibla'
  | 'azkar'
  | 'saved'
  | 'admin';

export interface SharedLocationCoords {
  lat: number;
  lng: number;
  label: string;
  cityId: string;
}

export type PrayerMethodId = 'egypt' | 'makkah' | 'mwl' | 'gulf' | 'karachi';
export type AsrJuristicMethod = 'shafii' | 'hanafi';
export type PrayerKey = 'fajr' | 'sunrise' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';

export type AzkarCategoryId =
  | 'morning'
  | 'evening'
  | 'after_prayer'
  | 'sleep'
  | 'duas';

export interface AzkarItem {
  id: string;
  category: AzkarCategoryId;
  text: string;
  repeat: number;
  reference: string;
  virtue?: string;
}

export interface DailyInspiration {
  ayahText: string;
  surahNumber: number;
  surahName: string;
  ayahNumber: number;
  hadithText: string;
  hadithNarrator: string;
  hadithSource: string;
}

export type VideoCategory =
  | 'الكل'
  | 'تلاوات مرئية'
  | 'نفحات إيمانية'
  | 'الصلاة على النبي ﷺ'
  | 'مقاطع مضافة';

export type VideoSourceType = 'mp4' | 'youtube';
export type VideoVisibilityStatus = 'published' | 'hidden';

export interface IslamicVideo {
  id: string;
  title: string;
  speaker: string;
  category: Exclude<VideoCategory, 'الكل'>;
  duration: string;
  description: string;
  videoUrl: string;
  sourceType: VideoSourceType;
  thumbnail?: string;
  patternVariant?: number;
  addedAt: string;
  isCustom?: boolean;
  isCurated?: boolean;
  status?: VideoVisibilityStatus;
}

export interface VideoSubmission {
  id: string;
  title: string;
  speaker: string;
  category: Exclude<VideoCategory, 'الكل'>;
  duration: string;
  description: string;
  videoUrl: string;
  sourceType: VideoSourceType;
  thumbnail?: string;
  status: 'pending' | 'approved' | 'rejected';
  submittedBy: string;
  submitterName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VideoComment {
  id: string;
  videoId: string;
  text: string;
  authorId: string;
  authorName: string;
  status: 'visible' | 'hidden';
  createdAtMs: number;
}

export interface SurahMeta {
  number: number;
  name: string;
  englishName: string;
  revelationType: 'Meccan' | 'Medinan';
  numberOfAyahs: number;
}

export interface AyahItem {
  number: number;
  numberInSurah: number;
  text: string;
  page?: number;
  juz?: number;
  hizbQuarter?: number;
}

export interface MushafPageAyah extends AyahItem {
  page: number;
  juz: number;
  surah: {
    number: number;
    name: string;
    englishName: string;
    revelationType: 'Meccan' | 'Medinan';
    numberOfAyahs: number;
  };
}

export interface Reciter {
  id: string;
  name: string;
  shortName: string;
  rewaya: string;
  kind: 'recitation' | 'tafsir';
  serverUrl: string;
  ayahEdition?: string;
}

export interface SavedAyahBookmark {
  surahNumber: number;
  surahName: string;
  ayahNumberInSurah: number;
  ayahText: string;
  savedAt: string;
}
