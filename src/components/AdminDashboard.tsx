import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Film,
  ImagePlus,
  Loader2,
  LogIn,
  LogOut,
  Pencil,
  Play,
  Plus,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { IslamicVideo, VideoSubmission } from '../types';
import { toArabicDigits } from '../data/quran';
import { isSafeThumbnailUrl } from '../data/videos';
import { GeometricArt } from './GeometricArt';

interface AdminDashboardProps {
  currentUser: User | null;
  isOwner: boolean;
  authError?: string;
  submissions: VideoSubmission[];
  allManagedVideos: IslamicVideo[];
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenPublishModal: () => void;
  onPreviewVideo: (video: IslamicVideo) => void;
  onApproveSubmission: (submission: VideoSubmission) => Promise<void>;
  onRejectSubmission: (submissionId: string) => Promise<void>;
  onDeleteSubmission: (submissionId: string) => Promise<void>;
  onToggleVisibility: (video: IslamicVideo) => Promise<void>;
  onDeleteVideo: (video: IslamicVideo) => Promise<void>;
  onEditPoster: (video: IslamicVideo) => void;
  onEditVideo: (video: IslamicVideo) => void;
}

type AdminTab = 'pending' | 'library';

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  currentUser,
  isOwner,
  authError,
  submissions,
  allManagedVideos,
  onSignIn,
  onSignOut,
  onOpenPublishModal,
  onPreviewVideo,
  onApproveSubmission,
  onRejectSubmission,
  onDeleteSubmission,
  onToggleVisibility,
  onDeleteVideo,
  onEditPoster,
  onEditVideo,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('pending');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [downloadingSource, setDownloadingSource] = useState(false);
  const [exportError, setExportError] = useState('');
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});

  if (!isOwner) {
    return (
      <section className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-2xl p-8 sm:p-10 text-center space-y-5">
          <ShieldCheck className="w-10 h-10 mx-auto text-[#0F4C3A] dark:text-[#86D1B1]" />
          <h1 className="font-editorial text-3xl font-bold text-stone-900 dark:text-stone-100">
            لوحة تحكم مالك المنصة
          </h1>
          <p className="text-sm sm:text-base text-stone-600 dark:text-stone-300 leading-relaxed max-w-lg mx-auto">
            صلاحية نشر الفيديوهات والموافقة على مقترحات الزوار أو إخفائها وحذفها محصورة بحساب مالك منصة رسالة الإسلام فقط لحماية المحتوى.
          </p>

          {currentUser ? (
            <div className="space-y-4">
              <p className="text-xs text-red-700 dark:text-red-400">
                الحساب المسجل حالياً ({currentUser.email}) لا يملك صلاحيات الإدارة.
              </p>
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 text-sm font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>تسجيل الخروج والتبديل لحساب المالك</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#0F4C3A] hover:bg-[#0B3B2D] text-white text-sm font-semibold cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>دخول المالك بحساب جوجل</span>
              </button>
              {authError && (
                <p className="text-xs sm:text-sm text-red-700 dark:text-red-400">
                  {authError}
                </p>
              )}
            </div>
          )}
        </div>
      </section>
    );
  }

  const pendingSubmissions = submissions.filter((s) => s.status === 'pending');
  const reviewedSubmissions = submissions.filter((s) => s.status !== 'pending');

  const handleAction = async (id: string, fn: () => Promise<void>) => {
    setBusyId(id);
    try {
      await fn();
    } finally {
      setBusyId(null);
    }
  };

  const handleExportSource = async () => {
    if (!currentUser || downloadingSource) return;
    setExportError('');
    setDownloadingSource(true);
    try {
      const token = await currentUser.getIdToken();
      const response = await fetch('/api/admin/export-source', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(
          data?.error || 'تعذر تحميل حزمة الأكواد، يرجى المحاولة مرة أخرى.'
        );
      }
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = 'risalat-al-islam-source.zip';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'تعذر تحميل حزمة الأكواد، يرجى المحاولة مرة أخرى.'
      );
    } finally {
      setDownloadingSource(false);
    }
  };

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* Header */}
      <div className="space-y-3 border-b border-stone-200 dark:border-stone-800 pb-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs text-[#0F4C3A] dark:text-[#86D1B1] font-medium mb-1">
              تحكم المالك الحصري · {currentUser?.email}
            </p>
            <h1 className="font-editorial text-3xl sm:text-4xl font-bold text-stone-900 dark:text-stone-100">
              لوحة إدارة الفيديوهات
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenPublishModal}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F4C3A] hover:bg-[#0B3B2D] text-white text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>نشر فيديو جديد مباشرة</span>
            </button>
            <button
              type="button"
              disabled={downloadingSource}
              onClick={handleExportSource}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-[#0F4C3A]/35 dark:border-[#86D1B1]/35 bg-[#0F4C3A]/5 dark:bg-[#0F4C3A]/20 text-xs sm:text-sm font-medium text-[#0F4C3A] dark:text-[#86D1B1] hover:bg-[#0F4C3A]/10 dark:hover:bg-[#0F4C3A]/30 whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
            >
              {downloadingSource ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>
                {downloadingSource
                  ? 'جاري تجهيز الأكواد...'
                  : 'تحميل الأكواد (ZIP)'}
              </span>
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 text-xs sm:text-sm font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </div>

        {exportError && (
          <p className="text-xs sm:text-sm text-red-700 dark:text-red-400">
            {exportError}
          </p>
        )}
      </div>

      {/* Segmented Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-stone-200/70 dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-xl w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('pending')}
          className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'pending'
              ? 'bg-white dark:bg-[#0F4C3A] text-[#0F4C3A] dark:text-white shadow-sm'
              : 'text-stone-600 dark:text-stone-300 hover:text-stone-900'
          }`}
        >
          مقترحات الزوار للمراجعة ({toArabicDigits(pendingSubmissions.length)})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('library')}
          className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'library'
              ? 'bg-white dark:bg-[#0F4C3A] text-[#0F4C3A] dark:text-white shadow-sm'
              : 'text-stone-600 dark:text-stone-300 hover:text-stone-900'
          }`}
        >
          التحكم في جميع الفيديوهات ({toArabicDigits(allManagedVideos.length)})
        </button>
      </div>

      {activeTab === 'pending' ? (
        <div className="space-y-8">
          {/* Pending Queue */}
          {pendingSubmissions.length === 0 ? (
            <div className="bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-xl p-10 text-center space-y-2">
              <Film className="w-8 h-8 mx-auto text-stone-400" />
              <p className="font-editorial text-xl font-bold text-stone-800 dark:text-stone-200">
                لا توجد مقترحات بانتظار المراجعة حالياً
              </p>
              <p className="text-sm text-stone-500">
                عندما يقترح أي مستخدم فيديو لعرضه على المنصة سيظهر هنا لتراجعه وتنشره أو ترفضه.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {pendingSubmissions.map((sub) => {
                const isBusy = busyId === sub.id;
                return (
                  <div
                    key={sub.id}
                    className="bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5"
                  >
                    <div className="space-y-2 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
                        <span>مقترح من: {sub.submitterName}</span>
                        <span aria-hidden="true">·</span>
                        <span>{sub.speaker}</span>
                        <span aria-hidden="true">·</span>
                        <span>{sub.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{sub.duration}</span>
                      </div>
                      <h3 className="font-editorial text-xl font-bold text-stone-900 dark:text-stone-100">
                        {sub.title}
                      </h3>
                      <p className="text-sm text-stone-600 dark:text-stone-300 line-clamp-2">
                        {sub.description}
                      </p>
                      <p dir="ltr" className="text-xs text-stone-400 truncate text-right">
                        {sub.videoUrl}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onPreviewVideo({
                            id: sub.id,
                            title: sub.title,
                            speaker: sub.speaker,
                            category: sub.category,
                            duration: sub.duration,
                            description: sub.description,
                            videoUrl: sub.videoUrl,
                            sourceType: sub.sourceType,
                            thumbnail: sub.thumbnail,
                            addedAt: '',
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-stone-300 dark:border-stone-700 text-xs sm:text-sm font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                      >
                        <Play className="w-4 h-4" />
                        <span>معاينة</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleAction(sub.id, () => onApproveSubmission(sub))
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F4C3A] hover:bg-[#0B3B2D] text-white text-xs sm:text-sm font-semibold disabled:opacity-50 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>نشر على المنصة</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleAction(sub.id, () => onRejectSubmission(sub.id))
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs sm:text-sm font-medium disabled:opacity-50 cursor-pointer"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>رفض</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Reviewed History */}
          {reviewedSubmissions.length > 0 && (
            <div className="space-y-3 pt-4 border-t border-stone-200 dark:border-stone-800">
              <h2 className="text-sm font-semibold text-stone-600 dark:text-stone-400">
                سجل المقترحات المراجعة ({toArabicDigits(reviewedSubmissions.length)})
              </h2>
              <div className="divide-y divide-stone-200 dark:divide-stone-800 border border-stone-200 dark:border-stone-800 rounded-xl bg-white dark:bg-[#141B18]">
                {reviewedSubmissions.map((sub) => (
                  <div
                    key={sub.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-3 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-stone-900 dark:text-stone-100 truncate">
                        {sub.title}
                      </p>
                      <p className="text-xs text-stone-500">
                        {sub.submitterName} · {sub.speaker} ·{' '}
                        <span
                          className={
                            sub.status === 'approved'
                              ? 'text-[#0F4C3A] dark:text-[#86D1B1] font-medium'
                              : 'text-red-700 dark:text-red-400 font-medium'
                          }
                        >
                          {sub.status === 'approved' ? 'تمت الموافقة والنشر' : 'مرفوض'}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === sub.id}
                      onClick={() =>
                        handleAction(sub.id, () => onDeleteSubmission(sub.id))
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-stone-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>مسح السجل</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Library Control Tab: Show / Hide / Poster / Delete any video */
        <div className="divide-y divide-stone-200 dark:divide-stone-800 border border-stone-200 dark:border-stone-800 rounded-xl bg-white dark:bg-[#141B18]">
          {allManagedVideos.map((video) => {
            const isHidden = video.status === 'hidden';
            const isBusy = busyId === video.id;
            const hasPoster = isSafeThumbnailUrl(video.thumbnail);
            return (
              <div
                key={video.id}
                className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3.5 flex-1 min-w-0">
                  <div className="w-24 aspect-video rounded-lg overflow-hidden border border-stone-200 dark:border-stone-800 bg-stone-900 shrink-0 hidden sm:block">
                    {hasPoster && video.thumbnail && !failedThumbIds[video.id] ? (
                      <img
                        src={video.thumbnail}
                        alt={video.title}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedThumbIds((prev) => ({
                            ...prev,
                            [video.id]: true,
                          }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <GeometricArt
                        variant={video.patternVariant ?? 1}
                        className="w-full h-full"
                      />
                    )}
                  </div>

                  <div className="space-y-1 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
                      <span
                        className={`font-semibold ${
                          isHidden
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-[#0F4C3A] dark:text-[#86D1B1]'
                        }`}
                      >
                        {isHidden ? 'مخفي عن الزوار' : 'معروض للزوار'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{video.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{video.speaker}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{video.duration}</span>
                    </div>
                    <p className="font-editorial text-lg font-bold text-stone-900 dark:text-stone-100 truncate">
                      {video.title}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onPreviewVideo(video)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>تشغيل</span>
                  </button>

                  {!video.isCurated && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onEditVideo(video)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5 text-[#0F4C3A] dark:text-[#86D1B1]" />
                      <span>تعديل</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onEditPoster(video)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-[#0F4C3A] dark:text-[#86D1B1]" />
                    <span>تعديل البوستر</span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      handleAction(video.id, () => onToggleVisibility(video))
                    }
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer ${
                      isHidden
                        ? 'bg-[#0F4C3A] text-white border-[#0F4C3A] hover:bg-[#0B3B2D]'
                        : 'border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                    }`}
                  >
                    {isHidden ? (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>إظهار الفيديو</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>إخفاء الفيديو</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      handleAction(video.id, () => onDeleteVideo(video))
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
