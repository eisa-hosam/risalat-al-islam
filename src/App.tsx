import React, { useEffect, useMemo, useState } from 'react';
import {
  BookHeart,
  BookOpen,
  Check,
  Clock,
  Compass,
  Copy,
  Film,
  Play,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  isOwnerUser,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from './firebase';
import { CURATED_VIDEOS, isSafeThumbnailUrl } from './data/videos';
import { RECITERS, toArabicDigits } from './data/quran';
import { CITY_PRESETS } from './data/arabCities';
import { getDailyInspiration } from './data/dailyInspiration';
import {
  calculatePrayerTimesForDate,
  formatCountdownArabic,
  getNextPrayerInfo,
  inferMethodForLocation,
  resolveTimeZoneForLocation,
} from './utils/prayerTimes';
import {
  IslamicVideo,
  NavSection,
  SavedAyahBookmark,
  SharedLocationCoords,
  VideoCategory,
  VideoSubmission,
} from './types';
import { Header } from './components/Header';
import { VideoCard } from './components/VideoCard';
import { VideoTheaterModal } from './components/VideoTheaterModal';
import { AddVideoModal, VideoFormPayload } from './components/AddVideoModal';
import { EditVideoModal, VideoUpdatePayload } from './components/EditVideoModal';
import { PosterEditModal } from './components/PosterEditModal';
import { QuranWorkspace } from './components/QuranWorkspace';
import { QiblaWorkspace } from './components/QiblaWorkspace';
import { PrayerTimesWorkspace } from './components/PrayerTimesWorkspace';
import { AzkarWorkspace } from './components/AzkarWorkspace';
import { SavedListSection } from './components/SavedListSection';
import { AdminDashboard } from './components/AdminDashboard';

const STORAGE_QIBLA_COORDS = 'risalat_qibla_coords_v1';

const STORAGE_SAVED_VIDEOS = 'risalat_saved_video_ids_v1';
const STORAGE_SAVED_SURAHS = 'risalat_saved_surahs_v1';
const STORAGE_SAVED_AYAHS = 'risalat_saved_ayahs_v1';
const STORAGE_THEME_DARK = 'risalat_theme_dark_v1';

const CATEGORIES: VideoCategory[] = [
  'الكل',
  'تلاوات مرئية',
  'نفحات إيمانية',
  'الصلاة على النبي ﷺ',
  'مقاطع مضافة',
];

const FEATURED_SURAHS = [
  { number: 1, name: 'سورة الفاتحة', meta: 'مكية · ٧ آيات' },
  { number: 2, name: 'سورة البقرة', meta: 'مدنية · ٢٨٦ آية' },
  { number: 18, name: 'سورة الكهف', meta: 'مكية · ١١٠ آيات' },
  { number: 36, name: 'سورة يس', meta: 'مكية · ٨٣ آية' },
  { number: 55, name: 'سورة الرحمن', meta: 'مدنية · ٧٨ آية' },
  { number: 67, name: 'سورة الملك', meta: 'مكية · ٣٠ آية' },
];

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('home');
  const [selectedSurahForQuran, setSelectedSurahForQuran] = useState<number>(1);
  const [azkarTab, setAzkarTab] = useState<'tasbih' | 'azkar'>('tasbih');
  const [copiedInspirationKey, setCopiedInspirationKey] = useState<'ayah' | 'hadith' | null>(null);

  // Shared user location across Prayer Times & Qibla
  const [userLocation, setUserLocation] = useState<SharedLocationCoords>(() => {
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

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_QIBLA_COORDS, JSON.stringify(userLocation));
    } catch {
      // ignore
    }
  }, [userLocation]);

  // Live 1-second home summary ticker for next prayer preview
  const [homeNowMs, setHomeNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    if (activeSection !== 'home') return;
    setHomeNowMs(Date.now());
    const id = window.setInterval(() => setHomeNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeSection]);

  const homeNextPrayer = useMemo(() => {
    const method = inferMethodForLocation(userLocation.cityId, userLocation.label);
    const tz = resolveTimeZoneForLocation(userLocation.cityId, userLocation.label);
    const today = calculatePrayerTimesForDate(
      new Date(homeNowMs),
      userLocation.lat,
      userLocation.lng,
      method,
      'shafii',
      tz
    );
    const tomorrow = calculatePrayerTimesForDate(
      new Date(homeNowMs + 86400000),
      userLocation.lat,
      userLocation.lng,
      method,
      'shafii',
      tz
    );
    const next = getNextPrayerInfo(homeNowMs, today, tomorrow);
    return {
      ...next,
      formattedTime: next.isTomorrow
        ? tomorrow.formattedTimes[next.key]
        : today.formattedTimes[next.key],
    };
  }, [homeNowMs, userLocation]);

  const dailyInspiration = useMemo(() => getDailyInspiration(new Date()), []);

  const handleCopyInspiration = async (kind: 'ayah' | 'hadith', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedInspirationKey(kind);
      window.setTimeout(() => setCopiedInspirationKey(null), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  // Firebase Auth state
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setAuthReady(true);
      if (user) {
        setAuthError('');
      }
    });
    return () => unsub();
  }, []);

  const isOwner = useMemo(() => isOwnerUser(currentUser), [currentUser]);

  // Firestore synced state
  const [firestoreVideos, setFirestoreVideos] = useState<IslamicVideo[]>([]);
  const [curatedOverrides, setCuratedOverrides] = useState<
    Record<
      string,
      { status: 'published' | 'hidden' | 'deleted'; thumbnail?: string }
    >
  >({});
  const [submissions, setSubmissions] = useState<VideoSubmission[]>([]);

  // Listen to /videos (all for owner, published-only for visitors)
  useEffect(() => {
    if (!authReady) return;
    const path = 'videos';
    const q = isOwner
      ? query(collection(db, path), orderBy('createdAt', 'desc'), limit(100))
      : query(
          collection(db, path),
          where('status', '==', 'published'),
          limit(100)
        );

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const rows: IslamicVideo[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data.title ?? ''),
            speaker: String(data.speaker ?? ''),
            category: data.category,
            duration: String(data.duration ?? '00:00'),
            description: String(data.description ?? ''),
            videoUrl: String(data.videoUrl ?? ''),
            sourceType: data.sourceType === 'youtube' ? 'youtube' : 'mp4',
            thumbnail:
              typeof data.thumbnail === 'string' && data.thumbnail.trim()
                ? data.thumbnail
                : undefined,
            patternVariant:
              typeof data.patternVariant === 'number' ? data.patternVariant : 1,
            addedAt: '',
            status: data.status === 'hidden' ? 'hidden' : 'published',
            isCustom: true,
          };
        });
        setFirestoreVideos(rows);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return () => unsub();
  }, [authReady, isOwner]);

  // Listen to /video_controls (owner hide/delete/poster overrides on built-in curated videos)
  useEffect(() => {
    const path = 'video_controls';
    const q = query(
      collection(db, path),
      where('status', 'in', ['published', 'hidden', 'deleted'])
    );
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const map: Record<
          string,
          { status: 'published' | 'hidden' | 'deleted'; thumbnail?: string }
        > = {};
        for (const d of snapshot.docs) {
          const data = d.data();
          const st = data.status;
          if (st === 'published' || st === 'hidden' || st === 'deleted') {
            map[d.id] = {
              status: st,
              thumbnail:
                typeof data.thumbnail === 'string' ? data.thumbnail : undefined,
            };
          }
        }
        setCuratedOverrides(map);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
    return () => unsub();
  }, []);

  // Listen to /video_submissions (all for owner, own submissions for signed-in visitors)
  useEffect(() => {
    if (!authReady || !currentUser || !currentUser.emailVerified) {
      setSubmissions([]);
      return;
    }
    const path = 'video_submissions';
    const q = isOwner
      ? query(collection(db, path), orderBy('createdAt', 'desc'), limit(100))
      : query(
          collection(db, path),
          where('submittedBy', '==', currentUser.uid),
          limit(100)
        );

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const rows: VideoSubmission[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data.title ?? ''),
            speaker: String(data.speaker ?? ''),
            category: data.category,
            duration: String(data.duration ?? '03:00'),
            description: String(data.description ?? ''),
            videoUrl: String(data.videoUrl ?? ''),
            sourceType: data.sourceType === 'youtube' ? 'youtube' : 'mp4',
            thumbnail:
              typeof data.thumbnail === 'string' && data.thumbnail.trim()
                ? data.thumbnail
                : undefined,
            status: data.status,
            submittedBy: String(data.submittedBy ?? ''),
            submitterName: String(data.submitterName ?? ''),
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          };
        });
        setSubmissions(rows);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return () => unsub();
  }, [authReady, currentUser, isOwner]);

  // Dark / Light mode synchronized with <html>
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_THEME_DARK) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(STORAGE_THEME_DARK, String(isDark));
    } catch {
      // ignore storage errors
    }
  }, [isDark]);

  // Saved bookmarks
  const [savedVideoIds, setSavedVideoIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_SAVED_VIDEOS);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [savedSurahNumbers, setSavedSurahNumbers] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_SAVED_SURAHS);
      return raw ? JSON.parse(raw) : [1, 18];
    } catch {
      return [1, 18];
    }
  });

  const [savedAyahs, setSavedAyahs] = useState<SavedAyahBookmark[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_SAVED_AYAHS);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SAVED_VIDEOS, JSON.stringify(savedVideoIds));
      localStorage.setItem(STORAGE_SAVED_SURAHS, JSON.stringify(savedSurahNumbers));
      localStorage.setItem(STORAGE_SAVED_AYAHS, JSON.stringify(savedAyahs));
    } catch {
      // ignore
    }
  }, [savedVideoIds, savedSurahNumbers, savedAyahs]);

  // Video filtering & theater state
  const [selectedCategory, setSelectedCategory] = useState<VideoCategory>('الكل');
  const [videoSearch, setVideoSearch] = useState('');
  const [activeTheaterVideo, setActiveTheaterVideo] = useState<IslamicVideo | null>(null);
  const [theaterFocusComments, setTheaterFocusComments] = useState(false);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [posterEditVideo, setPosterEditVideo] = useState<IslamicVideo | null>(null);
  const [editTargetVideo, setEditTargetVideo] = useState<IslamicVideo | null>(null);

  const openVideoTheater = (video: IslamicVideo, focusComments = false) => {
    setTheaterFocusComments(focusComments);
    setActiveTheaterVideo(video);
  };

  // Merge built-in curated videos (respecting owner overrides) + Firestore videos
  const allManagedVideos = useMemo(() => {
    const curatedActive: IslamicVideo[] = CURATED_VIDEOS.filter(
      (v) => curatedOverrides[v.id]?.status !== 'deleted'
    ).map((v) => {
      const override = curatedOverrides[v.id];
      const effectiveThumbnail =
        override?.thumbnail !== undefined
          ? override.thumbnail || undefined
          : v.thumbnail;
      return {
        ...v,
        thumbnail: effectiveThumbnail,
        isCurated: true,
        status: override?.status === 'hidden' ? 'hidden' : 'published',
      };
    });
    return [...firestoreVideos, ...curatedActive];
  }, [firestoreVideos, curatedOverrides]);

  // Public visitors see ONLY published videos; owner sees published + hidden
  const visibleVideos = useMemo(() => {
    if (isOwner) return allManagedVideos;
    return allManagedVideos.filter((v) => v.status !== 'hidden');
  }, [allManagedVideos, isOwner]);

  const filteredVideos = useMemo(() => {
    const q = videoSearch.trim().toLowerCase();
    return visibleVideos.filter((video) => {
      if (selectedCategory !== 'الكل' && video.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        video.title.toLowerCase().includes(q) ||
        video.speaker.toLowerCase().includes(q) ||
        video.description.toLowerCase().includes(q)
      );
    });
  }, [visibleVideos, selectedCategory, videoSearch]);

  const featuredLeadVideo =
    visibleVideos.find((v) => v.status !== 'hidden') ?? CURATED_VIDEOS[0];

  const heroThumbnail =
    isSafeThumbnailUrl(featuredLeadVideo.thumbnail) &&
    featuredLeadVideo.thumbnail
      ? featuredLeadVideo.thumbnail
      : '/src/assets/images/hero_islamic_architecture_1796363893440.jpg';

  const pendingCount = useMemo(
    () => submissions.filter((s) => s.status === 'pending').length,
    [submissions]
  );

  // Owner & Visitor Firestore mutations
  const handleSignIn = async () => {
    setAuthError('');
    try {
      await signInWithGoogle();
    } catch (error: unknown) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      let message = 'تعذر تسجيل الدخول عبر جوجل حالياً. حاول مرة أخرى.';
      if (code === 'auth/popup-blocked') {
        message =
          'قام المتصفح بحظر نافذة تسجيل الدخول. يرجى السماح بالنوافذ المنبثقة ثم المحاولة مرة أخرى.';
      } else if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      ) {
        message = 'تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.';
      } else if (code === 'auth/unauthorized-domain') {
        message = 'هذا النطاق غير مصرح له بتسجيل الدخول في إعدادات المشروع.';
      } else if (code === 'auth/network-request-failed') {
        message = 'تعذر الاتصال بخدمة تسجيل الدخول، تحقق من اتصالك بالإنترنت.';
      }
      setAuthError(message);
      throw new Error(message);
    }
  };

  const handleSignOut = async () => {
    setAuthError('');
    await signOutUser();
    if (activeSection === 'admin') {
      setActiveSection('home');
    }
  };

  const handleOwnerPublish = async (payload: VideoFormPayload) => {
    if (!currentUser || !isOwner) return;
    const id = `vid_${Date.now()}`;
    const path = `videos/${id}`;
    try {
      await setDoc(doc(db, 'videos', id), {
        title: payload.title,
        speaker: payload.speaker,
        category: payload.category,
        duration: payload.duration,
        description: payload.description,
        videoUrl: payload.videoUrl,
        sourceType: payload.sourceType,
        ...(payload.thumbnail ? { thumbnail: payload.thumbnail } : {}),
        status: payload.status ?? 'published',
        patternVariant: Math.floor(Math.random() * 4) + 1,
        createdBy: currentUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  };

  const handleVisitorSubmit = async (payload: VideoFormPayload) => {
    if (!currentUser) return;
    const id = `sub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const path = `video_submissions/${id}`;
    const submitterName = (
      currentUser.displayName ||
      currentUser.email ||
      'زائر'
    ).slice(0, 120);
    try {
      await setDoc(doc(db, 'video_submissions', id), {
        title: payload.title,
        speaker: payload.speaker,
        category: payload.category,
        duration: payload.duration,
        description: payload.description,
        videoUrl: payload.videoUrl,
        sourceType: payload.sourceType,
        ...(payload.thumbnail ? { thumbnail: payload.thumbnail } : {}),
        status: 'pending',
        submittedBy: currentUser.uid,
        submitterName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  };

  const handleApproveSubmission = async (submission: VideoSubmission) => {
    if (!currentUser || !isOwner) return;
    const newVideoId = `vid_${Date.now()}`;
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'videos', newVideoId), {
        title: submission.title,
        speaker: submission.speaker,
        category: submission.category,
        duration: submission.duration,
        description: submission.description,
        videoUrl: submission.videoUrl,
        sourceType: submission.sourceType,
        ...(submission.thumbnail ? { thumbnail: submission.thumbnail } : {}),
        status: 'published',
        patternVariant: Math.floor(Math.random() * 4) + 1,
        createdBy: currentUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'video_submissions', submission.id), {
        status: 'approved',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'videos_and_submissions');
    }
  };

  const handleRejectSubmission = async (submissionId: string) => {
    if (!currentUser || !isOwner) return;
    const path = `video_submissions/${submissionId}`;
    try {
      await updateDoc(doc(db, 'video_submissions', submissionId), {
        status: 'rejected',
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  };

  const handleDeleteSubmission = async (submissionId: string) => {
    if (!currentUser || !isOwner) return;
    const path = `video_submissions/${submissionId}`;
    try {
      await deleteDoc(doc(db, 'video_submissions', submissionId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  };

  const handleToggleVisibility = async (video: IslamicVideo) => {
    if (!currentUser || !isOwner) return;
    const nextStatus = video.status === 'hidden' ? 'published' : 'hidden';
    if (video.isCurated) {
      const path = `video_controls/${video.id}`;
      const existingOverride = curatedOverrides[video.id];
      try {
        await setDoc(doc(db, 'video_controls', video.id), {
          status: nextStatus,
          ...(existingOverride?.thumbnail !== undefined
            ? { thumbnail: existingOverride.thumbnail }
            : {}),
          updatedBy: currentUser.uid,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, path);
      }
    } else {
      const path = `videos/${video.id}`;
      try {
        await updateDoc(doc(db, 'videos', video.id), {
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    }
  };

  const handleSaveVideoPoster = async (
    video: IslamicVideo,
    newThumbnail: string
  ) => {
    if (!currentUser || !isOwner) return;
    const oldPoster = video.thumbnail;
    if (video.isCurated) {
      const path = `video_controls/${video.id}`;
      try {
        await setDoc(doc(db, 'video_controls', video.id), {
          status: video.status ?? 'published',
          thumbnail: newThumbnail,
          updatedBy: currentUser.uid,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, path);
      }
    } else {
      const path = `videos/${video.id}`;
      try {
        await updateDoc(doc(db, 'videos', video.id), {
          thumbnail: newThumbnail,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    }

    if (
      oldPoster &&
      oldPoster.startsWith('/api/posters/file/') &&
      oldPoster !== newThumbnail
    ) {
      const idToken = await currentUser.getIdToken();
      await fetch(oldPoster, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      }).catch(() => {});
    }
  };

  const handleUpdateVideo = async (
    video: IslamicVideo,
    payload: VideoUpdatePayload
  ) => {
    if (!currentUser || !isOwner || video.isCurated) return;
    const oldVideoUrl = video.videoUrl;
    const oldPoster = video.thumbnail;
    const path = `videos/${video.id}`;
    try {
      await updateDoc(doc(db, 'videos', video.id), {
        title: payload.title,
        speaker: payload.speaker,
        category: payload.category,
        duration: payload.duration,
        description: payload.description,
        videoUrl: payload.videoUrl,
        sourceType: payload.sourceType,
        thumbnail: payload.thumbnail,
        status: payload.status,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }

    if (activeTheaterVideo?.id === video.id) {
      setActiveTheaterVideo({
        ...video,
        ...payload,
        thumbnail: payload.thumbnail || undefined,
      });
    }

    const idToken = await currentUser.getIdToken().catch(() => null);
    if (idToken) {
      if (
        oldVideoUrl &&
        oldVideoUrl.startsWith('/api/videos/file/') &&
        oldVideoUrl !== payload.videoUrl
      ) {
        await fetch(oldVideoUrl, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${idToken}` },
        }).catch(() => {});
      }
      if (
        oldPoster &&
        oldPoster.startsWith('/api/posters/file/') &&
        oldPoster !== payload.thumbnail
      ) {
        await fetch(oldPoster, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${idToken}` },
        }).catch(() => {});
      }
    }
  };

  const handleDeleteVideo = async (video: IslamicVideo) => {
    if (!currentUser || !isOwner) return;
    if (video.isCurated) {
      const path = `video_controls/${video.id}`;
      try {
        await setDoc(doc(db, 'video_controls', video.id), {
          status: 'deleted',
          updatedBy: currentUser.uid,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, path);
      }
    } else {
      const path = `videos/${video.id}`;
      try {
        await deleteDoc(doc(db, 'videos', video.id));
        if (video.videoUrl.startsWith('/api/videos/file/')) {
          const idToken = await currentUser.getIdToken();
          await fetch(video.videoUrl, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${idToken}` },
          }).catch(() => {});
        }
        if (video.thumbnail?.startsWith('/api/posters/file/')) {
          const idToken = await currentUser.getIdToken();
          await fetch(video.thumbnail, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${idToken}` },
          }).catch(() => {});
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    }
    setSavedVideoIds((prev) => prev.filter((id) => id !== video.id));
    if (activeTheaterVideo?.id === video.id) {
      setActiveTheaterVideo(null);
    }
  };

  const handleToggleSaveVideo = (videoId: string) => {
    setSavedVideoIds((prev) =>
      prev.includes(videoId) ? prev.filter((id) => id !== videoId) : [videoId, ...prev]
    );
  };

  const handleToggleSaveSurah = (surahNumber: number) => {
    setSavedSurahNumbers((prev) =>
      prev.includes(surahNumber)
        ? prev.filter((n) => n !== surahNumber)
        : [...prev, surahNumber].sort((a, b) => a - b)
    );
  };

  const handleToggleSaveAyah = (bookmark: SavedAyahBookmark) => {
    setSavedAyahs((prev) => {
      const exists = prev.some(
        (b) =>
          b.surahNumber === bookmark.surahNumber &&
          b.ayahNumberInSurah === bookmark.ayahNumberInSurah
      );
      if (exists) {
        return prev.filter(
          (b) =>
            !(
              b.surahNumber === bookmark.surahNumber &&
              b.ayahNumberInSurah === bookmark.ayahNumberInSurah
            )
        );
      }
      return [bookmark, ...prev];
    });
  };

  const navigateToSection = (section: NavSection) => {
    setActiveSection(section);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openSurahInQuran = (surahNumber: number) => {
    setSelectedSurahForQuran(surahNumber);
    navigateToSection('quran');
  };

  const savedVideosList = useMemo(
    () => visibleVideos.filter((v) => savedVideoIds.includes(v.id)),
    [visibleVideos, savedVideoIds]
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#F9F8F4] text-[#1C1917] dark:bg-[#0D1210] dark:text-[#F2F0EA]">
      <Header
        activeSection={activeSection}
        isOwner={isOwner}
        pendingCount={pendingCount}
        onNavigate={navigateToSection}
        onOpenAddVideo={() => setIsAddModalOpen(true)}
      />

      <main className="flex-1">
        {activeSection === 'home' && (
          <>
            {/* Editorial Hero Section */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-12 sm:pt-14 sm:pb-16">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
                {/* Right Column (Editorial Narrative) */}
                <div className="lg:col-span-6 flex flex-col justify-between space-y-8">
                  <div className="space-y-5">
                    <p className="text-xs font-medium text-[#0F4C3A] dark:text-[#86D1B1] tracking-wide">
                      منصة رسالة الإسلام · الفيديوهات الإسلامية والقرآن الكريم
                    </p>
                    <h1 className="font-editorial text-4xl sm:text-5xl font-bold text-stone-900 dark:text-stone-50 leading-[1.2]">
                      رسالة الإسلام — منبر التلاوات الخاشعة والمعرفة النافعة
                    </h1>
                    <p className="text-base sm:text-lg text-stone-600 dark:text-stone-300 leading-relaxed max-w-2xl">
                      مساحة رقمية هادئة تجمع بين مكتبة الفيديوهات الإسلامية المختارة والمصحف الشريف كاملاً للقراءة والاستماع بأصوات كبار القراء، مع إشراف مباشر ومحتوى موثق بإذن الله.
                    </p>

                    <div className="pt-2 flex flex-wrap items-center gap-3.5">
                      <button
                        type="button"
                        onClick={() => navigateToSection('videos')}
                        className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold text-white bg-[#0F4C3A] hover:bg-[#0B3B2D] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Film className="w-4 h-4" />
                        <span>تصفح المكتبة المرئية</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => navigateToSection('quran')}
                        className="inline-flex items-center gap-2 px-5 py-3 rounded-lg text-sm font-semibold border border-stone-300 dark:border-stone-700 text-stone-800 dark:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <BookOpen className="w-4 h-4 text-[#0F4C3A] dark:text-[#86D1B1]" />
                        <span>فتح المصحف الشريف</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => navigateToSection('qibla')}
                        className="inline-flex items-center gap-1.5 px-3 py-3 text-sm font-semibold text-[#0F4C3A] dark:text-[#86D1B1] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Compass className="w-4 h-4" />
                        <span>اتجاه القبلة</span>
                      </button>
                    </div>
                  </div>

                  {/* Quranic Reflection Strip */}
                  <div className="border-y border-stone-200 dark:border-stone-800 py-4 space-y-1.5">
                    <p className="font-quran text-xl sm:text-2xl text-stone-800 dark:text-stone-200">
                      ﴿ إِنَّ هَٰذَا الْقُرْآنَ يَهْدِي لِلَّتِي هِيَ أَقْوَمُ ﴾
                    </p>
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      سورة الإسراء · الآية {toArabicDigits(9)}
                    </p>
                  </div>
                </div>

                {/* Left Column (Featured Video Anchor) */}
                <div className="lg:col-span-6 flex">
                  <div className="relative w-full min-h-[300px] lg:h-full rounded-2xl overflow-hidden border border-stone-200 dark:border-stone-800 bg-stone-900 group">
                    <img
                      src={heroThumbnail}
                      alt={featuredLeadVideo.title}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.src =
                          '/src/assets/images/hero_islamic_architecture_1796363893440.jpg';
                      }}
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/10 flex flex-col justify-between p-6 sm:p-8">
                      <div className="flex items-center justify-between text-xs text-white/85">
                        <span>المقطع المختار</span>
                        <span className="tabular-nums">{featuredLeadVideo.duration}</span>
                      </div>

                      <div className="space-y-3">
                        <p className="text-xs text-[#DFC388]">
                          {featuredLeadVideo.speaker} · {featuredLeadVideo.category}
                        </p>
                        <h2 className="font-editorial text-2xl sm:text-3xl font-bold text-white leading-snug">
                          {featuredLeadVideo.title}
                        </h2>
                        <button
                          type="button"
                          onClick={() => openVideoTheater(featuredLeadVideo)}
                          className="inline-flex items-center gap-2.5 px-5 py-2.5 rounded-lg bg-[#F9F8F4] text-[#0F4C3A] hover:bg-white text-sm font-semibold transition-colors cursor-pointer"
                        >
                          <Play className="w-4 h-4 fill-current" />
                          <span>تشغيل الفيديو الآن</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 4-Column Full-Width Strip Below Hero Split */}
              <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 border border-stone-200 dark:border-stone-800 rounded-xl bg-white dark:bg-[#141B18] divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-stone-200 dark:divide-stone-800">
                <div className="p-4 sm:p-5">
                  <p className="font-editorial text-2xl font-bold text-[#0F4C3A] dark:text-[#86D1B1] tabular-nums">
                    {toArabicDigits(114)} سورة
                  </p>
                  <p className="mt-1 text-xs text-stone-600 dark:text-stone-400">
                    المصحف المكتوب والتفسير الميسر
                  </p>
                </div>
                <div className="p-4 sm:p-5">
                  <p className="font-editorial text-2xl font-bold text-[#0F4C3A] dark:text-[#86D1B1] tabular-nums">
                    {toArabicDigits(RECITERS.length)} قارئاً وشيخاً
                  </p>
                  <p className="mt-1 text-xs text-stone-600 dark:text-stone-400">
                    المنشاوي والشعراوي والحصري والدوسري وغيرهم
                  </p>
                </div>
                <div className="p-4 sm:p-5">
                  <p className="font-editorial text-2xl font-bold text-[#0F4C3A] dark:text-[#86D1B1] tabular-nums">
                    {toArabicDigits(visibleVideos.length)} مقطعاً
                  </p>
                  <p className="mt-1 text-xs text-stone-600 dark:text-stone-400">
                    مشاهدة وتنزيل مباشر بجودة عالية
                  </p>
                </div>
                <div className="p-4 sm:p-5">
                  <p className="font-editorial text-2xl font-bold text-[#0F4C3A] dark:text-[#86D1B1]">
                    إشراف موثّق
                  </p>
                  <p className="mt-1 text-xs text-stone-600 dark:text-stone-400">
                    نشر حصري ومراجعة للمقترحات
                  </p>
                </div>
              </div>

              {/* Daily Worship Quick Strip: Prayer Countdown, Electronic Tasbih, Azkar */}
              <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-4">
                <button
                  type="button"
                  onClick={() => navigateToSection('prayer')}
                  className="text-right p-5 rounded-2xl bg-[#0F4C3A] text-white hover:bg-[#0B3B2D] transition-colors flex items-center justify-between gap-4 cursor-pointer"
                >
                  <div className="space-y-1 min-w-0">
                    <p className="text-xs text-[#DFC388] font-medium flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" />
                      <span>الصلاة القادمة · {homeNextPrayer.label}</span>
                    </p>
                    <p className="font-editorial text-2xl font-bold tabular-nums">
                      {homeNextPrayer.formattedTime}
                    </p>
                    <p className="text-xs text-white/80 truncate">
                      {userLocation.label}
                    </p>
                  </div>
                  <div dir="ltr" className="text-lg font-editorial font-bold tabular-nums shrink-0 text-[#F9F8F4]">
                    {formatCountdownArabic(homeNextPrayer.remainingMs)}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAzkarTab('tasbih');
                    navigateToSection('azkar');
                  }}
                  className="text-right p-5 rounded-2xl bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 hover:border-[#0F4C3A] dark:hover:border-[#86D1B1] transition-colors flex items-center justify-between gap-4 cursor-pointer group"
                >
                  <div className="space-y-1">
                    <p className="text-xs text-[#0F4C3A] dark:text-[#86D1B1] font-semibold">
                      عداد رقمي تفاعلي
                    </p>
                    <p className="font-editorial text-xl font-bold text-stone-900 dark:text-stone-100">
                      السبحة الإلكترونية
                    </p>
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      تسبيح وحفظ الدورات وأذكار مخصصة
                    </p>
                  </div>
                  <Sparkles className="w-6 h-6 text-[#0F4C3A] dark:text-[#86D1B1] shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAzkarTab('azkar');
                    navigateToSection('azkar');
                  }}
                  className="text-right p-5 rounded-2xl bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 hover:border-[#0F4C3A] dark:hover:border-[#86D1B1] transition-colors flex items-center justify-between gap-4 cursor-pointer group"
                >
                  <div className="space-y-1">
                    <p className="text-xs text-[#0F4C3A] dark:text-[#86D1B1] font-semibold">
                      حصن المسلم
                    </p>
                    <p className="font-editorial text-xl font-bold text-stone-900 dark:text-stone-100">
                      أذكار الصباح والمساء
                    </p>
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      أذكار بعد الصلاة والنوم مع عدّاد التكرار
                    </p>
                  </div>
                  <BookHeart className="w-6 h-6 text-[#0F4C3A] dark:text-[#86D1B1] shrink-0" />
                </button>
              </div>
            </section>

            {/* Daily Ayah & Hadith Card */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 border-t border-stone-200/80 dark:border-stone-800 space-y-6">
              <div>
                <p className="text-xs text-stone-500 dark:text-stone-400 mb-1">
                  نفحة قرآنية ونبوية متجددة كل يوم
                </p>
                <h2 className="font-editorial text-2xl sm:text-3xl font-bold text-stone-900 dark:text-stone-100">
                  آية وحديث اليوم
                </h2>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Ayah of the Day */}
                <div className="bg-[#FCF8EC] dark:bg-[#121916] border border-[#D4C39A] dark:border-[#3A3527] rounded-2xl p-6 sm:p-7 flex flex-col justify-between gap-5">
                  <div className="space-y-3">
                    <p className="text-xs font-semibold text-[#7A6132] dark:text-[#D4B475]">
                      آية اليوم · {dailyInspiration.surahName} (الآية{' '}
                      {toArabicDigits(dailyInspiration.ayahNumber)})
                    </p>
                    <p className="font-quran text-2xl sm:text-[26px] text-stone-900 dark:text-stone-100 leading-[2.1]">
                      ﴿ {dailyInspiration.ayahText} ﴾
                    </p>
                  </div>

                  <div className="pt-3 border-t border-[#D8C9A6] dark:border-[#343025] flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => openSurahInQuran(dailyInspiration.surahNumber)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F4C3A] dark:text-[#86D1B1] hover:underline cursor-pointer"
                    >
                      <BookOpen className="w-4 h-4" />
                      <span>قراءة {dailyInspiration.surahName} في المصحف</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        handleCopyInspiration(
                          'ayah',
                          `﴿ ${dailyInspiration.ayahText} ﴾ — ${dailyInspiration.surahName}`
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#C8B282] dark:border-[#5C4E32] text-xs font-medium text-[#5E4921] dark:text-[#DFC388] hover:bg-[#EFE6CE] dark:hover:bg-[#1D2621] cursor-pointer"
                    >
                      {copiedInspirationKey === 'ayah' ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>نسخ الآية</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Hadith of the Day */}
                <div className="bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-2xl p-6 sm:p-7 flex flex-col justify-between gap-5">
                  <div className="space-y-3">
                    <p className="text-xs font-semibold text-[#0F4C3A] dark:text-[#86D1B1]">
                      حديث اليوم · {dailyInspiration.hadithSource}
                    </p>
                    <p className="font-editorial text-xl sm:text-2xl font-bold text-stone-900 dark:text-stone-100 leading-relaxed">
                      «{dailyInspiration.hadithText}»
                    </p>
                  </div>

                  <div className="pt-3 border-t border-stone-200 dark:border-stone-800 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-stone-500 dark:text-stone-400">
                      {dailyInspiration.hadithNarrator}
                    </span>

                    <button
                      type="button"
                      onClick={() =>
                        handleCopyInspiration(
                          'hadith',
                          `«${dailyInspiration.hadithText}» — ${dailyInspiration.hadithSource}`
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                    >
                      {copiedInspirationKey === 'hadith' ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>نسخ الحديث</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* Featured Videos Section */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 border-t border-stone-200/80 dark:border-stone-800 space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-xs text-stone-500 dark:text-stone-400 mb-1">
                    مختارات مرئية للعرض والتنزيل المباشر
                  </p>
                  <h2 className="font-editorial text-2xl sm:text-3xl font-bold text-stone-900 dark:text-stone-100">
                    أحدث الفيديوهات الإسلامية
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigateToSection('videos')}
                  className="text-sm font-semibold text-[#0F4C3A] dark:text-[#86D1B1] hover:underline cursor-pointer"
                >
                  عرض جميع المقاطع ({toArabicDigits(visibleVideos.length)})
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {visibleVideos.slice(0, 6).map((video) => (
                  <VideoCard
                    key={video.id}
                    video={video}
                    isSaved={savedVideoIds.includes(video.id)}
                    isOwner={isOwner}
                    onPlay={(v) => openVideoTheater(v, false)}
                    onOpenComments={(v) => openVideoTheater(v, true)}
                    onToggleSave={handleToggleSaveVideo}
                    onToggleVisibility={handleToggleVisibility}
                    onDeleteVideo={handleDeleteVideo}
                    onEditPoster={setPosterEditVideo}
                  />
                ))}
              </div>
            </section>

            {/* Quick Quran Surahs Showcase */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 border-t border-stone-200/80 dark:border-stone-800 space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-xs text-stone-500 dark:text-stone-400 mb-1">
                    وصول سريع إلى السور المباركة
                  </p>
                  <h2 className="font-editorial text-2xl sm:text-3xl font-bold text-stone-900 dark:text-stone-100">
                    سور مختارة من القرآن الكريم
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigateToSection('quran')}
                  className="text-sm font-semibold text-[#0F4C3A] dark:text-[#86D1B1] hover:underline cursor-pointer"
                >
                  فتح المصحف كاملاً
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {FEATURED_SURAHS.map((surah) => (
                  <button
                    key={surah.number}
                    type="button"
                    onClick={() => openSurahInQuran(surah.number)}
                    className="text-right p-5 rounded-xl bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 hover:border-[#0F4C3A] dark:hover:border-[#86D1B1] transition-colors flex items-center justify-between gap-4 cursor-pointer group"
                  >
                    <div className="flex items-center gap-3.5">
                      <span className="w-10 h-10 rounded-lg bg-[#F2EFE8] dark:bg-stone-800 text-[#0F4C3A] dark:text-[#86D1B1] flex items-center justify-center text-sm font-bold tabular-nums">
                        {toArabicDigits(surah.number)}
                      </span>
                      <div>
                        <p className="font-editorial text-xl font-bold text-stone-900 dark:text-stone-100 group-hover:text-[#0F4C3A] dark:group-hover:text-[#86D1B1]">
                          {surah.name}
                        </p>
                        <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                          {surah.meta}
                        </p>
                      </div>
                    </div>
                    <BookOpen className="w-4 h-4 text-stone-400 group-hover:text-[#0F4C3A] dark:group-hover:text-[#86D1B1]" />
                  </button>
                ))}
              </div>
            </section>
          </>
        )}

        {activeSection === 'videos' && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 dark:border-stone-800 pb-6">
              <div>
                <p className="text-xs text-stone-500 dark:text-stone-400 mb-1">
                  عرض وتنزيل مباشر · {toArabicDigits(visibleVideos.length)} مقطعاً متاحاً
                </p>
                <h1 className="font-editorial text-3xl sm:text-4xl font-bold text-stone-900 dark:text-stone-100">
                  المكتبة المرئية الإسلامية
                </h1>
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-stone-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={videoSearch}
                  onChange={(e) => setVideoSearch(e.target.value)}
                  placeholder="ابحث بالعنوان أو اسم القارئ..."
                  className="w-full pr-9 pl-3 py-2.5 rounded-lg bg-white dark:bg-[#141B18] border border-stone-300 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
                />
              </div>
            </div>

            {/* Category Filter Segmented Control */}
            <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-stone-200/70 dark:bg-[#141B18] border border-stone-200/80 dark:border-stone-800 rounded-xl w-fit max-w-full">
              {CATEGORIES.map((category) => {
                const active = selectedCategory === category;
                return (
                  <button
                    key={category}
                    type="button"
                    onClick={() => setSelectedCategory(category)}
                    className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-[#0F4C3A] text-[#0F4C3A] dark:text-white shadow-sm'
                        : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
                    }`}
                  >
                    {category}
                  </button>
                );
              })}
            </div>

            {filteredVideos.length === 0 ? (
              <div className="bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-xl p-12 text-center space-y-3">
                <p className="font-editorial text-2xl font-bold text-stone-800 dark:text-stone-200">
                  لا توجد مقاطع مطابقة للبحث الحالي
                </p>
                <p className="text-sm text-stone-500">
                  يمكنك تغيير التصنيف أو اقتراح مقطع جديد لإدارة المنصة.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory('الكل');
                    setVideoSearch('');
                  }}
                  className="px-4 py-2 rounded-lg text-sm font-medium bg-[#0F4C3A] text-white cursor-pointer"
                >
                  عرض جميع المقاطع
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredVideos.map((video) => (
                  <VideoCard
                    key={video.id}
                    video={video}
                    isSaved={savedVideoIds.includes(video.id)}
                    isOwner={isOwner}
                    onPlay={(v) => openVideoTheater(v, false)}
                    onOpenComments={(v) => openVideoTheater(v, true)}
                    onToggleSave={handleToggleSaveVideo}
                    onToggleVisibility={handleToggleVisibility}
                    onDeleteVideo={handleDeleteVideo}
                    onEditPoster={setPosterEditVideo}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {activeSection === 'quran' && (
          <QuranWorkspace
            initialSurahNumber={selectedSurahForQuran}
            savedSurahNumbers={savedSurahNumbers}
            savedAyahs={savedAyahs}
            isDark={isDark}
            onToggleDark={() => setIsDark((d) => !d)}
            onToggleSaveSurah={handleToggleSaveSurah}
            onToggleSaveAyah={handleToggleSaveAyah}
          />
        )}

        {activeSection === 'prayer' && (
          <PrayerTimesWorkspace
            coords={userLocation}
            onChangeCoords={setUserLocation}
            onOpenQibla={() => navigateToSection('qibla')}
          />
        )}

        {activeSection === 'qibla' && (
          <QiblaWorkspace
            coords={userLocation}
            onChangeCoords={setUserLocation}
          />
        )}

        {activeSection === 'azkar' && (
          <AzkarWorkspace initialTab={azkarTab} />
        )}

        {activeSection === 'saved' && (
          <SavedListSection
            savedVideos={savedVideosList}
            savedVideoIds={savedVideoIds}
            savedSurahNumbers={savedSurahNumbers}
            savedAyahs={savedAyahs}
            isOwner={isOwner}
            onPlayVideo={(v) => openVideoTheater(v, false)}
            onOpenComments={(v) => openVideoTheater(v, true)}
            onToggleSaveVideo={handleToggleSaveVideo}
            onToggleVisibility={handleToggleVisibility}
            onDeleteVideo={handleDeleteVideo}
            onEditPoster={setPosterEditVideo}
            onOpenSurah={openSurahInQuran}
            onRemoveSurah={handleToggleSaveSurah}
            onRemoveAyah={handleToggleSaveAyah}
            onGoToVideos={() => navigateToSection('videos')}
            onGoToQuran={() => navigateToSection('quran')}
          />
        )}

        {activeSection === 'admin' && (
          <AdminDashboard
            currentUser={currentUser}
            isOwner={isOwner}
            authError={authError}
            submissions={submissions}
            allManagedVideos={allManagedVideos}
            onSignIn={() => {
              void handleSignIn().catch(() => {});
            }}
            onSignOut={handleSignOut}
            onOpenPublishModal={() => setIsAddModalOpen(true)}
            onPreviewVideo={setActiveTheaterVideo}
            onApproveSubmission={handleApproveSubmission}
            onRejectSubmission={handleRejectSubmission}
            onDeleteSubmission={handleDeleteSubmission}
            onToggleVisibility={handleToggleVisibility}
            onDeleteVideo={handleDeleteVideo}
            onEditPoster={setPosterEditVideo}
            onEditVideo={setEditTargetVideo}
          />
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-stone-200 dark:border-stone-800 bg-[#F4F2EC] dark:bg-[#0A0E0D] mt-14">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs sm:text-sm text-stone-600 dark:text-stone-400">
          <div className="flex items-center gap-3">
            <span className="font-editorial text-lg font-bold text-[#0F4C3A] dark:text-[#86D1B1]">
              رسالة الإسلام
            </span>
            <span aria-hidden="true">·</span>
            <span>منصة الفيديوهات الإسلامية وتلاوات القرآن الكريم</span>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => navigateToSection('videos')}
              className="hover:text-stone-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              المكتبة المرئية
            </button>
            <button
              type="button"
              onClick={() => navigateToSection('quran')}
              className="hover:text-stone-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              القرآن الكريم
            </button>
            <button
              type="button"
              onClick={() => navigateToSection('prayer')}
              className="hover:text-stone-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              مواقيت الصلاة
            </button>
            <button
              type="button"
              onClick={() => navigateToSection('qibla')}
              className="hover:text-stone-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              اتجاه القبلة
            </button>
            <button
              type="button"
              onClick={() => navigateToSection('azkar')}
              className="hover:text-stone-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              الأذكار والسبحة
            </button>
            <button
              type="button"
              onClick={() => navigateToSection('admin')}
              className="inline-flex items-center gap-1 hover:text-stone-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{isOwner ? 'لوحة الإدارة' : 'دخول المالك'}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              className="hover:text-stone-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              {isDark ? 'الوضع النهاري' : 'الوضع الليلي'}
            </button>
          </div>
        </div>
      </footer>

      {/* Modals */}
      <VideoTheaterModal
        video={activeTheaterVideo}
        relatedVideos={visibleVideos}
        savedVideoIds={savedVideoIds}
        currentUser={currentUser}
        isOwner={isOwner}
        focusComments={theaterFocusComments}
        onSignIn={handleSignIn}
        onClose={() => {
          setActiveTheaterVideo(null);
          setTheaterFocusComments(false);
        }}
        onSelectVideo={(v) => openVideoTheater(v, false)}
        onToggleSave={handleToggleSaveVideo}
        onEditVideo={setEditTargetVideo}
      />

      <AddVideoModal
        isOpen={isAddModalOpen}
        currentUser={currentUser}
        isOwner={isOwner}
        mySubmissions={submissions}
        onClose={() => setIsAddModalOpen(false)}
        onSignIn={handleSignIn}
        onOwnerPublish={handleOwnerPublish}
        onVisitorSubmit={handleVisitorSubmit}
      />

      <EditVideoModal
        video={editTargetVideo}
        getToken={() =>
          currentUser
            ? currentUser.getIdToken()
            : Promise.reject(new Error('يرجى تسجيل الدخول أولاً.'))
        }
        onClose={() => setEditTargetVideo(null)}
        onSave={handleUpdateVideo}
      />

      <PosterEditModal
        video={posterEditVideo}
        getToken={() =>
          currentUser
            ? currentUser.getIdToken()
            : Promise.reject(new Error('يرجى تسجيل الدخول أولاً.'))
        }
        onClose={() => setPosterEditVideo(null)}
        onSavePoster={handleSaveVideoPoster}
      />
    </div>
  );
}
