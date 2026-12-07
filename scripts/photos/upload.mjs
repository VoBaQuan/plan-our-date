// Upload ảnh đã nén trong photos/out/ lên Cloudflare R2. Ảnh đã có trên R2 sẽ được bỏ qua.
// Chạy: npm run photos:upload   (đọc thông tin đăng nhập từ .env.local)

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { S3Client, PutObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';

const ROOT = path.resolve(import.meta.dirname, '../..');
const OUT = path.join(ROOT, 'photos/out');
const FOLDERS = ['full', 'thumb'];
const CONCURRENCY = 8;

const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET } = process.env;
const missing = Object.entries({ R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET })
  .filter(([, v]) => !v)
  .map(([k]) => k);
if (missing.length) {
  console.error(`Thiếu biến môi trường trong .env.local: ${missing.join(', ')}`);
  process.exit(1);
}

const s3 = new S3Client({
  region: 'auto',
  endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
});

async function listRemote() {
  const keys = new Set();
  let token;
  do {
    const res = await s3.send(new ListObjectsV2Command({ Bucket: R2_BUCKET, ContinuationToken: token }));
    for (const o of res.Contents ?? []) keys.add(o.Key);
    token = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (token);
  return keys;
}

async function main() {
  const local = [];
  for (const folder of FOLDERS) {
    const names = await readdir(path.join(OUT, folder)).catch(() => []);
    for (const n of names) if (n.endsWith('.webp')) local.push(`${folder}/${n}`);
  }
  if (!local.length) {
    console.log('Chưa có ảnh nào trong photos/out/. Chạy npm run photos:process trước.');
    return;
  }

  console.log('Đang kiểm tra ảnh đã có trên R2...');
  const remote = await listRemote();
  const queue = local.filter((k) => !remote.has(k));
  const total = queue.length;
  console.log(`Local: ${local.length} file · Đã có trên R2: ${local.length - total} · Cần upload: ${total}`);

  let done = 0;
  const failed = [];
  async function worker() {
    while (queue.length) {
      const key = queue.shift();
      try {
        await s3.send(
          new PutObjectCommand({
            Bucket: R2_BUCKET,
            Key: key,
            Body: await readFile(path.join(OUT, key)),
            ContentType: 'image/webp',
            // Tên file là hash nội dung nên không bao giờ đổi -> cho trình duyệt cache 1 năm.
            CacheControl: 'public, max-age=31536000, immutable',
          }),
        );
      } catch (err) {
        failed.push(`${key}: ${err.message}`);
      }
      done++;
      if (done % 20 === 0 || done === total) process.stdout.write(`\r  ${done}/${total}`);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  if (total) console.log();

  if (failed.length) {
    console.log(`\n${failed.length} file lỗi (chạy lại lệnh để thử lại):`);
    for (const f of failed.slice(0, 20)) console.log(`  - ${f}`);
    process.exit(1);
  }
  console.log('Xong! Nhớ commit file public/photos.json rồi push để trang web cập nhật.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
