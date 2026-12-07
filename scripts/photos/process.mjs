// Nén ảnh gốc trong photos/originals/ thành WebP cho web và cập nhật public/photos.json.
// Chạy: npm run photos:process
// Chạy lại bao nhiêu lần cũng được: ảnh đã xử lý (cùng nội dung) sẽ được bỏ qua.

import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile, mkdir, access } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import exifr from 'exifr';

const ROOT = path.resolve(import.meta.dirname, '../..');
const SRC = path.join(ROOT, 'photos/originals');
const OUT = path.join(ROOT, 'photos/out');
const MANIFEST = path.join(ROOT, 'public/photos.json');
const DATES_FILE = path.join(ROOT, 'photo-dates.json');

// full: ảnh xem lớn trong lightbox. thumb: ảnh trong lưới, cao 440px (đủ nét cho màn hình retina).
const VARIANTS = {
  full: { width: 2000, height: 2000, quality: 80 },
  thumb: { width: 1200, height: 440, quality: 70 },
};
const EXT = /\.(jpe?g|png|webp|avif|tiff?|heic|heif)$/i;
const CONCURRENCY = 4;

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(
    entries.map((e) => {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) return walk(p);
      return EXT.test(e.name) ? [p] : [];
    }),
  );
  return files.flat();
}

const exists = (p) => access(p).then(() => true, () => false);
const pad = (n) => String(n).padStart(2, '0');
const localIso = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

const validDate = (y, mo, d = 1) => +y >= 2000 && +mo >= 1 && +mo <= 12 && +d >= 1 && +d <= 31;

/** "2025-08-15", "2025-08-15 18:30", "2025-08" -> "2025-08-15T18:30:00". Sai định dạng -> null. */
function normalizeDate(value) {
  const m = String(value).trim().match(/^(\d{4})-(\d{2})(?:-(\d{2}))?(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!m) return null;
  const [, y, mo, d = '01', h = '12', mi = '00', s = '00'] = m;
  return validDate(y, mo, d) ? `${y}-${mo}-${d}T${h}:${mi}:${s}` : null;
}

/**
 * Ngày trong đường dẫn: tên file (IMG_20230514_..., Screenshot_2024-02-14...) hoặc tên thư mục
 * ("2023-05-14 Đà Lạt", "2023-05 Đà Lạt"). Ưu tiên tên file, rồi tới thư mục gần nhất.
 */
function dateFromPath(rel) {
  for (const part of rel.split('/').reverse()) {
    let m = part.match(/(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})/);
    if (m && validDate(m[1], m[2], m[3])) return `${m[1]}-${m[2]}-${m[3]}T12:00:00`;
    m = part.match(/(20\d{2})[-_.](\d{2})(?!\d)/);
    if (m && validDate(m[1], m[2])) return `${m[1]}-${m[2]}-01T12:00:00`;
  }
  return null;
}

/**
 * Thời điểm chụp, theo thứ tự ưu tiên:
 * 1. photo-dates.json (bạn tự sửa tay)
 * 2. EXIF ngày chụp gốc
 * 3. Ngày trong tên file / tên thư mục
 * 4. EXIF ngày chỉnh sửa (app như Xingtu, Instagram xoá ngày chụp nhưng giữ ngày sửa)
 * 5. Không rõ -> "" (hiện ở nhóm "Một ngày bên nhau" cuối trang)
 * Không dùng ngày tạo/sửa file trên máy vì đó chỉ là ngày chép ảnh.
 */
async function takenAt(buf, rel, overrides) {
  const manual = overrides.get(rel) ?? overrides.get(path.posix.basename(rel));
  if (manual) return manual;

  let exif = null;
  try {
    exif = await exifr.parse(buf, ['DateTimeOriginal', 'CreateDate', 'ModifyDate']);
  } catch {
    // không có EXIF
  }
  const isDate = (d) => d instanceof Date && !isNaN(d);
  const original = [exif?.DateTimeOriginal, exif?.CreateDate].find(isDate);
  if (original) return localIso(original);

  const fromPath = dateFromPath(rel);
  if (fromPath) return fromPath;

  return isDate(exif?.ModifyDate) ? localIso(exif.ModifyDate) : '';
}

async function loadOverrides() {
  const overrides = new Map();
  if (!(await exists(DATES_FILE))) return overrides;
  const raw = JSON.parse(await readFile(DATES_FILE, 'utf8'));
  for (const [name, value] of Object.entries(raw)) {
    if (name.startsWith('_') || !String(value).trim()) continue;
    const date = normalizeDate(value);
    if (date) overrides.set(name.replaceAll('\\', '/'), date);
    else console.warn(`⚠ photo-dates.json: "${name}": "${value}" sai định dạng (dùng 2025-08-15 hoặc 2025-08-15 18:30)`);
  }
  return overrides;
}

async function processOne(file, known, overrides) {
  const buf = await readFile(file);
  const id = createHash('sha1').update(buf).digest('hex').slice(0, 16);
  const rel = path.relative(SRC, file).replaceAll('\\', '/');
  const fullPath = path.join(OUT, 'full', `${id}.webp`);
  const thumbPath = path.join(OUT, 'thumb', `${id}.webp`);

  // Ngày luôn được tính lại để sửa photo-dates.json hay đổi thư mục là có hiệu lực ngay.
  const t = await takenAt(buf, rel, overrides);
  // Thư mục con đầu tiên trong photos/originals/ là tên album, ví dụ "đà lạt/IMG_1.jpg" -> "đà lạt".
  const album = rel.includes('/') ? rel.split('/')[0] : undefined;
  const prev = known.get(id);
  if (prev && (await exists(fullPath)) && (await exists(thumbPath))) {
    return { status: 'skip', entry: { ...prev, t, name: rel, album } };
  }

  const variants = {};
  for (const [name, v] of Object.entries(VARIANTS)) {
    // rotate() tự xoay theo EXIF để ảnh dọc không bị nằm ngang.
    const info = await sharp(buf)
      .rotate()
      .resize({ width: v.width, height: v.height, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: v.quality })
      .toFile(name === 'full' ? fullPath : thumbPath);
    variants[name] = info;
  }

  return {
    status: 'new',
    entry: {
      id,
      w: variants.full.width,
      h: variants.full.height,
      t,
      name: rel,
      album,
    },
  };
}

async function main() {
  if (!(await exists(SRC))) {
    await mkdir(SRC, { recursive: true });
    console.log(`Đã tạo thư mục ${path.relative(ROOT, SRC)}/ — hãy chép ảnh gốc vào đó rồi chạy lại.`);
    return;
  }
  await mkdir(path.join(OUT, 'full'), { recursive: true });
  await mkdir(path.join(OUT, 'thumb'), { recursive: true });

  const manifest = (await exists(MANIFEST)) ? JSON.parse(await readFile(MANIFEST, 'utf8')) : [];
  const known = new Map(manifest.map((p) => [p.id, p]));

  const overrides = await loadOverrides();
  const files = await walk(SRC);
  console.log(`Tìm thấy ${files.length} ảnh trong ${path.relative(ROOT, SRC)}/`);
  if (!files.length) {
    console.log('Không có ảnh nào nên không cập nhật photos.json (tránh xoá nhầm cả gallery).');
    return;
  }

  // photos.json luôn khớp với photos/originals/: ảnh xoá khỏi thư mục cũng biến mất khỏi web.
  const seen = new Map();
  let done = 0, added = 0, skipped = 0;
  const failed = [];
  const queue = [...files];

  async function worker() {
    while (queue.length) {
      const file = queue.shift();
      try {
        const res = await processOne(file, known, overrides);
        seen.set(res.entry.id, res.entry);
        if (res.status === 'new') added++;
        else skipped++;
      } catch (err) {
        failed.push({ file: path.relative(ROOT, file), reason: err.message.split('\n')[0] });
      }
      done++;
      if (done % 25 === 0 || done === files.length) process.stdout.write(`\r  ${done}/${files.length}`);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  console.log();

  // Ảnh có ngày xếp từ cũ đến mới, ảnh không rõ ngày nằm cuối.
  const sorted = [...seen.values()].sort(
    (a, b) => Number(!a.t) - Number(!b.t) || a.t.localeCompare(b.t) || (a.name ?? '').localeCompare(b.name ?? ''),
  );
  const undated = sorted.filter((p) => !p.t);
  const removed = [...known.values()].filter((p) => !seen.has(p.id));
  await writeFile(MANIFEST, JSON.stringify(sorted, null, 0).replaceAll('},{', '},\n{') + '\n');

  console.log(
    `Mới: ${added} · Bỏ qua (đã có): ${skipped} · Gỡ khỏi web: ${removed.length} · Lỗi: ${failed.length} · Tổng trong photos.json: ${sorted.length}`,
  );
  if (removed.length) {
    console.log('\nĐã gỡ khỏi web vì không còn trong photos/originals/:');
    for (const p of removed.slice(0, 20)) console.log(`  - ${p.name ?? p.id}`);
    if (removed.length > 20) console.log(`  ... và ${removed.length - 20} ảnh khác`);
  }
  if (failed.length) {
    console.log('\nCác ảnh lỗi (file hỏng, hoặc ảnh HEIC của iPhone cần chuyển sang JPG trước):');
    for (const f of failed) console.log(`  - ${f.file}: ${f.reason}`);
  }
  if (undated.length) {
    console.log(`\n${undated.length} ảnh không rõ ngày chụp (hiện ở cuối album). Muốn sửa, thêm vào photo-dates.json, ví dụ:`);
    console.log(`  { "${undated[0].name}": "2025-08-15" }`);
    console.log('  hoặc chép chúng vào thư mục có ngày trong tên, ví dụ photos/originals/2025-08 Da Lat/');
  }
  console.log('\nBước tiếp theo: npm run photos:upload');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
