// Nén ảnh gốc trong photos/originals/ thành WebP cho web và cập nhật public/photos.json.
// Chạy: npm run photos:process            (thêm -- --no-dedupe để tắt lọc ảnh trùng)
// Chạy lại bao nhiêu lần cũng được: ảnh đã xử lý (cùng nội dung) sẽ được bỏ qua.

import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile, mkdir, access, rename } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import exifr from 'exifr';

const ROOT = path.resolve(import.meta.dirname, '../..');
const SRC = path.join(ROOT, 'photos/originals');
const OUT = path.join(ROOT, 'photos/out');
const DUPES = path.join(ROOT, 'photos/duplicates');
const CACHE_FILE = path.join(ROOT, 'photos/.fingerprints.json');
const MANIFEST = path.join(ROOT, 'public/photos.json');
const DATES_FILE = path.join(ROOT, 'photo-dates.json');

// full: ảnh xem lớn trong lightbox. thumb: ảnh trong lưới, cao 440px (đủ nét cho màn hình retina).
const VARIANTS = {
  full: { width: 2000, height: 2000, quality: 80 },
  thumb: { width: 1200, height: 440, quality: 70 },
};
const EXT = /\.(jpe?g|png|webp|avif|tiff?|heic|heif)$/i;
const CONCURRENCY = 4;

// Ngưỡng nhận diện ảnh trùng. "Sai khác" = độ chênh trung bình giữa 2 ảnh thu về 32x32 điểm xám
// (đã chuẩn hoá sáng/tối). Đo trên ảnh thật: bản gốc vs bản bị iCloud nén lại <= 0.03,
// còn 2 tấm chụp liên tiếp có thể chỉ chênh 0.02 -> không thể chỉ dựa vào hình, phải dựa vào giờ chụp.
const DEDUPE = {
  sameInstantMaxDiff: 0.1, // cùng giây + cùng phần nghìn giây: chỉ cần hình không khác hẳn (kiểm tra chéo)
  sameSecondMaxDiff: 0.02, // cùng giây nhưng thiếu phần nghìn giây: hình phải rất giống
  noTimeMaxDiff: 0.01, // không rõ giờ chụp: hình phải gần như giống hệt
  maxRatioDiff: 0.03, // tỉ lệ khung hình phải gần như nhau
};
const GRID = 32;
const dedupeEnabled = !process.argv.includes('--no-dedupe');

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

async function runPool(items, fn, label) {
  const queue = [...items];
  let done = 0;
  async function worker() {
    while (queue.length) {
      await fn(queue.shift());
      done++;
      if (done % 25 === 0 || done === items.length) process.stdout.write(`\r  ${label}: ${done}/${items.length}`);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  if (items.length) console.log();
}

// ---------- Ngày chụp ----------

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
 * 5. Không rõ -> "" (hiện ở cuối album)
 * Không dùng ngày tạo/sửa file trên máy vì đó chỉ là ngày chép ảnh.
 * exact = true khi ngày lấy từ EXIF ngày chụp; exact và ss dùng để nhận ảnh trùng.
 */
async function takenAt(buf, rel, overrides) {
  const manual = overrides.get(rel) ?? overrides.get(path.posix.basename(rel));
  if (manual) return { t: manual, exact: false, ss: null };

  let exif = null;
  try {
    exif = await exifr.parse(buf, ['DateTimeOriginal', 'CreateDate', 'ModifyDate', 'SubSecTimeOriginal']);
  } catch {
    // không có EXIF
  }
  const isDate = (d) => d instanceof Date && !isNaN(d);
  const original = [exif?.DateTimeOriginal, exif?.CreateDate].find(isDate);
  // ss: phần nghìn giây của thời điểm chụp. Mỗi tấm chụp liên tiếp có ss khác nhau,
  // còn bản sao của cùng một tấm (dù bị nén lại) giữ nguyên -> dấu hiệu chắc chắn nhất để nhận ảnh trùng.
  const ss = exif?.SubSecTimeOriginal != null ? String(exif.SubSecTimeOriginal) : null;
  if (original) return { t: localIso(original), exact: true, ss };

  const fromPath = dateFromPath(rel);
  if (fromPath) return { t: fromPath, exact: false, ss: null };

  return { t: isDate(exif?.ModifyDate) ? localIso(exif.ModifyDate) : '', exact: false, ss: null };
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

// ---------- Dấu vân tay ảnh (phát hiện ảnh trùng dù đã bị nén lại / thu nhỏ) ----------

/** Thu ảnh về 32x32 điểm xám (lưu đệm dạng base64) + tỉ lệ khung + số điểm ảnh. */
async function fingerprint(buf) {
  const meta = await sharp(buf).metadata();
  const [w, h] = (meta.orientation ?? 1) >= 5 ? [meta.height, meta.width] : [meta.width, meta.height];
  const data = await sharp(buf).rotate().resize(GRID, GRID, { fit: 'fill' }).grayscale().raw().toBuffer();
  return { g: data.toString('base64'), ratio: w / h, px: w * h };
}

/** Chuẩn hoá độ sáng / tương phản để bỏ qua khác biệt do nén lại. */
const gridCache = new Map();
function normalizedGrid(info) {
  let v = gridCache.get(info.id);
  if (!v) {
    const d = Buffer.from(info.g, 'base64');
    let mean = 0;
    for (const x of d) mean += x;
    mean /= d.length;
    let sd = 0;
    for (const x of d) sd += (x - mean) ** 2;
    sd = Math.sqrt(sd / d.length) || 1;
    v = Float32Array.from(d, (x) => (x - mean) / sd);
    gridCache.set(info.id, v);
  }
  return v;
}

function imageDiff(a, b) {
  const x = normalizedGrid(a);
  const y = normalizedGrid(b);
  let sum = 0;
  for (let i = 0; i < x.length; i++) sum += Math.abs(x[i] - y[i]);
  return sum / x.length;
}

/** Hai ảnh có phải cùng một tấm không (ví dụ bản gốc trong thư viện và bản trong album chia sẻ). */
function isNearDuplicate(a, b) {
  if (Math.abs(a.ratio - b.ratio) > DEDUPE.maxRatioDiff * Math.max(a.ratio, b.ratio)) return false;
  if (a.exact && b.exact) {
    if (a.t !== b.t) return false; // khác giây chụp -> khác ảnh
    if (a.ss != null && b.ss != null) return a.ss === b.ss && imageDiff(a, b) <= DEDUPE.sameInstantMaxDiff;
    return imageDiff(a, b) <= DEDUPE.sameSecondMaxDiff;
  }
  return imageDiff(a, b) <= DEDUPE.noTimeMaxDiff;
}

async function moveToDuplicates(info) {
  let target = path.join(DUPES, info.rel);
  for (let i = 2; await exists(target); i++) {
    const { dir, name, ext } = path.parse(path.join(DUPES, info.rel));
    target = path.join(dir, `${name} (${i})${ext}`);
  }
  await mkdir(path.dirname(target), { recursive: true });
  await rename(info.file, target);
  return path.relative(ROOT, target).replaceAll('\\', '/');
}

// ---------- Nén ảnh ----------

async function encode(file, id) {
  const buf = await readFile(file);
  const variants = {};
  for (const [name, v] of Object.entries(VARIANTS)) {
    // rotate() tự xoay theo EXIF để ảnh dọc không bị nằm ngang.
    variants[name] = await sharp(buf)
      .rotate()
      .resize({ width: v.width, height: v.height, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: v.quality })
      .toFile(path.join(OUT, name, `${id}.webp`));
  }
  return { w: variants.full.width, h: variants.full.height };
}

// ---------- Chương trình chính ----------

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
  const cache = (await exists(CACHE_FILE)) ? JSON.parse(await readFile(CACHE_FILE, 'utf8')) : {};
  const overrides = await loadOverrides();

  const files = await walk(SRC);
  console.log(`Tìm thấy ${files.length} ảnh trong ${path.relative(ROOT, SRC)}/`);
  if (!files.length) {
    console.log('Không có ảnh nào nên không cập nhật photos.json (tránh xoá nhầm cả gallery).');
    return;
  }

  // Bước 1: đọc thông tin từng ảnh (mã nội dung, ngày chụp, album, dấu vân tay).
  const infos = [];
  const failed = [];
  await runPool(
    files,
    async (file) => {
      try {
        const buf = await readFile(file);
        const id = createHash('sha1').update(buf).digest('hex').slice(0, 16);
        const rel = path.relative(SRC, file).replaceAll('\\', '/');
        // Thư mục con đầu tiên trong photos/originals/ là tên album, ví dụ "đà lạt/IMG_1.jpg" -> "đà lạt".
        const album = rel.includes('/') ? rel.split('/')[0] : undefined;
        const { t, exact, ss } = await takenAt(buf, rel, overrides);
        if (!cache[id]?.g) cache[id] = await fingerprint(buf);
        infos.push({ file, rel, id, album, t, exact, ss, ...cache[id] });
      } catch (err) {
        failed.push({ file: path.relative(ROOT, file), reason: err.message.split('\n')[0] });
      }
    },
    'Đọc ảnh',
  );
  await writeFile(CACHE_FILE, JSON.stringify(cache));

  // Bước 2: lọc ảnh trùng. Thứ tự ưu tiên giữ lại: ảnh đã có trên web (không phải upload lại,
  // giữ album cũ), rồi tới ảnh độ phân giải cao hơn.
  const byId = new Map();
  let exactDupes = 0;
  // Tên ngắn hơn trước, để giữ "IMG_1.jpg" thay vì "IMG_1 (1).jpg".
  for (const info of infos.sort((a, b) => a.rel.length - b.rel.length || a.rel.localeCompare(b.rel))) {
    if (byId.has(info.id)) exactDupes++; // cùng một file chép 2 lần -> chỉ tính 1
    else byId.set(info.id, info);
  }
  const ordered = [...byId.values()].sort(
    (a, b) => Number(!known.has(a.id)) - Number(!known.has(b.id)) || b.px - a.px || a.rel.localeCompare(b.rel),
  );

  const keptBySecond = new Map(); // ảnh có giờ chụp EXIF, nhóm theo giây để so nhanh
  const keptOther = []; // ảnh không có giờ chụp EXIF
  const kept = [];
  const dupes = [];
  for (const info of ordered) {
    let match;
    if (dedupeEnabled) {
      const sameSecond = info.exact ? (keptBySecond.get(info.t) ?? []) : [];
      const pool = info.exact ? [...sameSecond, ...keptOther] : kept;
      match = pool.find((other) => isNearDuplicate(info, other));
    }
    if (match) {
      dupes.push({ info, match });
      continue;
    }
    kept.push(info);
    if (info.exact) keptBySecond.set(info.t, [...(keptBySecond.get(info.t) ?? []), info]);
    else keptOther.push(info);
  }
  const published = kept.filter((i) => known.has(i.id));
  const accepted = kept.filter((i) => !known.has(i.id));

  const report = [];
  for (const { info, match } of dupes) {
    const movedTo = await moveToDuplicates(info);
    report.push(`${info.rel}  ->  trùng với  ${match.rel}\n    đã chuyển tới: ${movedTo}`);
  }
  if (report.length) {
    await writeFile(path.join(DUPES, 'report.txt'), `${report.join('\n')}\n`, { flag: 'a' });
  }

  // Bước 3: nén ảnh mới.
  const entries = new Map();
  for (const info of published) {
    const prev = known.get(info.id);
    const hasOutput =
      (await exists(path.join(OUT, 'full', `${info.id}.webp`))) && (await exists(path.join(OUT, 'thumb', `${info.id}.webp`)));
    if (hasOutput) entries.set(info.id, { ...prev, t: info.t, name: info.rel, album: info.album });
    else accepted.push(info); // thiếu file nén trên máy -> nén lại
  }
  await runPool(
    accepted,
    async (info) => {
      try {
        const { w, h } = await encode(info.file, info.id);
        entries.set(info.id, { id: info.id, w, h, t: info.t, name: info.rel, album: info.album });
      } catch (err) {
        failed.push({ file: path.relative(ROOT, info.file), reason: err.message.split('\n')[0] });
      }
    },
    'Nén ảnh mới',
  );

  // Ảnh có ngày xếp từ cũ đến mới, ảnh không rõ ngày nằm cuối.
  const sorted = [...entries.values()].sort(
    (a, b) => Number(!a.t) - Number(!b.t) || a.t.localeCompare(b.t) || (a.name ?? '').localeCompare(b.name ?? ''),
  );
  const undated = sorted.filter((p) => !p.t);
  const removed = [...known.values()].filter((p) => !entries.has(p.id));
  await writeFile(MANIFEST, JSON.stringify(sorted, null, 0).replaceAll('},{', '},\n{') + '\n');

  const added = sorted.filter((p) => !known.has(p.id)).length;
  console.log(
    `\nMới: ${added} · Đã có: ${sorted.length - added} · Trùng (đã chuyển ra ngoài): ${dupes.length} · ` +
      `File chép trùng: ${exactDupes} · Gỡ khỏi web: ${removed.length} · Lỗi: ${failed.length} · Tổng trên web: ${sorted.length}`,
  );
  if (dupes.length) {
    console.log(`\n${dupes.length} ảnh trùng, đã chuyển sang photos/duplicates/ (không xoá, bản giữ lại ở bên phải):`);
    for (const { info, match } of dupes.slice(0, 15)) console.log(`  - ${info.rel}  =  ${match.rel}`);
    if (dupes.length > 15) console.log(`  ... và ${dupes.length - 15} ảnh khác`);
    console.log('  Xem danh sách đầy đủ ở photos/duplicates/report.txt. Nếu có ảnh bị nhận nhầm,');
    console.log('  chép nó lại vào photos/originals/ rồi chạy: npm run photos:process -- --no-dedupe');
  }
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
  }
  if (added) console.log('\nBước tiếp theo: npm run photos:upload');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
