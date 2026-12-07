import { useEffect, useState } from 'react';
import type { Photo } from './types';

type Status = 'loading' | 'ready' | 'error';

// Tải photos.json một lần rồi dùng lại khi chuyển qua lại giữa danh sách album và từng album.
let cache: Promise<Photo[]> | null = null;

const loadPhotos = () => {
  cache ??= fetch(`${import.meta.env.BASE_URL}photos.json`, { cache: 'no-cache' }).then((res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json() as Promise<Photo[]>;
  });
  cache.catch(() => (cache = null)); // lỗi mạng -> lần sau thử tải lại
  return cache;
};

export function usePhotos() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [status, setStatus] = useState<Status>('loading');

  useEffect(() => {
    let cancelled = false;
    loadPhotos()
      .then((data) => {
        if (cancelled) return;
        setPhotos(data);
        setStatus('ready');
      })
      .catch(() => !cancelled && setStatus('error'));
    return () => {
      cancelled = true;
    };
  }, []);

  return { photos, status };
}
