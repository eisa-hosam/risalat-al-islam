export const UPLOAD_CHUNK_SIZE = 2 * 1024 * 1024; // 2 MB per request

export async function uploadVideoFileWithProgress(
  file: File,
  getToken: () => Promise<string>,
  onProgress: (pct: number) => void
): Promise<string> {
  const totalChunks = Math.max(1, Math.ceil(file.size / UPLOAD_CHUNK_SIZE));
  const initToken = await getToken();

  const initRes = await fetch('/api/videos/upload/init', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${initToken}`,
    },
    body: JSON.stringify({
      mimeType: file.type,
      fileName: file.name,
      fileSize: file.size,
      totalChunks,
    }),
  });

  const initData = (await initRes.json().catch(() => ({}))) as {
    uploadId?: string;
    error?: string;
  };
  if (!initRes.ok || !initData.uploadId) {
    throw new Error(initData.error || 'تعذر بدء رفع الفيديو على الخادم.');
  }

  const uploadId = initData.uploadId;
  let uploadedBytes = 0;

  for (let index = 0; index < totalChunks; index++) {
    const start = index * UPLOAD_CHUNK_SIZE;
    const end = Math.min(file.size, start + UPLOAD_CHUNK_SIZE);
    const chunkBlob = file.slice(start, end);

    let chunkSent = false;
    let lastError = 'تعذر رفع جزء من الفيديو.';

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const token = await getToken();
        const chunkRes = await fetch(
          `/api/videos/upload/chunk/${uploadId}/${index}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
              Authorization: `Bearer ${token}`,
            },
            body: chunkBlob,
          }
        );

        const chunkData = (await chunkRes.json().catch(() => ({}))) as {
          error?: string;
        };
        if (chunkRes.ok) {
          chunkSent = true;
          break;
        }
        lastError = chunkData.error || `خطأ من الخادم (${chunkRes.status})`;
        if (
          chunkRes.status >= 400 &&
          chunkRes.status < 500 &&
          chunkRes.status !== 408
        ) {
          break;
        }
      } catch {
        lastError = 'انقطع الاتصال مؤقتاً أثناء رفع الفيديو، يرجى المحاولة مرة أخرى.';
      }
      await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
    }

    if (!chunkSent) {
      throw new Error(lastError);
    }

    uploadedBytes = end;
    onProgress(Math.min(98, Math.round((uploadedBytes / file.size) * 100)));
  }

  const completeToken = await getToken();
  const completeRes = await fetch(`/api/videos/upload/complete/${uploadId}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${completeToken}`,
    },
  });

  const completeData = (await completeRes.json().catch(() => ({}))) as {
    url?: string;
    error?: string;
  };
  if (!completeRes.ok || !completeData.url) {
    throw new Error(completeData.error || 'تعذر إتمام حفظ الفيديو على الخادم.');
  }

  onProgress(100);
  return completeData.url;
}
