/**
 * 把 epub 里引用的远程图片下载到书目录，避免外链失效。
 *
 *   node scripts/fetch-images.ts <bookId>
 *
 * 输出：
 *   books/<id>/img/remote-NNN.<ext>    下载的图片（按在书中出现的顺序编号）
 *   books/<id>/remote-images.json      { 原始地址: 本地相对路径 }，build-books 据此替换
 *
 * 已下载过的图片不会重复下载。
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';

const ROOT = new URL('..', import.meta.url).pathname;
const id = process.argv[2];
if (!id) {
  console.error('用法：node scripts/fetch-images.ts <bookId>');
  process.exit(1);
}
const dir = ['books', 'library'].map((d) => join(ROOT, d, id)).find((d) => existsSync(join(d, 'meta.json')));
if (!dir) {
  console.error(`找不到书：${id}`);
  process.exit(1);
}
const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
if (!meta.source.endsWith('.epub')) {
  console.error('只支持 epub 来源');
  process.exit(1);
}

const zip = unzipSync(readFileSync(join(dir, meta.source)));
const opfPath = strFromU8(zip['META-INF/container.xml']).match(/full-path="([^"]+)"/)![1];
const opf = strFromU8(zip[opfPath]);
const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
const manifest = new Map([...opf.matchAll(/<item\b[^>]*id="([^"]+)"[^>]*href="([^"]+)"/g)].map((m) => [m[1], opfDir + m[2]]));
const spine = [...opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"/g)].map((m) => manifest.get(m[1])!).filter(Boolean);

// 按阅读顺序收集远程图片地址
const urls: string[] = [];
for (const href of spine) {
  const file = zip[href] ?? zip[decodeURIComponent(href)];
  if (!file) continue;
  for (const m of strFromU8(file).matchAll(/<img\b[^>]*src="(https?:[^"]+)"/g)) if (!urls.includes(m[1])) urls.push(m[1]);
}

const mapPath = join(dir, 'remote-images.json');
const map: Record<string, string> = existsSync(mapPath) ? JSON.parse(readFileSync(mapPath, 'utf8')) : {};
mkdirSync(join(dir, 'img'), { recursive: true });

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' };
let downloaded = 0;
for (const [i, url] of urls.entries()) {
  if (map[url] && existsSync(join(dir, map[url]))) continue;
  const res = await fetch(url);
  if (!res.ok) {
    console.warn(`⚠ ${res.status} ${url}`);
    continue;
  }
  const type = (res.headers.get('content-type') ?? '').split(';')[0];
  const rel = `img/remote-${String(i + 1).padStart(3, '0')}.${EXT[type] ?? 'jpg'}`;
  writeFileSync(join(dir, rel), Buffer.from(await res.arrayBuffer()));
  map[url] = rel;
  downloaded++;
}
writeFileSync(mapPath, JSON.stringify(map, null, 2) + '\n');
console.log(`✓ ${id}：共 ${urls.length} 张远程图片，本次下载 ${downloaded} 张`);
