import type { Group, Photo, Row, Tile } from './types';

const BASE_URL = String(import.meta.env.VITE_PHOTOS_BASE_URL ?? '').replace(/\/+$/, '');

export const photoUrl = (photo: Photo, variant: 'full' | 'thumb') => `${BASE_URL}/${variant}/${photo.id}.webp`;

/** Chiều cao hàng mong muốn theo độ rộng màn hình. */
export const targetRowHeight = (width: number) => (width < 600 ? 130 : width < 1000 ? 180 : 230);

const isDated = (t: string) => /^\d{4}-\d{2}/.test(t);

/**
 * Chia ảnh (đã sắp theo thời gian) thành nhóm: mỗi album là một nhóm, ảnh không thuộc album nào
 * thì nhóm theo tháng. Nhóm xếp theo ngày sớm nhất bên trong, nhóm không rõ ngày nằm cuối.
 */
export function groupPhotos(photos: Photo[]): Group[] {
  const map = new Map<string, Group>();

  for (const photo of photos) {
    const month = isDated(photo.t) ? photo.t.slice(0, 7) : '';
    const key = photo.album ? `album:${photo.album}` : `month:${month}`;
    let group = map.get(key);
    if (!group) {
      group = photo.album ? { key, album: photo.album, photos: [] } : { key, month, photos: [] };
      map.set(key, group);
    }
    group.photos.push(photo);
    if (isDated(photo.t)) {
      if (!group.first || photo.t < group.first) group.first = photo.t;
      if (!group.last || photo.t > group.last) group.last = photo.t;
    }
  }

  return [...map.values()].sort((a, b) => {
    if (!a.first || !b.first) return Number(!a.first) - Number(!b.first);
    return a.first.localeCompare(b.first);
  });
}

/**
 * Xếp ảnh thành các hàng lấp đầy chiều ngang (kiểu Google Photos): mỗi hàng có chiều cao riêng
 * sao cho tổng chiều rộng các ảnh (giữ nguyên tỉ lệ) vừa khít khung. Hàng cuối không bị kéo giãn.
 */
export function buildRows(photos: Photo[], width: number, targetH: number, gap: number): Row[] {
  const rows: Row[] = [];
  let current: { photo: Photo; index: number }[] = [];
  let sumRatio = 0;

  const flush = (height: number) => {
    const tiles: Tile[] = current.map(({ photo, index }) => ({ photo, index, width: (photo.w / photo.h) * height }));
    rows.push({ height, tiles });
    current = [];
    sumRatio = 0;
  };

  photos.forEach((photo, i) => {
    current.push({ photo, index: i });
    sumRatio += photo.w / photo.h;
    const height = (width - gap * (current.length - 1)) / sumRatio;
    if (height <= targetH) flush(height);
  });
  if (current.length) flush(Math.min(targetH, (width - gap * (current.length - 1)) / sumRatio));

  return rows;
}

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const toDate = (t: string) => new Date(t.length === 7 ? `${t}-01T00:00:00` : t);

export const formatMonth = (month: string, locale: string) =>
  capitalize(toDate(month).toLocaleDateString(locale, { month: 'long', year: 'numeric' }));

/** "Tháng 8 năm 2025", hoặc "Tháng 7 – tháng 9 năm 2025" nếu album kéo dài nhiều tháng. */
export const formatMonthRange = (first: string, last: string, locale: string) => {
  const fmt = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' });
  return capitalize(first.slice(0, 7) === last.slice(0, 7) ? fmt.format(toDate(first)) : fmt.formatRange(toDate(first), toDate(last)));
};

export const formatDay = (t: string, locale: string) => {
  if (!isDated(t)) return '';
  const d = toDate(t);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
};

/** Đường dẫn của một nhóm: tên album, hoặc "thang-2025-08" / "khong-ro-ngay" cho ảnh không thuộc album. */
export const groupSlug = (group: Group) =>
  group.album ?? (group.month ? `thang-${group.month}` : 'khong-ro-ngay');

/** Tên hiển thị của nhóm: tên album, tên tháng, hoặc nhãn "không rõ ngày". */
export const groupTitle = (group: Group, locale: string, unknownLabel: string) => {
  if (group.album) return capitalize(group.album);
  return group.month ? formatMonth(group.month, locale) : unknownLabel;
};
