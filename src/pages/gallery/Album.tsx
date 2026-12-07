import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArrowLeft } from '@fortawesome/free-solid-svg-icons';
import { useLanguage } from '../../common/context/LanguageContext';
import { formatMonthRange, groupPhotos, groupSlug, groupTitle } from './layout';
import { usePhotos } from './usePhotos';
import PhotoGrid from './PhotoGrid';
import Lightbox from './Lightbox';
import './gallery.css';

/** Trang một album: toàn bộ ảnh của album, bấm vào ảnh để xem lớn. */
const Album = () => {
  const { slug = '' } = useParams();
  const { t, lang } = useLanguage();
  const { photos, status } = usePhotos();
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const group = useMemo(() => groupPhotos(photos).find((g) => groupSlug(g) === slug), [photos, slug]);
  const locale = lang === 'vi' ? 'vi-VN' : 'en-US';
  const closeLightbox = useCallback(() => setOpenIndex(null), []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [slug]);

  return (
    <div className="gallery-page">
      <Link to="/plan-our-date/gallery" className="album-back">
        <FontAwesomeIcon icon={faArrowLeft} /> {t.gallery.allAlbums}
      </Link>

      {status === 'loading' && <p className="gallery-message">{t.gallery.loading}</p>}
      {status === 'error' && <p className="gallery-message">{t.gallery.error}</p>}
      {status === 'ready' && !group && <p className="gallery-message">{t.gallery.notFound}</p>}

      {group && (
        <>
          <div className="gallery-header">
            <h1>{groupTitle(group, locale, t.gallery.unknownDate)}</h1>
            <p>
              {group.first && group.last && `${formatMonthRange(group.first, group.last, locale)} · `}
              {group.photos.length.toLocaleString(locale)} {t.gallery.photos}
            </p>
          </div>

          <PhotoGrid photos={group.photos} onOpen={setOpenIndex} />

          {openIndex !== null && (
            <Lightbox photos={group.photos} index={openIndex} onIndexChange={setOpenIndex} onClose={closeLightbox} />
          )}
        </>
      )}
    </div>
  );
};

export default Album;
