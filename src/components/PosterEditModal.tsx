import React, { useEffect, useState } from 'react';
import { ImagePlus, Loader2, X } from 'lucide-react';
import { IslamicVideo } from '../types';
import { isSafeThumbnailUrl } from '../data/videos';
import { PosterPicker, uploadPosterFile } from './PosterPicker';

interface PosterEditModalProps {
  video: IslamicVideo | null;
  getToken: () => Promise<string>;
  onClose: () => void;
  onSavePoster: (video: IslamicVideo, newThumbnail: string) => Promise<void>;
}

export const PosterEditModal: React.FC<PosterEditModalProps> = ({
  video,
  getToken,
  onClose,
  onSavePoster,
}) => {
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [posterFile, setPosterFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (video) {
      setThumbnailUrl(video.thumbnail ?? '');
      setPosterFile(null);
      setError('');
    }
  }, [video]);

  if (!video) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError('');

    const trimmedUrl = thumbnailUrl.trim();
    if (!posterFile && trimmedUrl !== '' && !isSafeThumbnailUrl(trimmedUrl)) {
      setError('يرجى إدخال رابط صورة صحيح يبدأ بـ https:// أو اختيار صورة من المنصة.');
      return;
    }

    setSaving(true);
    try {
      let finalThumbnail = trimmedUrl;
      if (posterFile) {
        finalThumbnail = await uploadPosterFile(posterFile, getToken);
      }
      await onSavePoster(video, finalThumbnail);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'تعذر تحديث بوستر الفيديو حالياً.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="poster-edit-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[#F9F8F4] dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-2xl overflow-hidden shadow-xl my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <ImagePlus className="w-5 h-5 shrink-0 text-[#0F4C3A] dark:text-[#86D1B1]" />
            <h2
              id="poster-edit-title"
              className="font-editorial text-xl font-bold text-stone-900 dark:text-stone-100 truncate"
            >
              تعيين بوستر الفيديو
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق النافذة"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-stone-500 hover:bg-stone-200/70 dark:hover:bg-stone-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="text-xs sm:text-sm text-stone-600 dark:text-stone-300">
            <span className="font-semibold text-stone-900 dark:text-stone-100">
              {video.title}
            </span>
            <span className="mx-1.5">·</span>
            <span>{video.speaker}</span>
          </div>

          {error && (
            <div
              role="alert"
              className="px-4 py-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-800 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <PosterPicker
            value={thumbnailUrl}
            posterFile={posterFile}
            previewSpeaker={video.speaker}
            previewCategory={video.category}
            onChangeValue={setThumbnailUrl}
            onChangeFile={setPosterFile}
            onValidationError={setError}
          />

          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm font-medium text-stone-700 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-800 transition-colors cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-semibold text-white bg-[#0F4C3A] hover:bg-[#0B3B2D] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>حفظ البوستر</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
