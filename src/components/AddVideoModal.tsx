import React, { useState } from 'react';
import {
  CheckCircle2,
  Film,
  Link as LinkIcon,
  Loader2,
  LogIn,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { IslamicVideo, VideoSubmission, VideoVisibilityStatus } from '../types';
import { extractYouTubeId, isSafeThumbnailUrl } from '../data/videos';
import { uploadVideoFileWithProgress } from '../utils/videoUpload';
import { PosterPicker, uploadPosterFile } from './PosterPicker';

export interface VideoFormPayload {
  title: string;
  speaker: string;
  category: IslamicVideo['category'];
  videoUrl: string;
  sourceType: 'mp4' | 'youtube';
  thumbnail?: string;
  duration: string;
  description: string;
  status?: VideoVisibilityStatus;
}

interface AddVideoModalProps {
  isOpen: boolean;
  currentUser: User | null;
  isOwner: boolean;
  mySubmissions: VideoSubmission[];
  onClose: () => void;
  onSignIn: () => Promise<void>;
  onOwnerPublish: (payload: VideoFormPayload) => Promise<void>;
  onVisitorSubmit: (payload: VideoFormPayload) => Promise<void>;
}

type SourceMode = 'file' | 'url';

function formatDurationFromSeconds(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec <= 0) return '03:00';
  const m = Math.floor(totalSec / 60);
  const s = Math.floor(totalSec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const AddVideoModal: React.FC<AddVideoModalProps> = ({
  isOpen,
  currentUser,
  isOwner,
  mySubmissions,
  onClose,
  onSignIn,
  onOwnerPublish,
  onVisitorSubmit,
}) => {
  const [sourceMode, setSourceMode] = useState<SourceMode>('file');
  const [title, setTitle] = useState('');
  const [speaker, setSpeaker] = useState('');
  const [category, setCategory] = useState<IslamicVideo['category']>('مقاطع مضافة');
  const [videoUrl, setVideoUrl] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [duration, setDuration] = useState('03:00');
  const [description, setDescription] = useState('');
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [posterFile, setPosterFile] = useState<File | null>(null);
  const [publishStatus, setPublishStatus] = useState<VideoVisibilityStatus>('published');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedNotice, setSubmittedNotice] = useState(false);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowedTypes = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'];
    if (!allowedTypes.includes(file.type) && !/\.(mp4|webm|mov|m4v)$/i.test(file.name)) {
      setError('يرجى اختيار ملف فيديو بصيغة MP4 أو WebM أو MOV.');
      return;
    }

    if (file.size > 200 * 1024 * 1024) {
      setError('حجم الفيديو يتجاوز الحد الأقصى المسموح به (200 ميجابايت).');
      return;
    }

    setSelectedFile(file);
    setError('');
    if (!title.trim()) {
      setTitle(file.name.replace(/\.[^/.]+$/, '').slice(0, 180));
    }

    // Auto-read video duration from file metadata
    const tempUrl = URL.createObjectURL(file);
    const tempVideo = document.createElement('video');
    tempVideo.preload = 'metadata';
    tempVideo.onloadedmetadata = () => {
      if (tempVideo.duration && Number.isFinite(tempVideo.duration)) {
        setDuration(formatDurationFromSeconds(tempVideo.duration));
      }
      URL.revokeObjectURL(tempUrl);
    };
    tempVideo.onerror = () => URL.revokeObjectURL(tempUrl);
    tempVideo.src = tempUrl;
  };

  const resetForm = () => {
    setTitle('');
    setSpeaker('');
    setVideoUrl('');
    setSelectedFile(null);
    setUploadProgress(null);
    setDescription('');
    setThumbnailUrl('');
    setPosterFile(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    setError('');
    setSubmittedNotice(false);

    const cleanTitle = title.trim();
    const cleanSpeaker = speaker.trim();
    const cleanDuration = duration.trim() || '03:00';
    const cleanDesc =
      description.trim() ||
      'مقطع إسلامي على منصة رسالة الإسلام.';

    if (cleanTitle.length < 2 || cleanTitle.length > 180) {
      setError('يجب أن يتراوح عنوان الفيديو بين ٢ و١٨٠ حرفاً.');
      return;
    }
    if (cleanSpeaker.length < 2 || cleanSpeaker.length > 120) {
      setError('يجب أن يتراوح اسم الشيخ أو القارئ أو المصمم بين ٢ و١٢٠ حرفاً.');
      return;
    }

    if (sourceMode === 'file' && !selectedFile) {
      setError('يرجى اختيار ملف الفيديو من جهازك.');
      return;
    }

    const cleanUrl = videoUrl.trim();
    if (sourceMode === 'url') {
      if (
        cleanUrl.length < 8 ||
        cleanUrl.length > 1000 ||
        (!cleanUrl.startsWith('https://') && !cleanUrl.startsWith('http://'))
      ) {
        setError('يرجى إدخال رابط يوتيوب أو رابط MP4 مباشر صحيح يبدأ بـ https://');
        return;
      }
    }

    const trimmedThumb = thumbnailUrl.trim();
    if (!posterFile && trimmedThumb !== '' && !isSafeThumbnailUrl(trimmedThumb)) {
      setError('يرجى إدخال رابط صورة بوستر صحيح يبدأ بـ https:// أو اختيار صورة من المنصة.');
      return;
    }

    setSubmitting(true);
    try {
      let finalUrl = cleanUrl;
      let sourceType: 'mp4' | 'youtube' = 'mp4';

      if (sourceMode === 'file' && selectedFile) {
        setUploadProgress(0);
        finalUrl = await uploadVideoFileWithProgress(
          selectedFile,
          () => currentUser.getIdToken(),
          (pct) => setUploadProgress(pct)
        );
        sourceType = 'mp4';
      } else {
        sourceType = extractYouTubeId(finalUrl) ? 'youtube' : 'mp4';
      }

      let finalThumbnail = trimmedThumb;
      if (posterFile) {
        finalThumbnail = await uploadPosterFile(posterFile, () =>
          currentUser.getIdToken()
        );
      }

      const payload: VideoFormPayload = {
        title: cleanTitle,
        speaker: cleanSpeaker,
        category,
        videoUrl: finalUrl,
        sourceType,
        ...(finalThumbnail ? { thumbnail: finalThumbnail } : {}),
        duration: cleanDuration.slice(0, 20),
        description: cleanDesc.slice(0, 1200),
        status: publishStatus,
      };

      if (isOwner) {
        await onOwnerPublish(payload);
        resetForm();
        onClose();
      } else {
        await onVisitorSubmit(payload);
        resetForm();
        setSubmittedNotice(true);
      }
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'تعذر إرسال الفيديو حالياً. يرجى المحاولة مجدداً.';
      setError(msg);
      setUploadProgress(null);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-video-title"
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
              id="add-video-title"
              className="font-editorial text-xl font-bold text-stone-900 dark:text-stone-100"
            >
              {isOwner ? 'نشر فيديو جديد على المنصة' : 'اقترح فيديو للعرض على المنصة'}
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

        <div className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          {!currentUser ? (
            <div className="py-6 text-center space-y-4">
              <ShieldCheck className="w-10 h-10 mx-auto text-[#0F4C3A] dark:text-[#86D1B1]" />
              <h3 className="font-editorial text-2xl font-bold text-stone-900 dark:text-stone-100">
                تسجيل الدخول أولاً
              </h3>
              <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed max-w-md mx-auto">
                حفاظاً على جودة المحتوى الإسلامي ومنع النشر العشوائي، يتطلب رفع أو اقتراح فيديو تسجيل الدخول بحساب جوجل. لا يُنشر أي مقترح إلا بعد موافقة إدارة المنصة.
              </p>
              <button
                type="button"
                onClick={async () => {
                  setError('');
                  try {
                    await onSignIn();
                  } catch (err) {
                    setError(
                      err instanceof Error && err.message
                        ? err.message
                        : 'تعذر إتمام تسجيل الدخول بحساب جوجل.'
                    );
                  }
                }}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#0F4C3A] hover:bg-[#0B3B2D] text-white text-sm font-semibold cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>المتابعة بحساب جوجل</span>
              </button>
              {error && (
                <p className="text-xs sm:text-sm text-red-700 dark:text-red-400">
                  {error}
                </p>
              )}
            </div>
          ) : (
            <>
              <div className="p-3.5 rounded-xl bg-[#F2EFE8] dark:bg-[#101614] border border-stone-200 dark:border-stone-800 text-xs text-stone-700 dark:text-stone-300 leading-relaxed">
                {isOwner ? (
                  <span>
                    أنت مسجل بصفتك <strong>مالك المنصة</strong>؛ يمكنك رفع فيديو من جهازك مباشرة أو إضافة رابط ونشره فوراً للزوار.
                  </span>
                ) : (
                  <span>
                    يتم إرسال الفيديو إلى <strong>قائمة المراجعة الخاصة بمالك المنصة</strong>، ولن يظهر للزوار إلا بعد الضغط على زر النشر والموافقة عليه.
                  </span>
                )}
              </div>

              {/* Source Mode Tabs: Upload from Device vs Link */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 dark:bg-stone-900 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setSourceMode('file');
                    setError('');
                  }}
                  className={`flex items-center justify-center gap-2 py-2 px-3 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                    sourceMode === 'file'
                      ? 'bg-white dark:bg-[#1B2420] text-[#0F4C3A] dark:text-[#86D1B1] shadow-sm'
                      : 'text-stone-600 dark:text-stone-400 hover:text-stone-900'
                  }`}
                >
                  <Upload className="w-4 h-4" />
                  <span>رفع فيديو من جهازي</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSourceMode('url');
                    setError('');
                  }}
                  className={`flex items-center justify-center gap-2 py-2 px-3 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                    sourceMode === 'url'
                      ? 'bg-white dark:bg-[#1B2420] text-[#0F4C3A] dark:text-[#86D1B1] shadow-sm'
                      : 'text-stone-600 dark:text-stone-400 hover:text-stone-900'
                  }`}
                >
                  <LinkIcon className="w-4 h-4" />
                  <span>رابط يوتيوب أو MP4</span>
                </button>
              </div>

              {submittedNotice && (
                <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-900 dark:text-emerald-200 flex items-start gap-2.5">
                  <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-[#0F4C3A] dark:text-[#86D1B1]" />
                  <div>
                    <p className="font-semibold">تم إرسال اقتراحك بنجاح</p>
                    <p className="text-xs mt-0.5 opacity-90">
                      سيظهر الفيديو على المنصة فور مراجعته والموافقة عليه من مالك الموقع.
                    </p>
                  </div>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="px-4 py-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-800 dark:text-red-300"
                >
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {sourceMode === 'file' ? (
                  <div>
                    <label className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1.5">
                      اختر ملف الفيديو من جهازك (MP4 / WebM / MOV)
                    </label>
                    <label className="flex flex-col items-center justify-center px-4 py-6 rounded-xl border border-dashed border-stone-300 dark:border-stone-700 bg-white dark:bg-[#0D1210] hover:border-[#0F4C3A] transition-colors cursor-pointer text-center">
                      <Upload className="w-6 h-6 text-[#0F4C3A] dark:text-[#86D1B1] mb-2" />
                      <span className="text-sm font-medium text-stone-800 dark:text-stone-200">
                        {selectedFile
                          ? `${selectedFile.name} (${(
                              selectedFile.size /
                              (1024 * 1024)
                            ).toFixed(1)} ميجابايت)`
                          : 'اضغط لاختيار ملف الفيديو المصمم من جهازك'}
                      </span>
                      <span className="mt-1 text-xs text-stone-500">
                        الحد الأقصى ٢٠٠ ميجابايت · يُرفع مباشرة على المنصة ليراه الجميع
                      </span>
                      <input
                        type="file"
                        accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v"
                        onChange={handleFileChange}
                        className="hidden"
                      />
                    </label>

                    {uploadProgress !== null && (
                      <div className="mt-3 space-y-1.5">
                        <div className="flex items-center justify-between text-xs text-stone-600 dark:text-stone-300">
                          <span>جاري رفع الفيديو إلى المنصة...</span>
                          <span className="tabular-nums font-semibold">
                            {uploadProgress}%
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-stone-200 dark:bg-stone-800 overflow-hidden">
                          <div
                            className="h-full bg-[#0F4C3A] dark:bg-[#86D1B1] transition-all duration-150"
                            style={{ width: `${uploadProgress}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div>
                    <label className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1.5">
                      رابط الفيديو (YouTube أو MP4 مباشر)
                    </label>
                    <input
                      type="url"
                      dir="ltr"
                      value={videoUrl}
                      onChange={(e) => setVideoUrl(e.target.value)}
                      placeholder="https://www.youtube.com/watch?v=..."
                      className="w-full px-3.5 py-2.5 rounded-lg bg-white dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
                    />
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
                    placeholder="مثال: تلاوة خاشعة من تصميمي — سورة مريم"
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
                      placeholder="مثال: الشيخ المنشاوي"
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
                      <option value="مقاطع مضافة">مقاطع مضافة</option>
                      <option value="تلاوات مرئية">تلاوات مرئية</option>
                      <option value="نفحات إيمانية">نفحات إيمانية</option>
                      <option value="الصلاة على النبي ﷺ">الصلاة على النبي ﷺ</option>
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
                      placeholder="03:00"
                      className="w-full px-3.5 py-2.5 rounded-lg bg-white dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
                    />
                  </div>
                </div>

                {isOwner && (
                  <div>
                    <label className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1.5">
                      حالة العرض
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setPublishStatus('published')}
                        className={`py-2 px-3 rounded-lg text-xs font-medium border cursor-pointer ${
                          publishStatus === 'published'
                            ? 'bg-[#0F4C3A] text-white border-[#0F4C3A]'
                            : 'bg-white dark:bg-[#0D1210] text-stone-700 dark:text-stone-300 border-stone-300 dark:border-stone-700'
                        }`}
                      >
                        عرض ونشر فوراً
                      </button>
                      <button
                        type="button"
                        onClick={() => setPublishStatus('hidden')}
                        className={`py-2 px-3 rounded-lg text-xs font-medium border cursor-pointer ${
                          publishStatus === 'hidden'
                            ? 'bg-[#0F4C3A] text-white border-[#0F4C3A]'
                            : 'bg-white dark:bg-[#0D1210] text-stone-700 dark:text-stone-300 border-stone-300 dark:border-stone-700'
                        }`}
                      >
                        حفظ مخفياً عن الزوار
                      </button>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1.5">
                    نبذة عن المقطع
                  </label>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="وصف مختصر لموضوع المقطع أو الآيات المتلوة..."
                    className="w-full px-3.5 py-2 rounded-lg bg-white dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
                  />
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
                    disabled={submitting}
                    onClick={onClose}
                    className="px-4 py-2 rounded-lg text-sm font-medium text-stone-700 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-800 transition-colors cursor-pointer"
                  >
                    إغلاق
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-medium text-white bg-[#0F4C3A] hover:bg-[#0B3B2D] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>
                      {isOwner
                        ? publishStatus === 'published'
                          ? 'رفع ونشر الفيديو'
                          : 'رفع وحفظ مخفياً'
                        : 'إرسال للمراجعة'}
                    </span>
                  </button>
                </div>
              </form>

              {!isOwner && mySubmissions.length > 0 && (
                <div className="pt-4 border-t border-stone-200 dark:border-stone-800 space-y-2.5">
                  <p className="text-xs font-semibold text-stone-600 dark:text-stone-400">
                    مقترحاتك السابقة وحالتها:
                  </p>
                  <div className="space-y-2">
                    {mySubmissions.slice(0, 5).map((sub) => (
                      <div
                        key={sub.id}
                        className="p-3 rounded-lg bg-white dark:bg-[#0D1210] border border-stone-200 dark:border-stone-800 flex items-center justify-between gap-3 text-xs"
                      >
                        <span className="font-medium text-stone-800 dark:text-stone-200 truncate">
                          {sub.title}
                        </span>
                        <span
                          className={`shrink-0 font-semibold ${
                            sub.status === 'approved'
                              ? 'text-[#0F4C3A] dark:text-[#86D1B1]'
                              : sub.status === 'rejected'
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {sub.status === 'approved'
                            ? 'تم النشر'
                            : sub.status === 'rejected'
                            ? 'مرفوض'
                            : 'بانتظار المراجعة'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
