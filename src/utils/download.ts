export async function downloadMediaFile(
  url: string,
  filename: string,
  onProgress?: (percent: number | null) => void
): Promise<void> {
  if (url.startsWith('blob:')) {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return;
  }

  try {
    onProgress?.(0);
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const totalHeader = response.headers.get('content-length');
    const total = totalHeader ? parseInt(totalHeader, 10) : 0;

    if (response.body && total > 0) {
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let received = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.length;
          onProgress?.(Math.min(99, Math.round((received / total) * 100)));
        }
      }

      const blob = new Blob(chunks as BlobPart[]);
      triggerBlobDownload(blob, filename);
      onProgress?.(100);
      return;
    }

    const blob = await response.blob();
    triggerBlobDownload(blob, filename);
    onProgress?.(100);
  } catch (err) {
    // Do not open a broken tab when a same-origin uploaded file is missing
    if (url.startsWith('/')) {
      throw err instanceof Error
        ? err
        : new Error('ملف الفيديو غير متاح للتنزيل حالياً.');
    }
    // Fallback for external servers that block CORS fetch but allow direct browser download
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
}

export function sanitizeFilename(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '_').trim();
}
