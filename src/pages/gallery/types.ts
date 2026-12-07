/** Một ảnh trong public/photos.json (do scripts/photos/process.mjs tạo ra). */
export interface Photo {
  /** Hash nội dung ảnh gốc, cũng là tên file trên R2: full/<id>.webp, thumb/<id>.webp */
  id: string;
  /** Kích thước ảnh full (dùng để tính tỉ lệ ngang/dọc) */
  w: number;
  h: number;
  /** Thời điểm chụp, giờ địa phương: "2023-05-14T18:30:00" */
  t: string;
  /** Tên file gốc, chỉ để tham khảo */
  name?: string;
  /** Tên thư mục trong photos/originals/, ví dụ "đà lạt". Không có -> nhóm theo tháng. */
  album?: string;
}

export interface Tile {
  photo: Photo;
  /** Vị trí trong danh sách tất cả ảnh, dùng cho lightbox */
  index: number;
  width: number;
}

export interface Row {
  height: number;
  tiles: Tile[];
}

/** Một nhóm ảnh hiển thị chung: một album (thư mục), hoặc một tháng với ảnh không thuộc album nào. */
export interface Group {
  key: string;
  album?: string;
  /** "2023-05" khi nhóm theo tháng, "" khi không rõ ngày */
  month?: string;
  photos: Photo[];
  /** Ngày sớm nhất / muộn nhất trong nhóm (bỏ qua ảnh không rõ ngày) */
  first?: string;
  last?: string;
}
