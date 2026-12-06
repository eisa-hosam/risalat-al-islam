import React, { useEffect, useState } from 'react';
import { Film, Link as LinkIcon, Loader2, Upload, X } from 'lucide-react';
import { IslamicVideo, VideoVisibilityStatus } from '../types';
import { extractYouTubeId, isSafeThumbnailUrl } from '../data/videos';
import { PosterPicker, uploadPosterFile } from './PosterPicker';
import { uploadVideoFileWithProgress } from '../utils/videoUpload';

export interface VideoUpdatePayload {
  title: string;
  speaker: string;
  category: IslamicVideo['category'];
  duration: string;
  description: string;
  videoUrl: string;
  sourceType: 'mp4' | 'youtube';
  thumbnail: string;
  status: VideoVisibilityStatus;
}

interface EditVideoModalProps {
  video: IslamicVideo | null;
  getToken: () => Promise<string>;
  onClose: () => void;
  onSave: (video: IslamicVideo, payload: VideoUpdatePayload) => Promise<void>;
}

type VideoReplaceMode = 'keep' | 'file' | 'url';

export const EditVideoModal: React.FC<EditVideoModalProps> = ({
  video,
  getToken,
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState('');
  const [speaker, setSpeaker] = useState('');
  const [category, setCategory] =
    useState<IslamicVideo['category']>('نفحات إيمانية');
  const [duration, setDuration] = useState('03:00');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<VideoVisibilityStatus>('published');
  const [replaceMode, setReplaceMode] = useState<VideoReplaceMode>('keep');
  const [videoUrl, setVideoUrl] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [posterFile, setPosterFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!video) return;
    setTitle(video.title);
    setSpeaker(video.speaker);
    setCategory(video.category);
    setDuration(video.duration);
    setDescription(video.description);
    setStatus(video.status === 'hidden' ? 'hidden' : 'published');
    setReplaceMode('keep');
    setVideoUrl(video.videoUrl);
    setSelectedFile(null);
    setUploadProgress(null);
    setThumbnailUrl(video.thumbnail ?? '');
    setPosterFile(null);
    setError('');
  }, [video]);

  if (!video) return null;

  const handleVideoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = [
      'video/mp4',
      'video/webm',
      'video/quicktime',
      'video/x-m4v',
    ];
    if (
      !allowed.includes(file.type) &&
      !/\.(mp4|webm|mov|m4v)$/i.test(file.name)
    ) {
      setError('يرجى اختيار ملف فيديو بصيغة MP4 أو WebM أو MOV.');
      return;
    }
    if (file.size > 200 * 1024 * 1024) {
      setError('حجم الفيديو يتجاوز الحد الأقصى المسموح به (200 ميجابايت).');
      return;
    }
    setSelectedFile(file);
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError('');

    const cleanTitle = title.trim();
    const cleanSpeaker = speaker.trim();
    const cleanDuration = duration.trim() || '03:00';
    const cleanDesc =
      description.trim() || 'مقطع إسلامي على منصة رسالة الإسلام.';

    if (cleanTitle.length < 2 || cleanTitle.length > 180) {
      setError('يجب أن يتراوح عنوان الفيديو بين ٢ و١٨٠ حرفاً.');
      return;
    }
    if (cleanSpeaker.length < 2 || cleanSpeaker.length > 120) {
      setError('يجب أن يتراوح اسم الشيخ أو القارئ بين ٢ و١٢٠ حرفاً.');
      return;
    }

    if (replaceMode === 'file' && !selectedFile) {
      setError('يرجى اختيار ملف الفيديو الجديد من جهازك.');
      return;
    }

    const cleanUrlInput = videoUrl.trim();
    if (
      replaceMode === 'url' &&
      (cleanUrlInput.length < 8 ||
        cleanUrlInput.length > 1000 ||
        (!cleanUrlInput.startsWith('https://') &&
          !cleanUrlInput.startsWith('http://')))
    ) {
      setError('يرجى إدخال رابط يوتيوب أو MP4 مباشر صحيح يبدأ بـ https://');
      return;
    }

    const trimmedThumb = thumbnailUrl.trim();
    if (!posterFile && trimmedThumb !== '' && !isSafeThumbnailUrl(trimmedThumb)) {
      setError('يرجى إدخال رابط صورة بوستر صحيح يبدأ بـ https://');
      return;
    }

    setSaving(true);
    try {
      let finalVideoUrl = video.videoUrl;
      let finalSourceType: 'mp4' | 'youtube' = video.sourceType;

      if (replaceMode === 'file' && selectedFile) {
        setUploadProgress(0);
        finalVideoUrl = await uploadVideoFileWithProgress(
          selectedFile,
          getToken,
          (pct) => setUploadProgress(pct)
        );
        finalSourceType = 'mp4';
      } else if (replaceMode === 'url') {
        finalVideoUrl = cleanUrlInput;
        finalSourceType = extractYouTubeId(cleanUrlInput) ? 'youtube' : 'mp4';
      }

      let finalThumbnail = trimmedThumb;
      if (posterFile) {
        finalThumbnail = await uploadPosterFile(posterFile, getToken);
      }

      await onSave(video, {
        title: cleanTitle,
        speaker: cleanSpeaker,
        category,
        duration: cleanDuration.slice(0, 20),
        description: cleanDesc.slice(0, 1200),
        videoUrl: finalVideoUrl,
        sourceType: finalSourceType,
        thumbnail: finalThumbnail,
        status,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'تعذر حفظ تعديلات الفيديو حالياً.'
      );
      setUploadProgress(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-video-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-[#F9F8F4] dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-2xl overflow-hidden shadow-xl my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Film className="w-5 h-5 text-[#0F4C3A] dark:text-[#86D1B1]" />
            <h2
              id="edit-video-title"
              className="font-editorial text-xl font-bold text-stone-900 dark:text-stone-100"
            >
              تعديل بيانات الفيديو والبوستر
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

        <form
          onSubmit={handleSubmit}
          className="p-6 space-y-4 max-h-[82vh] overflow-y-auto"
        >
          {error && (
            <div
              role="alert"
              className="px-4 py-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-800 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1.5">
              عنوان الفيديو
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-white dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1.5">
                الشيخ / القارئ
              </label>
              <input
                type="text"
                value={speaker}
                onChange={(e) => setSpeaker(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-white dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1.5">
                التصنيف
              </label>
              <select
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as IslamicVideo['category'])
                }
                className="w-full px-3.5 py-2.5 rounded-lg bg-white dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
              >
                <option value="نفحات إيمانية">نفحات إيمانية</option>
                <option value="تلاوات مرئية">تلاوات مرئية</option>
                <option value="الصلاة على النبي ﷺ">الصلاة على النبي ﷺ</option>
                <option value="مقاطع مضافة">مقاطع مضافة</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1.5">
                المدة
              </label>
              <input
                type="text"
                dir="ltr"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-white dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1.5">
              نبذة عن المقطع
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg bg-white dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
            />
          </div>

          {/* Replace video source */}
          <div className="space-y-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-white/60 dark:bg-[#0D1210]/60 p-3.5">
            <p className="text-sm font-medium text-stone-800 dark:text-stone-200">
              ملف أو رابط الفيديو
            </p>
            <div className="grid grid-cols-3 gap-1 p-1 bg-stone-200/70 dark:bg-stone-900 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setReplaceMode('keep')}
                className={`py-1.5 px-2 rounded-md font-medium cursor-pointer ${
                  replaceMode === 'keep'
                    ? 'bg-white dark:bg-[#1B2420] text-[#0F4C3A] dark:text-[#86D1B1] shadow-sm'
                    : 'text-stone-600 dark:text-stone-400'
                }`}
              >
                الإبقاء على الحالي
              </button>
              <button
                type="button"
                onClick={() => setReplaceMode('file')}
                className={`inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md font-medium cursor-pointer ${
                  replaceMode === 'file'
                    ? 'bg-white dark:bg-[#1B2420] text-[#0F4C3A] dark:text-[#86D1B1] shadow-sm'
                    : 'text-stone-600 dark:text-stone-400'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>إعادة رفع ملف</span>
              </button>
              <button
                type="button"
                onClick={() => setReplaceMode('url')}
                className={`inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md font-medium cursor-pointer ${
                  replaceMode === 'url'
                    ? 'bg-white dark:bg-[#1B2420] text-[#0F4C3A] dark:text-[#86D1B1] shadow-sm'
                    : 'text-stone-600 dark:text-stone-400'
                }`}
              >
                <LinkIcon className="w-3.5 h-3.5" />
                <span>تغيير الرابط</span>
              </button>
            </div>

            {replaceMode === 'file' && (
              <div>
                <label className="flex flex-col items-center justify-center px-4 py-4 rounded-lg border border-dashed border-stone-300 dark:border-stone-700 bg-white dark:bg-[#0D1210] hover:border-[#0F4C3A] cursor-pointer text-center">
                  <Upload className="w-5 h-5 text-[#0F4C3A] dark:text-[#86D1B1] mb-1" />
                  <span className="text-xs sm:text-sm font-medium text-stone-800 dark:text-stone-200">
                    {selectedFile
                      ? `${selectedFile.name} (${(
                          selectedFile.size /
                          (1024 * 1024)
                        ).toFixed(1)} ميجابايت)`
                      : 'اضغط لاختيار ملف الفيديو الجديد (MP4 / WebM / MOV)'}
                  </span>
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v"
                    onChange={handleVideoFileChange}
                    className="hidden"
                  />
                </label>

                {uploadProgress !== null && (
                  <div className="mt-2.5 space-y-1">
                    <div className="flex items-center justify-between text-xs text-stone-600 dark:text-stone-300">
                      <span>جاري رفع الفيديو...</span>
                      <span className="tabular-nums font-semibold">
                        {uploadProgress}%
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-stone-200 dark:bg-stone-800 overflow-hidden">
                      <div
                        className="h-full bg-[#0F4C3A] dark:bg-[#86D1B1] transition-all"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {replaceMode === 'url' && (
              <input
                type="url"
                dir="ltr"
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=... أو رابط MP4"
                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-xs sm:text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
              />
            )}
          </div>

          <PosterPicker
            value={thumbnailUrl}
            posterFile={posterFile}
            previewSpeaker={speaker || 'رسالة الإسلام'}
            previewCategory={category}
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
              <span>حفظ التعديلات</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
