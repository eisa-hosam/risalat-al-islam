import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  Download,
  Eye,
  EyeOff,
  ImagePlus,
  Loader2,
  MessageSquare,
  Play,
  Trash2,
} from 'lucide-react';
import { IslamicVideo } from '../types';
import { isSafeThumbnailUrl } from '../data/videos';
import { GeometricArt } from './GeometricArt';
import { downloadMediaFile, sanitizeFilename } from '../utils/download';

interface VideoCardProps {
  video: IslamicVideo;
  isSaved: boolean;
  isOwner?: boolean;
  onPlay: (video: IslamicVideo) => void;
  onOpenComments?: (video: IslamicVideo) => void;
  onToggleSave: (videoId: string) => void;
  onToggleVisibility?: (video: IslamicVideo) => void;
  onDeleteVideo?: (video: IslamicVideo) => void;
  onEditPoster?: (video: IslamicVideo) => void;
}

export const VideoCard: React.FC<VideoCardProps> = ({
  video,
  isSaved,
  isOwner = false,
  onPlay,
  onOpenComments,
  onToggleSave,
  onToggleVisibility,
  onDeleteVideo,
  onEditPoster,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadFailed, setDownloadFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [video.thumbnail]);

  const isHidden = video.status === 'hidden';
  const hasValidPoster = isSafeThumbnailUrl(video.thumbnail);

  const handleDownload = async () => {
    if (isDownloading || video.sourceType !== 'mp4') return;
    setDownloadFailed(false);
    setIsDownloading(true);
    try {
      const filename = `${sanitizeFilename(video.title)}_${sanitizeFilename(
        video.speaker
      )}.mp4`;
      await downloadMediaFile(video.videoUrl, filename);
    } catch {
      setDownloadFailed(true);
      setTimeout(() => setDownloadFailed(false), 3000);
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <article
      className={`group flex flex-col bg-white dark:bg-[#141B18] border rounded-xl overflow-hidden transition-transform duration-200 hover:-translate-y-0.5 ${
        isHidden
          ? 'border-amber-300 dark:border-amber-800/80 opacity-85'
          : 'border-stone-200/90 dark:border-stone-800'
      }`}
    >
      {/* Media Thumbnail */}
      <div className="relative aspect-video bg-stone-900 overflow-hidden">
        {hasValidPoster && video.thumbnail && !imgFailed ? (
          <img
            src={video.thumbnail}
            alt={video.title}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <GeometricArt
            variant={video.patternVariant ?? 1}
            title={video.speaker}
            subtitle={video.category}
            className="w-full h-full"
          />
        )}

        {/* Measured contrast scrim + Play trigger */}
        <button
          type="button"
          onClick={() => onPlay(video)}
          aria-label={`تشغيل ${video.title}`}
          className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
        >
          <span className="w-12 h-12 rounded-full bg-[#F9F8F4]/95 text-[#0F4C3A] flex items-center justify-center shadow-md transition-transform duration-150 group-hover:scale-105">
            <Play className="w-5 h-5 fill-current -mr-0.5" />
          </span>
        </button>

        {/* Clean Duration label bottom-left */}
        <span className="absolute bottom-2.5 left-3 text-xs font-medium text-white/95 bg-black/65 px-2 py-0.5 rounded tabular-nums pointer-events-none">
          {video.duration}
        </span>
      </div>

      {/* Content */}
      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-stone-400 mb-2">
            {isOwner && isHidden && (
              <>
                <span className="font-semibold text-amber-700 dark:text-amber-400">
                  مخفي عن الزوار
                </span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span className="truncate">{video.category}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate font-medium text-stone-700 dark:text-stone-300">
              {video.speaker}
            </span>
          </div>

          <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 leading-snug line-clamp-2">
            <button
              type="button"
              onClick={() => onPlay(video)}
              className="text-right hover:text-[#0F4C3A] dark:hover:text-[#86D1B1] transition-colors cursor-pointer"
            >
              {video.title}
            </button>
          </h3>

          <p className="mt-2 text-sm text-stone-600 dark:text-stone-400 line-clamp-2 leading-relaxed">
            {video.description}
          </p>
        </div>

        {/* Action row */}
        <div className="pt-3 border-t border-stone-100 dark:border-stone-800/80 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onPlay(video)}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0F4C3A] dark:text-[#86D1B1] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>مشاهدة</span>
          </button>

          <div className="flex items-center gap-1">
            {isOwner && onEditPoster && (
              <button
                type="button"
                onClick={() => onEditPoster(video)}
                title="تعيين أو تغيير البوستر"
                aria-label="تعيين أو تغيير البوستر"
                className="p-2 rounded-lg text-stone-500 hover:text-[#0F4C3A] hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
              >
                <ImagePlus className="w-4 h-4" />
              </button>
            )}

            {isOwner && onToggleVisibility && (
              <button
                type="button"
                onClick={() => onToggleVisibility(video)}
                title={isHidden ? 'إظهار الفيديو للزوار' : 'إخفاء الفيديو عن الزوار'}
                aria-label={isHidden ? 'إظهار الفيديو' : 'إخفاء الفيديو'}
                className="p-2 rounded-lg text-stone-500 hover:text-[#0F4C3A] hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
              >
                {isHidden ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              </button>
            )}

            {isOwner && onDeleteVideo && (
              <button
                type="button"
                onClick={() => onDeleteVideo(video)}
                aria-label="حذف الفيديو"
                title="حذف الفيديو نهائياً"
                className="p-2 rounded-lg text-stone-400 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}

            {video.sourceType === 'mp4' && (
              <button
                type="button"
                onClick={handleDownload}
                disabled={isDownloading}
                aria-label="تحميل الفيديو"
                title="تنزيل الفيديو على جهازك"
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  downloadFailed
                    ? 'text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40'
                    : 'text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800'
                }`}
              >
                {isDownloading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F4C3A]" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>
                  {downloadFailed
                    ? 'تعذر التنزيل'
                    : isDownloading
                      ? 'جاري التنزيل'
                      : 'تنزيل'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => (onOpenComments ? onOpenComments(video) : onPlay(video))}
              aria-label={`تعليقات ${video.title}`}
              title="عرض أو إضافة تعليق"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>تعليق</span>
            </button>

            <button
              type="button"
              onClick={() => onToggleSave(video.id)}
              aria-label={isSaved ? 'إزالة من قائمتي' : 'حفظ في قائمتي'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isSaved
                  ? 'bg-[#0F4C3A]/10 text-[#0F4C3A] dark:bg-[#86D1B1]/15 dark:text-[#86D1B1]'
                  : 'text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800'
              }`}
            >
              <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
              <span>{isSaved ? 'محفوظ' : 'حفظ'}</span>
            </button>
          </div>
        </div>
      </div>
    </article>
  );
};
