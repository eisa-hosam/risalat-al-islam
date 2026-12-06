import React from 'react';
import { Bookmark, BookOpen, Film, Play, Trash2 } from 'lucide-react';
import { IslamicVideo, SavedAyahBookmark } from '../types';
import { getSurahName, toArabicDigits } from '../data/quran';
import { VideoCard } from './VideoCard';

interface SavedListSectionProps {
  savedVideos: IslamicVideo[];
  savedVideoIds: string[];
  savedSurahNumbers: number[];
  savedAyahs: SavedAyahBookmark[];
  isOwner: boolean;
  onPlayVideo: (video: IslamicVideo) => void;
  onOpenComments?: (video: IslamicVideo) => void;
  onToggleSaveVideo: (videoId: string) => void;
  onToggleVisibility: (video: IslamicVideo) => void;
  onDeleteVideo: (video: IslamicVideo) => void;
  onEditPoster?: (video: IslamicVideo) => void;
  onOpenSurah: (surahNumber: number) => void;
  onRemoveSurah: (surahNumber: number) => void;
  onRemoveAyah: (bookmark: SavedAyahBookmark) => void;
  onGoToVideos: () => void;
  onGoToQuran: () => void;
}

export const SavedListSection: React.FC<SavedListSectionProps> = ({
  savedVideos,
  savedVideoIds,
  savedSurahNumbers,
  savedAyahs,
  isOwner,
  onPlayVideo,
  onOpenComments,
  onToggleSaveVideo,
  onToggleVisibility,
  onDeleteVideo,
  onEditPoster,
  onOpenSurah,
  onRemoveSurah,
  onRemoveAyah,
  onGoToVideos,
  onGoToQuran,
}) => {
  const isEmpty =
    savedVideos.length === 0 &&
    savedSurahNumbers.length === 0 &&
    savedAyahs.length === 0;

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-10">
      <div className="border-b border-stone-200 dark:border-stone-800 pb-6">
        <p className="text-xs text-stone-500 dark:text-stone-400 mb-1">
          مفضلتك الشخصية · محفوظة في متصفحك
        </p>
        <h1 className="font-editorial text-3xl sm:text-4xl font-bold text-stone-900 dark:text-stone-100">
          قائمتي المحفوظة
        </h1>
      </div>

      {isEmpty ? (
        <div className="bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-2xl p-10 text-center max-w-2xl mx-auto space-y-4">
          <Bookmark className="w-8 h-8 mx-auto text-[#0F4C3A] dark:text-[#86D1B1]" />
          <h2 className="font-editorial text-2xl font-bold text-stone-900 dark:text-stone-100">
            قائمتك فارغة حالياً
          </h2>
          <p className="text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
            يمكنك حفظ المقاطع المرئية المفضلة، أو السور والآيات القرآنية التي تود الرجوع إليها لاحقاً.
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onGoToVideos}
              className="px-4 py-2 rounded-lg text-sm font-medium text-white bg-[#0F4C3A] hover:bg-[#0B3B2D] transition-colors cursor-pointer"
            >
              تصفح المكتبة المرئية
            </button>
            <button
              type="button"
              onClick={onGoToQuran}
              className="px-4 py-2 rounded-lg text-sm font-medium border border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
            >
              فتح القرآن الكريم
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Saved Videos */}
          {savedVideos.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-lg font-semibold text-stone-900 dark:text-stone-100">
                <Film className="w-5 h-5 text-[#0F4C3A] dark:text-[#86D1B1]" />
                <h2>المقاطع المرئية المحفوظة</h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {savedVideos.map((video) => (
                  <VideoCard
                    key={video.id}
                    video={video}
                    isSaved={savedVideoIds.includes(video.id)}
                    isOwner={isOwner}
                    onPlay={onPlayVideo}
                    onOpenComments={onOpenComments}
                    onToggleSave={onToggleSaveVideo}
                    onToggleVisibility={onToggleVisibility}
                    onDeleteVideo={onDeleteVideo}
                    onEditPoster={onEditPoster}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Saved Surahs */}
          {savedSurahNumbers.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-lg font-semibold text-stone-900 dark:text-stone-100">
                <BookOpen className="w-5 h-5 text-[#0F4C3A] dark:text-[#86D1B1]" />
                <h2>السور المحفوظة</h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {savedSurahNumbers.map((num) => (
                  <div
                    key={num}
                    className="bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-xl p-4 flex items-center justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenSurah(num)}
                      className="text-right flex items-center gap-3 flex-1 cursor-pointer group"
                    >
                      <span className="w-9 h-9 rounded-lg bg-[#0F4C3A]/10 text-[#0F4C3A] dark:bg-[#86D1B1]/15 dark:text-[#86D1B1] flex items-center justify-center text-sm font-semibold tabular-nums">
                        {toArabicDigits(num)}
                      </span>
                      <div>
                        <p className="font-editorial text-lg font-bold text-stone-900 dark:text-stone-100 group-hover:text-[#0F4C3A] dark:group-hover:text-[#86D1B1]">
                          {getSurahName(num)}
                        </p>
                        <p className="text-xs text-stone-500">انقر للقراءة والاستماع</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveSurah(num)}
                      aria-label="إزالة السورة"
                      className="p-2 rounded-lg text-stone-400 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Saved Ayahs */}
          {savedAyahs.length > 0 && (
            <div className="space-y-4">
              <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                الآيات المحفوظة للتدبر
              </h2>
              <div className="space-y-3">
                {savedAyahs.map((item) => (
                  <div
                    key={`${item.surahNumber}-${item.ayahNumberInSurah}`}
                    className="bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-xl p-5 space-y-3"
                  >
                    <p className="font-quran text-2xl text-stone-900 dark:text-stone-100 leading-loose">
                      {item.ayahText}{' '}
                      <span className="text-[#8B6F3A] dark:text-[#D4B475] text-lg">
                        ﴿{toArabicDigits(item.ayahNumberInSurah)}﴾
                      </span>
                    </p>
                    <div className="pt-2 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between text-xs text-stone-500">
                      <span>
                        {item.surahName} · الآية {toArabicDigits(item.ayahNumberInSurah)}
                      </span>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => onOpenSurah(item.surahNumber)}
                          className="inline-flex items-center gap-1 text-[#0F4C3A] dark:text-[#86D1B1] font-medium hover:underline cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>فتح السورة</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveAyah(item)}
                          className="text-stone-400 hover:text-red-700 cursor-pointer"
                        >
                          حذف
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
};
