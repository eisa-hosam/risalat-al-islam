import React, { useEffect, useState } from 'react';
import { Check, Image as ImageIcon, Link as LinkIcon, Upload } from 'lucide-react';
import { PRESET_POSTERS, isSafeThumbnailUrl } from '../data/videos';
import { GeometricArt } from './GeometricArt';

export type PosterInputMode = 'preset' | 'file' | 'url';

export async function uploadPosterFile(
  file: File,
  getToken: () => Promise<string>
): Promise<string> {
  const token = await getToken();
  const res = await fetch('/api/posters/upload', {
    method: 'POST',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
      Authorization: `Bearer ${token}`,
    },
    body: file,
  });

  const data = (await res.json().catch(() => ({}))) as {
    url?: string;
    error?: string;
  };
  if (!res.ok || !data.url) {
    throw new Error(data.error || 'تعذر رفع صورة البوستر على الخادم.');
  }
  return data.url;
}

interface PosterPickerProps {
  value: string;
  posterFile: File | null;
  previewSpeaker?: string;
  previewCategory?: string;
  onChangeValue: (url: string) => void;
  onChangeFile: (file: File | null) => void;
  onValidationError?: (msg: string) => void;
}

export const PosterPicker: React.FC<PosterPickerProps> = ({
  value,
  posterFile,
  previewSpeaker = 'رسالة الإسلام',
  previewCategory = 'نفحات إيمانية',
  onChangeValue,
  onChangeFile,
  onValidationError,
}) => {
  const inferMode = (): PosterInputMode => {
    if (posterFile || value.startsWith('/api/posters/file/')) return 'file';
    if (value && !PRESET_POSTERS.some((p) => p.url === value)) return 'url';
    return 'preset';
  };

  const [mode, setMode] = useState<PosterInputMode>(inferMode);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string>('');
  const [previewFailed, setPreviewFailed] = useState(false);

  useEffect(() => {
    if (!posterFile) {
      setLocalPreviewUrl('');
      return;
    }
    const objUrl = URL.createObjectURL(posterFile);
    setLocalPreviewUrl(objUrl);
    setPreviewFailed(false);
    return () => URL.revokeObjectURL(objUrl);
  }, [posterFile]);

  useEffect(() => {
    setPreviewFailed(false);
  }, [value]);

  const activePreviewSrc =
    localPreviewUrl || (isSafeThumbnailUrl(value) ? value.trim() : '');

  const handlePosterFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type) && !/\.(jpg|jpeg|png|webp)$/i.test(file.name)) {
      onValidationError?.('يرجى اختيار صورة بوستر بصيغة JPG أو PNG أو WebP.');
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      onValidationError?.('حجم صورة البوستر يجب أن يكون أقل من ٥ ميجابايت.');
      return;
    }

    onValidationError?.('');
    onChangeFile(file);
  };

  return (
    <div className="space-y-3 rounded-xl border border-stone-200 dark:border-stone-800 bg-white/70 dark:bg-[#0D1210]/70 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-800 dark:text-stone-200">
          <ImageIcon className="w-4 h-4 text-[#0F4C3A] dark:text-[#86D1B1]" />
          <span>بوستر / غلاف الفيديو</span>
        </span>
        <span className="text-xs text-stone-500">
          اختياري — يظهر على البطاقة بدلاً من الزخرفة الافتراضية
        </span>
      </div>

      {/* Live 16:9 Preview */}
      <div className="relative aspect-video w-full max-w-xs mx-auto rounded-lg overflow-hidden border border-stone-200 dark:border-stone-800 bg-stone-900">
        {activePreviewSrc && !previewFailed ? (
          <img
            src={activePreviewSrc}
            alt="معاينة بوستر الفيديو"
            referrerPolicy="no-referrer"
            onError={() => setPreviewFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <GeometricArt
            variant={1}
            title={previewSpeaker || 'رسالة الإسلام'}
            subtitle={previewCategory || 'نفحات إيمانية'}
            className="w-full h-full"
          />
        )}
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-3 gap-1 p-1 bg-stone-200/70 dark:bg-stone-900 rounded-lg text-xs">
        <button
          type="button"
          onClick={() => setMode('preset')}
          className={`py-1.5 px-2 rounded-md font-medium transition-colors cursor-pointer ${
            mode === 'preset'
              ? 'bg-white dark:bg-[#1B2420] text-[#0F4C3A] dark:text-[#86D1B1] shadow-sm'
              : 'text-stone-600 dark:text-stone-400'
          }`}
        >
          بوسترات المنصة
        </button>
        <button
          type="button"
          onClick={() => setMode('file')}
          className={`inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md font-medium transition-colors cursor-pointer ${
            mode === 'file'
              ? 'bg-white dark:bg-[#1B2420] text-[#0F4C3A] dark:text-[#86D1B1] shadow-sm'
              : 'text-stone-600 dark:text-stone-400'
          }`}
        >
          <Upload className="w-3.5 h-3.5" />
          <span>رفع صورة</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('url')}
          className={`inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md font-medium transition-colors cursor-pointer ${
            mode === 'url'
              ? 'bg-white dark:bg-[#1B2420] text-[#0F4C3A] dark:text-[#86D1B1] shadow-sm'
              : 'text-stone-600 dark:text-stone-400'
          }`}
        >
          <LinkIcon className="w-3.5 h-3.5" />
          <span>رابط صورة</span>
        </button>
      </div>

      {mode === 'preset' && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {PRESET_POSTERS.map((preset) => {
            const selected = !posterFile && value === preset.url;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  onChangeFile(null);
                  onChangeValue(preset.url);
                }}
                className={`relative rounded-lg overflow-hidden border text-right transition-all cursor-pointer ${
                  selected
                    ? 'border-[#0F4C3A] ring-2 ring-[#0F4C3A]/30'
                    : 'border-stone-200 dark:border-stone-700 hover:border-[#0F4C3A]/60'
                }`}
              >
                <div className="aspect-video w-full bg-stone-900">
                  <img
                    src={preset.url}
                    alt={preset.label}
                    className="w-full h-full object-cover"
                  />
                </div>
                <p className="p-1.5 text-[11px] font-medium text-stone-700 dark:text-stone-300 line-clamp-1">
                  {preset.label}
                </p>
                {selected && (
                  <span className="absolute top-1.5 left-1.5 w-5 h-5 rounded-full bg-[#0F4C3A] text-white flex items-center justify-center">
                    <Check className="w-3 h-3" />
                  </span>
                )}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => {
              onChangeFile(null);
              onChangeValue('');
            }}
            className={`relative rounded-lg overflow-hidden border text-right transition-all cursor-pointer ${
              !posterFile && value === ''
                ? 'border-[#0F4C3A] ring-2 ring-[#0F4C3A]/30'
                : 'border-stone-200 dark:border-stone-700 hover:border-[#0F4C3A]/60'
            }`}
          >
            <div className="aspect-video w-full">
              <GeometricArt variant={1} className="w-full h-full" />
            </div>
            <p className="p-1.5 text-[11px] font-medium text-stone-700 dark:text-stone-300 line-clamp-1">
              زخرفة هندسية تلقائية
            </p>
            {!posterFile && value === '' && (
              <span className="absolute top-1.5 left-1.5 w-5 h-5 rounded-full bg-[#0F4C3A] text-white flex items-center justify-center">
                <Check className="w-3 h-3" />
              </span>
            )}
          </button>
        </div>
      )}

      {mode === 'file' && (
        <label className="flex flex-col items-center justify-center px-4 py-4 rounded-lg border border-dashed border-stone-300 dark:border-stone-700 bg-white dark:bg-[#0D1210] hover:border-[#0F4C3A] transition-colors cursor-pointer text-center">
          <Upload className="w-5 h-5 text-[#0F4C3A] dark:text-[#86D1B1] mb-1.5" />
          <span className="text-xs sm:text-sm font-medium text-stone-800 dark:text-stone-200">
            {posterFile
              ? `${posterFile.name} (${(posterFile.size / (1024 * 1024)).toFixed(2)} ميجابايت)`
              : 'اضغط لاختيار صورة البوستر من جهازك (JPG / PNG / WebP)'}
          </span>
          <span className="mt-0.5 text-[11px] text-stone-500">
            الحد الأقصى ٥ ميجابايت · يفضّل مقاس عرضي ١٦:٩
          </span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
            onChange={handlePosterFileSelect}
            className="hidden"
          />
        </label>
      )}

      {mode === 'url' && (
        <div>
          <input
            type="url"
            dir="ltr"
            value={posterFile ? '' : value}
            onChange={(e) => {
              onChangeFile(null);
              onChangeValue(e.target.value);
            }}
            placeholder="https://example.com/poster.jpg"
            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#0D1210] border border-stone-300 dark:border-stone-700 text-xs sm:text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
          />
        </div>
      )}
    </div>
  );
};
