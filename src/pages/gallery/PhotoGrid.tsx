import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Photo } from './types';
import { buildRows, photoUrl, targetRowHeight } from './layout';

const GAP = 4;

interface PhotoGridProps {
  photos: Photo[];
  onOpen: (index: number) => void;
}

/** Lưới ảnh xếp theo hàng lấp đầy chiều ngang (ảnh ngang và dọc nằm chung hàng). */
const PhotoGrid = ({ photos, onOpen }: PhotoGridProps) => {
  const [width, setWidth] = useState(0);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const rows = useMemo(
    () => (width > 0 ? buildRows(photos, width, targetRowHeight(width), GAP) : []),
    [photos, width],
  );

  return (
    <div className="gallery-grid" ref={ref}>
      {rows.map((row, i) => (
        <div
          key={row.tiles[0].photo.id}
          className="gallery-row"
          // Trình duyệt bỏ qua việc vẽ các hàng ngoài màn hình -> cuộn mượt với album hàng trăm ảnh.
          style={{ height: row.height, containIntrinsicSize: `auto ${row.height}px`, '--i': Math.min(i, 8) } as CSSProperties}
        >
          {row.tiles.map(({ photo, index, width: w }) => (
            <button
              key={photo.id}
              className="gallery-tile"
              style={{ width: w, height: row.height }}
              onClick={() => onOpen(index)}
            >
              <img
                src={photoUrl(photo, 'thumb')}
                alt=""
                loading="lazy"
                decoding="async"
                width={Math.round(w)}
                height={Math.round(row.height)}
                onLoad={(e) => e.currentTarget.classList.add('loaded')}
              />
            </button>
          ))}
        </div>
      ))}
    </div>
  );
};

export default PhotoGrid;
