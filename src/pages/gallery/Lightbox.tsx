import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faChevronLeft, faChevronRight, faXmark } from '@fortawesome/free-solid-svg-icons';
import type { Photo } from './types';
import { formatDay, photoUrl } from './layout';
import { useLanguage } from '../../common/context/LanguageContext';

interface LightboxProps {
  photos: Photo[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}

const SWIPE_DISTANCE = 50;

const Lightbox = ({ photos, index, onIndexChange, onClose }: LightboxProps) => {
  const { t, lang } = useLanguage();
  const touchStartX = useRef<number | null>(null);
  const photo = photos[index];
  const hasPrev = index > 0;
  const hasNext = index < photos.length - 1;

  // Bàn phím: ← → để chuyển ảnh, Esc để đóng. Khoá cuộn trang khi đang mở.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && hasPrev) onIndexChange(index - 1);
      else if (e.key === 'ArrowRight' && hasNext) onIndexChange(index + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, hasPrev, hasNext, onIndexChange, onClose]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Tải trước ảnh kế bên để vuốt qua lại không phải chờ.
  useEffect(() => {
    for (const i of [index - 1, index + 1]) {
      if (photos[i]) new Image().src = photoUrl(photos[i], 'full');
    }
  }, [index, photos]);

  if (!photo) return null;

  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    touchStartX.current = null;
    if (dx > SWIPE_DISTANCE && hasPrev) onIndexChange(index - 1);
    else if (dx < -SWIPE_DISTANCE && hasNext) onIndexChange(index + 1);
  };

  const go = (e: React.MouseEvent, next: number) => {
    e.stopPropagation();
    onIndexChange(next);
  };

  const ratio = photo.w / photo.h;
  const locale = lang === 'vi' ? 'vi-VN' : 'en-US';

  return createPortal(
    <div
      className="lightbox"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      onTouchStart={(e) => (touchStartX.current = e.touches[0].clientX)}
      onTouchEnd={onTouchEnd}
    >
      <button className="lightbox-btn lightbox-close" onClick={onClose} aria-label={t.gallery.close}>
        <FontAwesomeIcon icon={faXmark} />
      </button>

      {hasPrev && (
        <button className="lightbox-btn lightbox-prev" onClick={(e) => go(e, index - 1)} aria-label={t.gallery.prev}>
          <FontAwesomeIcon icon={faChevronLeft} />
        </button>
      )}

      <div
        className="lightbox-frame"
        style={{ width: `min(94vw, calc(84dvh * ${ratio}))`, aspectRatio: `${photo.w} / ${photo.h}` }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Ảnh thumb (đã có sẵn trong cache) hiện ngay, ảnh full hiện lên khi tải xong */}
        <img className="lightbox-thumb" src={photoUrl(photo, 'thumb')} alt="" />
        <img
          key={photo.id}
          className="lightbox-full"
          src={photoUrl(photo, 'full')}
          alt={formatDay(photo.t, locale)}
          onLoad={(e) => e.currentTarget.classList.add('loaded')}
        />
      </div>

      {hasNext && (
        <button className="lightbox-btn lightbox-next" onClick={(e) => go(e, index + 1)} aria-label={t.gallery.next}>
          <FontAwesomeIcon icon={faChevronRight} />
        </button>
      )}

      <div className="lightbox-caption">
        {[
          photo.album && photo.album.charAt(0).toUpperCase() + photo.album.slice(1),
          formatDay(photo.t, locale) || (!photo.album && t.gallery.unknownDate),
          `${index + 1} / ${photos.length}`,
        ]
          .filter(Boolean)
          .join(' · ')}
      </div>
    </div>,
    document.body,
  );
};

export default Lightbox;
