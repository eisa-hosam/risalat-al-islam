import React, { useEffect, useMemo, useState } from 'react';
import {
  BookHeart,
  CheckCircle2,
  Plus,
  RotateCcw,
  Sparkles,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AzkarCategoryId } from '../types';
import { AZKAR_CATEGORIES, AZKAR_LIST, TASBIH_PRESETS } from '../data/azkar';
import { toArabicDigits } from '../data/quran';

type AzkarWorkspaceTab = 'tasbih' | 'azkar';

interface AzkarWorkspaceProps {
  initialTab?: AzkarWorkspaceTab;
}

const STORAGE_TASBIH_STATE = 'risalat_tasbih_state_v1';

interface StoredTasbihState {
  phraseId: string;
  customPhrase: string;
  target: number; // 0 = open/unlimited
  count: number;
  rounds: number;
  lifetimeTotal: number;
  soundEnabled: boolean;
}

function playSoftBeadClick(): void {
  if (typeof window === 'undefined') return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(640, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(320, ctx.currentTime + 0.045);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.055);
  } catch {
    // ignore Web Audio restriction
  }
}

export const AzkarWorkspace: React.FC<AzkarWorkspaceProps> = ({
  initialTab = 'tasbih',
}) => {
  const [activeTab, setActiveTab] = useState<AzkarWorkspaceTab>(initialTab);
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // --- Electronic Tasbih State ---
  const [tasbih, setTasbih] = useState<StoredTasbihState>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_TASBIH_STATE);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredTasbihState>;
        return {
          phraseId: parsed.phraseId || TASBIH_PRESETS[0].id,
          customPhrase: parsed.customPhrase || '',
          target: typeof parsed.target === 'number' ? parsed.target : 33,
          count: typeof parsed.count === 'number' ? parsed.count : 0,
          rounds: typeof parsed.rounds === 'number' ? parsed.rounds : 0,
          lifetimeTotal:
            typeof parsed.lifetimeTotal === 'number' ? parsed.lifetimeTotal : 0,
          soundEnabled: Boolean(parsed.soundEnabled),
        };
      }
    } catch {
      // ignore storage errors
    }
    return {
      phraseId: TASBIH_PRESETS[0].id,
      customPhrase: '',
      target: 33,
      count: 0,
      rounds: 0,
      lifetimeTotal: 0,
      soundEnabled: true,
    };
  });

  const [customInput, setCustomInput] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_TASBIH_STATE, JSON.stringify(tasbih));
    } catch {
      // ignore
    }
  }, [tasbih]);

  const activePhraseText = useMemo(() => {
    if (tasbih.phraseId === 'custom' && tasbih.customPhrase.trim()) {
      return tasbih.customPhrase.trim();
    }
    return (
      TASBIH_PRESETS.find((p) => p.id === tasbih.phraseId)?.text ??
      TASBIH_PRESETS[0].text
    );
  }, [tasbih.phraseId, tasbih.customPhrase]);

  const handleTasbihTap = () => {
    if (tasbih.soundEnabled) {
      playSoftBeadClick();
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(14);
    }

    setTasbih((prev) => {
      const nextLifetime = prev.lifetimeTotal + 1;
      if (prev.target > 0 && prev.count + 1 >= prev.target) {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate([25, 40, 25]);
        }
        return {
          ...prev,
          count: 0,
          rounds: prev.rounds + 1,
          lifetimeTotal: nextLifetime,
        };
      }
      return {
        ...prev,
        count: prev.count + 1,
        lifetimeTotal: nextLifetime,
      };
    });
  };

  const handleTasbihUndo = () => {
    setTasbih((prev) => {
      if (prev.count > 0) {
        return {
          ...prev,
          count: prev.count - 1,
          lifetimeTotal: Math.max(0, prev.lifetimeTotal - 1),
        };
      }
      if (prev.rounds > 0 && prev.target > 0) {
        return {
          ...prev,
          count: prev.target - 1,
          rounds: prev.rounds - 1,
          lifetimeTotal: Math.max(0, prev.lifetimeTotal - 1),
        };
      }
      return prev;
    });
  };

  const handleResetCurrent = () => {
    setTasbih((prev) => ({ ...prev, count: 0, rounds: 0 }));
  };

  const handleApplyCustomPhrase = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = customInput.trim();
    if (!cleaned) return;
    setTasbih((prev) => ({
      ...prev,
      phraseId: 'custom',
      customPhrase: cleaned,
      count: 0,
    }));
    setCustomInput('');
  };

  // Circular SVG ring math
  const ringRadius = 104;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringProgress =
    tasbih.target > 0
      ? Math.min(1, tasbih.count / tasbih.target)
      : (tasbih.count % 100) / 100;
  const ringDashOffset = ringCircumference * (1 - ringProgress);

  // --- Hisn Al-Muslim Azkar State ---
  const [selectedCategory, setSelectedCategory] =
    useState<AzkarCategoryId>('morning');
  const [remainingCounts, setRemainingCounts] = useState<Record<string, number>>(
    () => {
      const map: Record<string, number> = {};
      for (const item of AZKAR_LIST) {
        map[item.id] = item.repeat;
      }
      return map;
    }
  );

  const categoryItems = useMemo(
    () => AZKAR_LIST.filter((item) => item.category === selectedCategory),
    [selectedCategory]
  );

  const completedInCategory = useMemo(
    () =>
      categoryItems.filter((item) => (remainingCounts[item.id] ?? item.repeat) === 0)
        .length,
    [categoryItems, remainingCounts]
  );

  const handleDecrementZikr = (id: string) => {
    if (tasbih.soundEnabled) {
      playSoftBeadClick();
    }
    setRemainingCounts((prev) => {
      const current = prev[id] ?? 0;
      if (current <= 0) return prev;
      return { ...prev, [id]: current - 1 };
    });
  };

  const handleResetCategoryAzkar = () => {
    setRemainingCounts((prev) => {
      const next = { ...prev };
      for (const item of categoryItems) {
        next[item.id] = item.repeat;
      }
      return next;
    });
  };

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* Header + Mode Switch */}
      <div className="border-b border-stone-200 dark:border-stone-800 pb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-stone-500 dark:text-stone-400 mb-1">
            ألا بذكر الله تطمئن القلوب · تسبيح وعداد تفاعلي وأذكار مأثورة
          </p>
          <h1 className="font-editorial text-3xl sm:text-4xl font-bold text-stone-900 dark:text-stone-100">
            الأذكار والسبحة الإلكترونية
          </h1>
        </div>

        <div className="inline-flex items-center p-1 rounded-xl bg-stone-200/70 dark:bg-[#141B18] border border-stone-200 dark:border-stone-800">
          <button
            type="button"
            onClick={() => setActiveTab('tasbih')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'tasbih'
                ? 'bg-white dark:bg-[#0F4C3A] text-[#0F4C3A] dark:text-white shadow-sm'
                : 'text-stone-600 dark:text-stone-300 hover:text-stone-900'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>السبحة الإلكترونية</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('azkar')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'azkar'
                ? 'bg-white dark:bg-[#0F4C3A] text-[#0F4C3A] dark:text-white shadow-sm'
                : 'text-stone-600 dark:text-stone-300 hover:text-stone-900'
            }`}
          >
            <BookHeart className="w-4 h-4" />
            <span>حصن المسلم والأذكار</span>
          </button>
        </div>
      </div>

      {activeTab === 'tasbih' ? (
        /* ELECTRONIC TASBIH WORKSPACE */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Interactive Ring Counter (7 cols) */}
          <div className="lg:col-span-7 bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-2xl p-6 sm:p-8 flex flex-col items-center space-y-6">
            {/* Active Dhikr Display */}
            <div className="text-center space-y-1.5 max-w-md">
              <p className="text-xs text-stone-500 dark:text-stone-400">
                الذِّكر المختار حالياً
              </p>
              <h2 className="font-quran text-2xl sm:text-3xl font-bold text-[#0F4C3A] dark:text-[#86D1B1] leading-relaxed">
                {activePhraseText}
              </h2>
            </div>

            {/* Interactive SVG Circular Ring Tap Button */}
            <button
              type="button"
              onClick={handleTasbihTap}
              aria-label={`تسبيح: ${activePhraseText}، العدد الحالي ${tasbih.count}`}
              className="relative w-64 h-64 sm:w-72 sm:h-72 rounded-full flex items-center justify-center group focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#0F4C3A]/30 cursor-pointer select-none active:scale-[0.98] transition-transform"
            >
              <svg
                viewBox="0 0 240 240"
                className="w-full h-full -rotate-90"
                aria-hidden="true"
              >
                {/* Background Track */}
                <circle
                  cx="120"
                  cy="120"
                  r={ringRadius}
                  fill="none"
                  className="stroke-stone-200 dark:stroke-stone-800"
                  strokeWidth="12"
                />
                {/* Progress Ring */}
                <circle
                  cx="120"
                  cy="120"
                  r={ringRadius}
                  fill="none"
                  stroke="#0F4C3A"
                  className="dark:stroke-[#86D1B1] transition-all duration-150"
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringDashOffset}
                />
              </svg>

              {/* Center Counter */}
              <div className="absolute inset-4 rounded-full bg-[#F9F8F4] dark:bg-[#0D1210] border border-stone-200/80 dark:border-stone-800 flex flex-col items-center justify-center space-y-1.5 shadow-inner group-hover:border-[#0F4C3A]/50 transition-colors">
                <span className="font-editorial text-5xl sm:text-6xl font-bold text-stone-900 dark:text-stone-100 tabular-nums">
                  {toArabicDigits(tasbih.count)}
                </span>
                <span className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
                  {tasbih.target > 0
                    ? `من ${toArabicDigits(tasbih.target)}`
                    : 'عدّ مفتوح'}
                </span>
                <span className="mt-1 px-3 py-1 rounded-md bg-[#0F4C3A]/10 dark:bg-[#86D1B1]/15 text-[11px] font-semibold text-[#0F4C3A] dark:text-[#86D1B1]">
                  اضغط للتسبيح
                </span>
              </div>
            </button>

            {/* Quick Action Strip */}
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={handleTasbihUndo}
                disabled={tasbih.count === 0 && tasbih.rounds === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-stone-300 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-40 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>تراجع خطوة</span>
              </button>

              <button
                type="button"
                onClick={handleResetCurrent}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-stone-300 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>تصفير الدورة</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setTasbih((prev) => ({
                    ...prev,
                    soundEnabled: !prev.soundEnabled,
                  }))
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-stone-300 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
              >
                {tasbih.soundEnabled ? (
                  <>
                    <Volume2 className="w-3.5 h-3.5 text-[#0F4C3A] dark:text-[#86D1B1]" />
                    <span>الصوت: يعمل</span>
                  </>
                ) : (
                  <>
                    <VolumeX className="w-3.5 h-3.5" />
                    <span>الصوت: صامت</span>
                  </>
                )}
              </button>
            </div>

            {/* Summary Totals */}
            <div className="w-full grid grid-cols-2 gap-3 pt-4 border-t border-stone-200 dark:border-stone-800 text-center">
              <div className="p-3 rounded-xl bg-[#F9F8F4] dark:bg-[#0D1210]">
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  الدورات المكتملة
                </p>
                <p className="mt-1 font-editorial text-2xl font-bold text-[#0F4C3A] dark:text-[#86D1B1] tabular-nums">
                  {toArabicDigits(tasbih.rounds)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#F9F8F4] dark:bg-[#0D1210]">
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  إجمالي تسبيحاتك المحفوظة
                </p>
                <p className="mt-1 font-editorial text-2xl font-bold text-stone-900 dark:text-stone-100 tabular-nums">
                  {toArabicDigits(tasbih.lifetimeTotal)}
                </p>
              </div>
            </div>
          </div>

          {/* Right Configuration Panel (5 cols) */}
          <div className="lg:col-span-5 space-y-6">
            {/* Target Step Selector */}
            <div className="bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-2xl p-6 space-y-3">
              <h2 className="font-editorial text-xl font-bold text-stone-900 dark:text-stone-100">
                هدف الدورة الواحدة
              </h2>
              <div className="grid grid-cols-4 gap-2">
                {[
                  { value: 33, label: '٣٣' },
                  { value: 99, label: '٩٩' },
                  { value: 100, label: '١٠٠' },
                  { value: 0, label: 'مفتوح' },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      setTasbih((prev) => ({
                        ...prev,
                        target: opt.value,
                        count:
                          opt.value > 0 && prev.count >= opt.value
                            ? 0
                            : prev.count,
                      }))
                    }
                    className={`py-2 px-3 rounded-lg text-sm font-semibold border transition-colors cursor-pointer ${
                      tasbih.target === opt.value
                        ? 'bg-[#0F4C3A] text-white border-[#0F4C3A]'
                        : 'bg-[#F9F8F4] dark:bg-[#0D1210] border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Dhikr Presets & Custom Phrase */}
            <div className="bg-white dark:bg-[#141B18] border border-stone-200 dark:border-stone-800 rounded-2xl p-6 space-y-4">
              <h2 className="font-editorial text-xl font-bold text-stone-900 dark:text-stone-100">
                اختر صيغة الذكر
              </h2>

              <div className="space-y-2">
                {TASBIH_PRESETS.map((preset) => {
                  const active = tasbih.phraseId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        setTasbih((prev) => ({
                          ...prev,
                          phraseId: preset.id,
                          target: preset.defaultTarget,
                          count: 0,
                        }))
                      }
                      className={`w-full text-right px-3.5 py-2.5 rounded-xl border text-sm font-medium transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                        active
                          ? 'bg-[#0F4C3A] text-white border-[#0F4C3A]'
                          : 'bg-[#F9F8F4] dark:bg-[#0D1210] border-stone-200 dark:border-stone-800 text-stone-800 dark:text-stone-200 hover:border-[#0F4C3A]'
                      }`}
                    >
                      <span className="font-quran text-base">{preset.text}</span>
                      <span
                        className={`text-xs tabular-nums shrink-0 ${
                          active ? 'text-[#DFC388]' : 'text-stone-500'
                        }`}
                      >
                        {toArabicDigits(preset.defaultTarget)}
                      </span>
                    </button>
                  );
                })}
              </div>

              <form
                onSubmit={handleApplyCustomPhrase}
                className="pt-3 border-t border-stone-200 dark:border-stone-800 flex gap-2"
              >
                <input
                  type="text"
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  placeholder="أو اكتب ذكراً مخصصاً..."
                  className="flex-1 px-3 py-2 rounded-lg bg-[#F9F8F4] dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold hover:bg-[#0B3B2D] cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>تعيين</span>
                </button>
              </form>
            </div>
          </div>
        </div>
      ) : (
        /* HISN AL-MUSLIM AZKAR COLLECTION */
        <div className="space-y-6">
          {/* Category Tabs & Progress Bar */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-stone-200/70 dark:bg-[#141B18] border border-stone-200/80 dark:border-stone-800 rounded-xl">
              {AZKAR_CATEGORIES.map((cat) => {
                const active = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-[#0F4C3A] text-[#0F4C3A] dark:text-white shadow-sm'
                        : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-3 text-xs">
              <span className="text-stone-600 dark:text-stone-300 tabular-nums font-medium">
                أتممت {toArabicDigits(completedInCategory)} من{' '}
                {toArabicDigits(categoryItems.length)}
              </span>
              <button
                type="button"
                onClick={handleResetCategoryAzkar}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>إعادة العد</span>
              </button>
            </div>
          </div>

          {/* Azkar Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {categoryItems.map((item) => {
              const remaining = remainingCounts[item.id] ?? item.repeat;
              const isDone = remaining === 0;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleDecrementZikr(item.id)}
                  className={`text-right rounded-2xl p-6 border transition-all flex flex-col justify-between gap-4 cursor-pointer select-none ${
                    isDone
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-300 dark:border-emerald-800/80'
                      : 'bg-white dark:bg-[#141B18] border-stone-200 dark:border-stone-800 hover:border-[#0F4C3A] dark:hover:border-[#86D1B1] active:scale-[0.99]'
                  }`}
                >
                  <div className="space-y-3">
                    <p className="font-quran text-xl sm:text-2xl text-stone-900 dark:text-stone-100 leading-[2]">
                      {item.text}
                    </p>
                    {item.virtue && (
                      <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                        {item.virtue}
                      </p>
                    )}
                  </div>

                  <div className="w-full pt-3 border-t border-stone-200/70 dark:border-stone-800 flex items-center justify-between gap-3">
                    <span className="text-xs text-stone-500 dark:text-stone-400">
                      {item.reference}
                    </span>

                    {isDone ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>تم بحمد الله</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold tabular-nums">
                        <span>اضغط للعد</span>
                        <span className="px-1.5 py-0.5 rounded bg-white/15">
                          {toArabicDigits(remaining)}
                        </span>
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
