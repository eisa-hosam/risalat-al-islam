import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  LogIn,
  MessageSquare,
  Pencil,
  Play,
  Send,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { IslamicVideo, VideoComment } from '../types';
import { getYouTubeEmbedUrl, isSafeThumbnailUrl } from '../data/videos';
import { toArabicDigits } from '../data/quran';
import { GeometricArt } from './GeometricArt';
import { downloadMediaFile, sanitizeFilename } from '../utils/download';

interface VideoTheaterModalProps {
  video: IslamicVideo | null;
  relatedVideos: IslamicVideo[];
  savedVideoIds: string[];
  currentUser: User | null;
  isOwner?: boolean;
  focusComments?: boolean;
  onSignIn: () => Promise<void>;
  onClose: () => void;
  onSelectVideo: (video: IslamicVideo) => void;
  onToggleSave: (videoId: string) => void;
  onEditVideo?: (video: IslamicVideo) => void;
}

const MAX_COMMENT_LENGTH = 800;

function formatCommentDate(ms: number): string {
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(ms));
  } catch {
    return '';
  }
}

export const VideoTheaterModal: React.FC<VideoTheaterModalProps> = ({
  video,
  relatedVideos,
  savedVideoIds,
  currentUser,
  isOwner = false,
  focusComments = false,
  onSignIn,
  onClose,
  onSelectVideo,
  onToggleSave,
  onEditVideo,
}) => {
  const [copied, setCopied] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [videoLoadError, setVideoLoadError] = useState(false);
  const [downloadError, setDownloadError] = useState('');

  // Comments state
  const [comments, setComments] = useState<VideoComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [commentError, setCommentError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  // Edit own comment state
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [busyCommentId, setBusyCommentId] = useState<string | null>(null);

  const commentsSectionRef = useRef<HTMLDivElement | null>(null);
  const commentInputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setDownloadProgress(null);
    setVideoLoadError(false);
    setDownloadError('');
    setCommentError('');
    setEditingCommentId(null);
    setEditingText('');
    if (!video) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [video, onClose]);

  // Scroll to comments when opened via the Comment button on a card
  useEffect(() => {
    if (!video || !focusComments) return;
    const timer = window.setTimeout(() => {
      commentsSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
      commentInputRef.current?.focus();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [video, focusComments]);

  // Subscribe to comments for the active video
  useEffect(() => {
    if (!video) {
      setComments([]);
      return;
    }

    setLoadingComments(true);
    const path = 'video_comments';
    const q = isOwner
      ? query(collection(db, path), where('videoId', '==', video.id), limit(100))
      : query(
          collection(db, path),
          where('videoId', '==', video.id),
          where('status', '==', 'visible'),
          limit(100)
        );

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const list: VideoComment[] = snapshot.docs.map((d) => {
          const data = d.data();
          let createdAtMs = Date.now();
          if (data.createdAt instanceof Timestamp) {
            createdAtMs = data.createdAt.toMillis();
          }
          return {
            id: d.id,
            videoId: String(data.videoId ?? video.id),
            text: String(data.text ?? ''),
            authorId: String(data.authorId ?? ''),
            authorName: String(data.authorName ?? 'زائر'),
            status: data.status === 'hidden' ? 'hidden' : 'visible',
            createdAtMs,
          };
        });
        list.sort((a, b) => b.createdAtMs - a.createdAtMs);
        setComments(list);
        setLoadingComments(false);
      },
      (error) => {
        setLoadingComments(false);
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return () => unsub();
  }, [video, isOwner]);

  if (!video) return null;

  const isSaved = savedVideoIds.includes(video.id);
  const youtubeEmbed =
    video.sourceType === 'youtube' ? getYouTubeEmbedUrl(video.videoUrl) : null;
  const safePoster = isSafeThumbnailUrl(video.thumbnail)
    ? video.thumbnail
    : undefined;

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(video.videoUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleDownload = async () => {
    if (downloadProgress !== null || video.sourceType !== 'mp4') return;
    setDownloadError('');
    setDownloadProgress(0);
    try {
      const filename = `${sanitizeFilename(video.title)}_${sanitizeFilename(
        video.speaker
      )}.mp4`;
      await downloadMediaFile(video.videoUrl, filename, (pct) => {
        setDownloadProgress(pct);
      });
    } catch {
      setDownloadError('تعذر تنزيل ملف الفيديو حالياً.');
    } finally {
      setTimeout(() => setDownloadProgress(null), 1200);
    }
  };

  const handleSignInClick = async () => {
    setCommentError('');
    setSigningIn(true);
    try {
      await onSignIn();
    } catch (err) {
      setCommentError(
        err instanceof Error && err.message
          ? err.message
          : 'تعذر تسجيل الدخول بحساب جوجل حالياً.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !currentUser.emailVerified || submittingComment) return;
    const cleanText = commentText.trim();
    if (cleanText.length < 1) {
      setCommentError('يرجى كتابة تعليقك قبل الإرسال.');
      return;
    }
    if (cleanText.length > MAX_COMMENT_LENGTH) {
      setCommentError(
        `الحد الأقصى للتعليق هو ${toArabicDigits(MAX_COMMENT_LENGTH)} حرفاً.`
      );
      return;
    }

    setCommentError('');
    setSubmittingComment(true);
    const commentId = `cmt_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 7)}`;
    const path = `video_comments/${commentId}`;
    const authorName = (
      currentUser.displayName ||
      currentUser.email?.split('@')[0] ||
      'زائر'
    ).slice(0, 120);

    try {
      await setDoc(doc(db, 'video_comments', commentId), {
        videoId: video.id,
        text: cleanText,
        authorId: currentUser.uid,
        authorName,
        status: 'visible',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCommentText('');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, path);
      } catch {
        setCommentError('تعذر نشر التعليق حالياً، يرجى المحاولة مرة أخرى.');
      }
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleSaveEditComment = async (comment: VideoComment) => {
    if (!currentUser || busyCommentId) return;
    const clean = editingText.trim();
    if (!clean || clean.length > MAX_COMMENT_LENGTH) {
      setCommentError('يرجى كتابة نص صحيح للتعليق.');
      return;
    }
    setCommentError('');
    setBusyCommentId(comment.id);
    const path = `video_comments/${comment.id}`;
    try {
      await updateDoc(doc(db, 'video_comments', comment.id), {
        text: clean,
        updatedAt: serverTimestamp(),
      });
      setEditingCommentId(null);
      setEditingText('');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, path);
      } catch {
        setCommentError('تعذر تعديل التعليق حالياً.');
      }
    } finally {
      setBusyCommentId(null);
    }
  };

  const handleToggleCommentVisibility = async (comment: VideoComment) => {
    if (!isOwner || busyCommentId) return;
    setBusyCommentId(comment.id);
    const path = `video_comments/${comment.id}`;
    const nextStatus = comment.status === 'hidden' ? 'visible' : 'hidden';
    try {
      await updateDoc(doc(db, 'video_comments', comment.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, path);
      } catch {
        setCommentError('تعذر تحديث حالة التعليق.');
      }
    } finally {
      setBusyCommentId(null);
    }
  };

  const handleDeleteComment = async (comment: VideoComment) => {
    if (busyCommentId) return;
    setBusyCommentId(comment.id);
    const path = `video_comments/${comment.id}`;
    try {
      await deleteDoc(doc(db, 'video_comments', comment.id));
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, path);
      } catch {
        setCommentError('تعذر حذف التعليق.');
      }
    } finally {
      setBusyCommentId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="theater-video-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl bg-[#F9F8F4] dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-2xl overflow-hidden shadow-2xl my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Theater Bar */}
        <div className="px-5 py-3.5 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400 truncate">
            <span>قاعة العرض المرئية</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-stone-700 dark:text-stone-200 truncate">
              {video.category}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق المشغل"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Main Grid: Player + Side Queue */}
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Video Stage & Comments */}
          <div className="lg:col-span-8 flex flex-col max-h-[82vh] overflow-y-auto">
            <div className="relative aspect-video bg-black shrink-0">
              {video.sourceType === 'youtube' && youtubeEmbed ? (
                <iframe
                  key={video.id}
                  src={youtubeEmbed}
                  title={video.title}
                  className="w-full h-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              ) : videoLoadError ? (
                <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-stone-950 text-stone-200 space-y-3">
                  <p className="font-editorial text-xl font-bold text-white">
                    تعذر تشغيل ملف الفيديو حالياً
                  </p>
                  <p className="text-xs sm:text-sm text-stone-400 max-w-md leading-relaxed">
                    {video.videoUrl.startsWith('/api/videos/file/')
                      ? 'يبدو أن ملف الفيديو المرفوع من الجهاز لم يعد موجوداً على الخادم. يمكن لمالك المنصة إعادة رفعه أو استبداله برابط.'
                      : 'يرجى التحقق من اتصال الإنترنت أو المحاولة مرة أخرى.'}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setVideoLoadError(false)}
                      className="px-4 py-2 rounded-lg bg-stone-800 hover:bg-stone-700 text-xs font-medium text-white cursor-pointer"
                    >
                      إعادة المحاولة
                    </button>
                    {isOwner && !video.isCurated && onEditVideo && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onEditVideo(video);
                        }}
                        className="px-4 py-2 rounded-lg bg-[#0F4C3A] hover:bg-[#0B3B2D] text-xs font-semibold text-white cursor-pointer"
                      >
                        تعديل الفيديو أو إعادة الرفع
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <video
                  key={`${video.id}-${video.videoUrl}`}
                  src={video.videoUrl}
                  poster={safePoster}
                  controls
                  autoPlay
                  playsInline
                  onError={() => setVideoLoadError(true)}
                  className="w-full h-full object-contain bg-black"
                >
                  متصفحك لا يدعم تشغيل الفيديو المباشر.
                </video>
              )}
            </div>

            {/* Video Details */}
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5 flex-1 min-w-[240px]">
                  <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
                    <span>{video.speaker}</span>
                    <span aria-hidden="true">·</span>
                    <span>{video.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{video.duration}</span>
                  </div>
                  <h2
                    id="theater-video-title"
                    className="font-editorial text-2xl sm:text-3xl font-bold text-stone-900 dark:text-stone-100 leading-snug"
                  >
                    {video.title}
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {video.sourceType === 'mp4' && (
                    <button
                      type="button"
                      onClick={handleDownload}
                      disabled={downloadProgress !== null}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-[#0F4C3A] hover:bg-[#0B3B2D] text-white disabled:opacity-70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {downloadProgress !== null ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span className="tabular-nums">
                            {downloadProgress > 0
                              ? `جاري التنزيل ${downloadProgress}%`
                              : 'جاري التنزيل...'}
                          </span>
                        </>
                      ) : (
                        <>
                          <Download className="w-4 h-4" />
                          <span>تنزيل الفيديو</span>
                        </>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onToggleSave(video.id)}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isSaved
                        ? 'bg-[#0F4C3A]/10 text-[#0F4C3A] border-[#0F4C3A] dark:bg-[#86D1B1]/15 dark:text-[#86D1B1]'
                        : 'border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800'
                    }`}
                  >
                    <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
                    <span>{isSaved ? 'محفوظ' : 'حفظ'}</span>
                  </button>

                  {!video.videoUrl.startsWith('blob:') && (
                    <button
                      type="button"
                      onClick={handleShare}
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium border border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {copied ? (
                        <>
                          <Check className="w-4 h-4 text-[#0F4C3A] dark:text-[#86D1B1]" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Share2 className="w-4 h-4" />
                          <span>نسخ الرابط</span>
                        </>
                      )}
                    </button>
                  )}

                  {video.sourceType === 'youtube' && (
                    <a
                      href={video.videoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium border border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0"
                    >
                      <ExternalLink className="w-4 h-4" />
                      <span>فتح</span>
                    </a>
                  )}
                </div>
              </div>

              <p className="text-sm sm:text-base text-stone-600 dark:text-stone-300 leading-relaxed max-w-3xl">
                {video.description}
              </p>

              {downloadError && (
                <p className="text-xs text-red-700 dark:text-red-400">
                  {downloadError}
                </p>
              )}

              {/* Comments Section */}
              <div
                ref={commentsSectionRef}
                className="pt-6 mt-4 border-t border-stone-200 dark:border-stone-800 space-y-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-editorial text-xl font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
                    <MessageSquare className="w-5 h-5 text-[#0F4C3A] dark:text-[#86D1B1]" />
                    <span>
                      التعليقات ({toArabicDigits(comments.length)})
                    </span>
                  </h3>
                </div>

                {commentError && (
                  <div
                    role="alert"
                    className="px-4 py-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs sm:text-sm text-red-800 dark:text-red-300"
                  >
                    {commentError}
                  </div>
                )}

                {/* Comment Composer */}
                {currentUser && currentUser.emailVerified ? (
                  <form onSubmit={handleSubmitComment} className="space-y-2.5">
                    <textarea
                      ref={commentInputRef}
                      rows={3}
                      maxLength={MAX_COMMENT_LENGTH}
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder="اكتب تعليقك أو تأملك حول هذا المقطع..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
                    />
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
                        {toArabicDigits(commentText.length)} /{' '}
                        {toArabicDigits(MAX_COMMENT_LENGTH)}
                      </span>
                      <button
                        type="submit"
                        disabled={submittingComment || !commentText.trim()}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold text-white bg-[#0F4C3A] hover:bg-[#0B3B2D] disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        {submittingComment ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                        <span>إرسال التعليق</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-[#F2EFE8] dark:bg-[#101614] border border-stone-200 dark:border-stone-800">
                    <p className="text-xs sm:text-sm text-stone-700 dark:text-stone-300">
                      سجّل الدخول بحساب جوجل لإضافة تعليقك على هذا الفيديو.
                    </p>
                    <button
                      type="button"
                      onClick={handleSignInClick}
                      disabled={signingIn}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold text-white bg-[#0F4C3A] hover:bg-[#0B3B2D] disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      {signingIn ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <LogIn className="w-4 h-4" />
                      )}
                      <span>دخول بحساب جوجل</span>
                    </button>
                  </div>
                )}

                {/* Comments List */}
                {loadingComments ? (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs text-stone-500">
                    <Loader2 className="w-4 h-4 animate-spin text-[#0F4C3A]" />
                    <span>جاري تحميل التعليقات...</span>
                  </div>
                ) : comments.length === 0 ? (
                  <p className="py-4 text-sm text-stone-500 dark:text-stone-400">
                    لا توجد تعليقات بعد. كن أول من يشارك تعليقاً نافعاً حول هذا المقطع.
                  </p>
                ) : (
                  <div className="divide-y divide-stone-200/80 dark:divide-stone-800">
                    {comments.map((comment) => {
                      const isAuthor = currentUser?.uid === comment.authorId;
                      const isEditing = editingCommentId === comment.id;
                      const isHidden = comment.status === 'hidden';
                      const isBusy = busyCommentId === comment.id;

                      return (
                        <div key={comment.id} className="py-4 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-semibold text-stone-900 dark:text-stone-100">
                                {comment.authorName}
                              </span>
                              <span aria-hidden="true" className="text-stone-400">
                                ·
                              </span>
                              <span className="text-stone-500 dark:text-stone-400 tabular-nums">
                                {formatCommentDate(comment.createdAtMs)}
                              </span>
                              {isOwner && isHidden && (
                                <>
                                  <span aria-hidden="true" className="text-stone-400">
                                    ·
                                  </span>
                                  <span className="font-semibold text-amber-700 dark:text-amber-400">
                                    مخفي عن الزوار
                                  </span>
                                </>
                              )}
                            </div>

                            {(isAuthor || isOwner) && !isEditing && (
                              <div className="flex items-center gap-1">
                                {isAuthor && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setEditingCommentId(comment.id);
                                      setEditingText(comment.text);
                                    }}
                                    title="تعديل تعليقي"
                                    className="p-1.5 rounded-md text-stone-500 hover:text-[#0F4C3A] hover:bg-stone-200/60 dark:hover:bg-stone-800 transition-colors cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                )}

                                {isOwner && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleToggleCommentVisibility(comment)
                                    }
                                    title={isHidden ? 'إظهار التعليق' : 'إخفاء التعليق'}
                                    className="p-1.5 rounded-md text-stone-500 hover:text-[#0F4C3A] hover:bg-stone-200/60 dark:hover:bg-stone-800 transition-colors cursor-pointer"
                                  >
                                    {isHidden ? (
                                      <Eye className="w-3.5 h-3.5" />
                                    ) : (
                                      <EyeOff className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                )}

                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleDeleteComment(comment)}
                                  title="حذف التعليق"
                                  className="p-1.5 rounded-md text-stone-400 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>

                          {isEditing ? (
                            <div className="space-y-2 pt-1">
                              <textarea
                                rows={2}
                                maxLength={MAX_COMMENT_LENGTH}
                                value={editingText}
                                onChange={(e) => setEditingText(e.target.value)}
                                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
                              />
                              <div className="flex items-center gap-2 justify-end">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => {
                                    setEditingCommentId(null);
                                    setEditingText('');
                                  }}
                                  className="px-3 py-1 rounded-md text-xs text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-800 cursor-pointer"
                                >
                                  إلغاء
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy || !editingText.trim()}
                                  onClick={() => void handleSaveEditComment(comment)}
                                  className="px-3 py-1 rounded-md text-xs font-semibold bg-[#0F4C3A] text-white hover:bg-[#0B3B2D] disabled:opacity-50 cursor-pointer"
                                >
                                  حفظ التعديل
                                </button>
                              </div>
                            </div>
                          ) : (
                            <p className="text-sm text-stone-800 dark:text-stone-200 leading-relaxed whitespace-pre-wrap break-words">
                              {comment.text}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Side Playlist Queue */}
          <aside className="lg:col-span-4 border-t lg:border-t-0 lg:border-r border-stone-200 dark:border-stone-800 bg-[#F2EFE8] dark:bg-[#101614] p-4 sm:p-5 flex flex-col max-h-[82vh]">
            <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100 pb-3 border-b border-stone-200 dark:border-stone-800">
              مقاطع مقترحة للمشاهدة
            </h3>
            <div className="mt-3 space-y-2.5 overflow-y-auto flex-1 pl-1">
              {relatedVideos
                .filter((item) => item.id !== video.id)
                .slice(0, 7)
                .map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectVideo(item)}
                    className="w-full text-right flex items-start gap-3 p-2 rounded-lg hover:bg-white dark:hover:bg-[#19221E] border border-transparent hover:border-stone-200 dark:hover:border-stone-700 transition-colors cursor-pointer group"
                  >
                    <div className="w-24 aspect-video rounded-md overflow-hidden bg-stone-800 shrink-0 relative">
                      {isSafeThumbnailUrl(item.thumbnail) && item.thumbnail ? (
                        <img
                          src={item.thumbnail}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <GeometricArt variant={item.patternVariant ?? 1} className="w-full h-full" />
                      )}
                      <span className="absolute inset-0 bg-black/30 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                        <Play className="w-4 h-4 text-white fill-current" />
                      </span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-stone-900 dark:text-stone-100 line-clamp-2 leading-snug">
                        {item.title}
                      </p>
                      <div className="mt-1 flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
                        <span className="truncate">{item.speaker}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums shrink-0">{item.duration}</span>
                      </div>
                    </div>
                  </button>
                ))}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
