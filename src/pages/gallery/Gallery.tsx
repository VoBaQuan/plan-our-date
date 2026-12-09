import { useEffect, useMemo, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../common/context/LanguageContext';
import { groupPhotos, groupSlug, groupTitle, photoUrl } from './layout';
import { usePhotos } from './usePhotos';
import LoveLetter from './LoveLetter';
import './gallery.css';

// Vị trí cuộn lúc bấm vào album, để bấm "Tất cả album" quay về đúng chỗ cũ.
let savedScrollY: number | null = null;

/** Trang danh sách album: mỗi album là một card có ảnh bìa, tên và số lượng ảnh. */
const Gallery = () => {
  const { t, lang } = useLanguage();
  const { photos, status } = usePhotos();
  const groups = useMemo(() => groupPhotos(photos), [photos]);
  const locale = lang === 'vi' ? 'vi-VN' : 'en-US';

  useEffect(() => {
    if (status !== 'ready') return;
    window.scrollTo(0, savedScrollY ?? 0);
    savedScrollY = null;
  }, [status]);

  return (
    <div className="gallery-page">
      <div className="gallery-header">
        <h1>{t.gallery.title}</h1>
        {status === 'ready' && photos.length > 0 && (
          <p>
            {groups.length} {t.gallery.albums} · {photos.length.toLocaleString(locale)} {t.gallery.photos} ❤️
          </p>
        )}
      </div>

      <LoveLetter />

      {status === 'loading' && <p className="gallery-message">{t.gallery.loading}</p>}
      {status === 'error' && <p className="gallery-message">{t.gallery.error}</p>}
      {status === 'ready' && photos.length === 0 && <p className="gallery-message">{t.gallery.empty}</p>}

      <div className="album-grid">
        {groups.map((group, i) => {
          const title = groupTitle(group, locale, t.gallery.unknownDate);
          return (
            <Link
              key={group.key}
              to={`/plan-our-date/gallery/${encodeURIComponent(groupSlug(group))}`}
              className="album-card"
              // Card lần lượt hiện ra (tối đa 12 card đầu có độ trễ, phần sau hiện cùng lúc)
              style={{ '--i': Math.min(i, 12) } as CSSProperties}
              onClick={() => (savedScrollY = window.scrollY)}
            >
              <img
                src={photoUrl(group.photos[0], 'thumb')}
                alt={title}
                loading="lazy"
                decoding="async"
                onLoad={(e) => e.currentTarget.classList.add('loaded')}
              />
              <div className="album-card-info">
                <h2>{title}</h2>
                <p>
                  {group.photos.length.toLocaleString(locale)} {t.gallery.photos}
                </p>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
};

export default Gallery;
