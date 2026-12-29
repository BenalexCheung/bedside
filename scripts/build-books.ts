/**
 * 把 books/<id>/ 下的源文件（txt 或 epub）切分成前端可直接加载的静态 JSON。
 *
 *   books/<id>/meta.json + book.txt | book.epub
 *        ↓
 *   public/data/books.json                     书架目录
 *   public/data/books/<id>/toc.json            书籍详情 + 目录
 *   public/data/books/<id>/ch-<nnn>.json       每章正文（段落数组）
 *   public/data/books/<id>/cover.jpg, img/*    epub 内的封面和插图
 *   public/data/books/<id>/search.json         全文搜索语料（只含正文段落，按需加载）
 *   public/data/search-map.json                逐字繁→简映射，用于简繁互通搜索
 *
 * 段落约定：普通段落是纯文本；插图段落是 `![图说](地址)`。txt 里的相对地址指向书目录下的文件，
 * 构建时会复制到输出目录。
 * 段落在章内的下标就是划线/想法的锚点，同一本书重新生成时要保证切分规则稳定。
 *
 * meta.json 字段：
 *   id, title, author, source       必填
 *   subtitle, coverColor, tags      可选
 *   order                           书架排序
 *   intro                           简介（不填则自动提取）
 *   strip                           要删掉的行（正则字符串数组），用于去水印
 *   skip                            要跳过的章节标题（epub）
 *   cover                           封面图（相对书目录，如 "cover.jpg"；epub 自动提取）
 *   partPattern, chapterPattern     额外的卷/章标题正则（txt），如 "^卷[一二三]+ " / "^\\d+\\.\\d+ "
 *   builtinHeadings                 false 时不使用内置的“第X章/前言/后记”等规则，只认上面两个正则
 *
 * 需要预处理的书（如 OCR 文本）可以在目录里放一个 prepare.ts，把原文清理成 book.txt。
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { join, posix, extname } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import * as OpenCC from 'opencc-js';

const ROOT = new URL('..', import.meta.url).pathname;
// books/：随仓库公开的书（公有领域示例）；library/：私有书库（独立的私有 git 仓库，不进本仓库）
const SOURCES = ['books', 'library'].map((d) => join(ROOT, d)).filter((d) => existsSync(d));
const OUT = join(ROOT, 'public', 'data');

interface BookMeta {
  id: string;
  title: string;
  subtitle?: string;
  author: string;
  source: string;
  order?: number;
  coverColor?: string;
  tags?: string[];
  intro?: string[];
  strip?: string[];
  skip?: string[];
  partPattern?: string;
  chapterPattern?: string;
  builtinHeadings?: boolean;
  cover?: string;
}

interface Chapter {
  id: string;
  index: number;
  title: string;
  part?: string;
  paragraphs: string[];
}

interface Parsed {
  intro: string[];
  chapters: Omit<Chapter, 'id' | 'index'>[];
  cover?: string; // 相对 books/<id>/ 的路径
}

const isImage = (p: string) => p.startsWith('![');
const countWords = (ps: string[]) => ps.reduce((n, p) => n + (isImage(p) ? 0 : p.length), 0);

/* ------------------------------------------------------------------ txt */

const NUM = '零〇一二三四五六七八九十百千两兩0-9';
const PART_RE = new RegExp(`^第[${NUM}]+(部分|部|卷|篇)[\\s　]*\\S*$`);
// “第N章 xx” 必须有序号；“前言/自序/后记…” 后面可直接跟标题（不能含句读，避免误伤正文）
const CHAPTER_RE = new RegExp(
  `^(第[${NUM}]+[章回节節](\\s.*)?|(前言|自序|序言|序|引子|楔子|开场白|開場白|序曲|后记|後記|尾声|尾聲|附录|附錄|致谢|致謝|作者简介|作者簡介)([\\s　]*[^，。！？：；、「」“”,.!?:;]{0,16})?)$`,
);
const BACK_MATTER = /^(后记|後記|尾声|尾聲|附录|附錄|致谢|致謝)/;
const AUTHOR_BIO = /^作者[简簡]介/;
const TOC_MARKER = /^目\s*[录錄]$/;
const END_MARKERS = [/^Table of Contents$/i];
const INDENT = /^[\t\u3000 ]/;

const clean = (line: string) => line.replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');

function parseTxt(meta: BookMeta, text: string): Parsed {
  const strip = (meta.strip ?? []).map((s) => new RegExp(s));
  const raw = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((l) => !strip.some((re) => re.test(l)));
  const lines = raw.map(clean);
  const extraPart = meta.partPattern ? new RegExp(meta.partPattern) : null;
  const extraChapter = meta.chapterPattern ? new RegExp(meta.chapterPattern) : null;
  const builtin = meta.builtinHeadings !== false;
  const isPart = (t: string) => (builtin && t.length <= 30 && PART_RE.test(t)) || (t.length <= 40 && !!extraPart?.test(t));
  const isChapter = (t: string) => (builtin && t.length <= 30 && CHAPTER_RE.test(t)) || (t.length <= 80 && !!extraChapter?.test(t));
  const isHeading = (t: string) => isPart(t) || isChapter(t);

  // 正文起点：第一个“行首无缩进”的章节标题（txt 里的目录项通常带缩进，正文标题不带）
  let start = raw.findIndex((l, i) => !INDENT.test(l) && isHeading(lines[i]));
  if (start < 0) start = 0;
  let end = lines.findIndex((l, i) => i > start && END_MARKERS.some((re) => re.test(l)));
  if (end < 0) end = lines.length;

  // 目录之前的内容作为简介候选（去掉书名/作者等行和目录本身）
  const tocAt = lines.findIndex((l) => TOC_MARKER.test(l));
  const skip = new Set([meta.title, meta.subtitle, `${meta.author} 著`, meta.author].filter(Boolean));
  const front = lines.slice(0, tocAt >= 0 && tocAt < start ? tocAt : 0).filter((l) => l && !skip.has(l));

  const chapters: Parsed['chapters'] = [];
  let part: string | undefined;
  let cur: Parsed['chapters'][number] | null = null;
  for (const line of lines.slice(start, end)) {
    if (!line) continue;
    if (isPart(line)) {
      part = line;
      continue;
    }
    if (isChapter(line)) {
      if (BACK_MATTER.test(line)) part = undefined;
      const title = line
        .replace(/[\s\u3000]+/g, ' ')
        .replace(/^(前言|自序|序言|引子|楔子|开场白|開場白|序曲|后记|後記|尾声|尾聲|附录|附錄)(?=[^\s])/, '$1 ');
      cur = { title, part, paragraphs: [] };
      chapters.push(cur);
      continue;
    }
    if (!cur) chapters.push((cur = { title: '正文', paragraphs: [] }));
    cur.paragraphs.push(line);
  }

  // 简介：优先用“作者简介”一节，其次用目录前的内容
  const bio = chapters.find((c) => AUTHOR_BIO.test(c.title));
  const intro = front.length ? front : bio ? [bio.title, ...bio.paragraphs] : [];
  return { intro: intro.slice(0, 40), chapters };
}

/* ----------------------------------------------------------------- epub */

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', hellip: '…', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’' };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
    e[0] === '#' ? String.fromCodePoint(parseInt(e.slice(e[1] === 'x' || e[1] === 'X' ? 2 : 1), e[1] === 'x' || e[1] === 'X' ? 16 : 10)) : (ENTITIES[e] ?? m),
  );
const textOf = (html: string) => decode(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/[ \t\r\n]+/g, ' ').trim();
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, 'i'))?.[1] ?? tag.match(new RegExp(`\\s${name}\\s*=\\s*'([^']*)'`, 'i'))?.[1];

function parseEpub(meta: BookMeta, buf: Uint8Array, outDir: string, srcDir: string): Parsed {
  // scripts/fetch-images.ts 下载的远程图片本地副本
  const mapPath = join(srcDir, 'remote-images.json');
  const remote: Record<string, string> = existsSync(mapPath) ? JSON.parse(readFileSync(mapPath, 'utf8')) : {};
  const zip = unzipSync(buf);
  const read = (p: string) => {
    const f = zip[p] ?? zip[decodeURIComponent(p)];
    if (!f) throw new Error(`epub 内缺少文件：${p}`);
    return f;
  };
  const container = strFromU8(read('META-INF/container.xml'));
  const opfPath = attr(container.match(/<rootfile\b[^>]*>/)![0], 'full-path')!;
  const opfDir = posix.dirname(opfPath);
  const opf = strFromU8(read(opfPath));
  const resolve = (base: string, href: string) => posix.normalize(posix.join(base, href.split('#')[0]));

  const manifest = new Map<string, { href: string; type: string; props?: string }>();
  for (const m of opf.matchAll(/<item\b[^>]*>/g)) {
    manifest.set(attr(m[0], 'id')!, { href: resolve(opfDir, attr(m[0], 'href')!), type: attr(m[0], 'media-type') ?? '', props: attr(m[0], 'properties') });
  }
  const spine = [...opf.matchAll(/<itemref\b[^>]*>/g)].map((m) => manifest.get(attr(m[0], 'idref')!)!).filter(Boolean);

  // 目录标题：EPUB2 toc.ncx 或 EPUB3 nav.xhtml
  const titles = new Map<string, string>();
  const ncx = [...manifest.values()].find((i) => i.type === 'application/x-dtbncx+xml');
  if (ncx) {
    const xml = strFromU8(read(ncx.href));
    for (const np of xml.matchAll(/<navPoint\b[\s\S]*?<text>([\s\S]*?)<\/text>[\s\S]*?<content\b[^>]*src="([^"]+)"/g)) {
      const href = resolve(posix.dirname(ncx.href), np[2]);
      if (!titles.has(href)) titles.set(href, textOf(np[1]));
    }
  }
  const nav = [...manifest.values()].find((i) => i.props?.includes('nav'));
  if (nav && !titles.size) {
    const html = strFromU8(read(nav.href));
    for (const a of html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
      const href = resolve(posix.dirname(nav.href), a[1]);
      if (!titles.has(href)) titles.set(href, textOf(a[2]));
    }
  }

  // 封面
  let cover: string | undefined;
  const coverId = opf.match(/<meta\b[^>]*name="cover"[^>]*>/)?.[0];
  const coverItem =
    [...manifest.values()].find((i) => i.props?.includes('cover-image')) ??
    (coverId ? manifest.get(attr(coverId, 'content')!) ?? [...manifest.values()].find((i) => i.href.endsWith('/' + attr(coverId, 'content'))) : undefined);
  if (coverItem?.type.startsWith('image/')) {
    cover = `cover${extname(coverItem.href)}`;
    writeFileSync(join(outDir, cover), read(coverItem.href));
  }

  // 正文
  const skip = new Set(meta.skip ?? []);
  const chapters: Parsed['chapters'] = [];
  let imgN = 0;
  for (const item of spine) {
    if (!item.type.includes('html')) continue;
    const html = strFromU8(read(item.href));
    const body = html.match(/<body\b[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? html;
    const heading = body.match(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/i);
    const title = titles.get(item.href) ?? (heading ? textOf(heading[1]) : '');
    if (skip.has(title)) continue;

    const paragraphs: string[] = [];
    let skippedTitle = false;
    for (const m of body.matchAll(/<(h[1-6]|p|li|blockquote)\b([^>]*)>([\s\S]*?)<\/\1>|<img\b[^>]*>/gi)) {
      if (m[0].startsWith('<img')) {
        let src = attr(m[0], 'src');
        if (src && remote[src] && existsSync(join(srcDir, remote[src]))) {
          const rel = remote[src];
          mkdirSync(join(outDir, posix.dirname(rel)), { recursive: true });
          writeFileSync(join(outDir, rel), readFileSync(join(srcDir, rel)));
          src = `books/${meta.id}/${rel}`;
        }
        if (!src) continue;
        if (!/^(https?:|books\/)/.test(src)) {
          const inner = resolve(posix.dirname(item.href), src);
          mkdirSync(join(outDir, 'img'), { recursive: true });
          const name = `img/${String(++imgN).padStart(3, '0')}${extname(inner)}`;
          writeFileSync(join(outDir, name), read(inner));
          src = `books/${meta.id}/${name}`;
        }
        paragraphs.push(`![](${src})`);
        continue;
      }
      const [, tag, attrs, inner] = m;
      // 嵌在 <p> 里的图片
      if (/<img\b/i.test(inner)) continue;
      const t = textOf(inner);
      if (!t) continue;
      if (/^h/i.test(tag) && !skippedTitle && t === textOf(heading?.[1] ?? '')) {
        skippedTitle = true;
        continue;
      }
      // 图说并入上一张图
      const last = paragraphs.at(-1);
      if (/tushuo|caption/i.test(attrs) && last?.startsWith('![](')) {
        paragraphs[paragraphs.length - 1] = `![${t.replace(/[[\]]/g, '')}]${last.slice(3)}`;
        continue;
      }
      paragraphs.push(t);
    }
    if (!paragraphs.filter((p) => !isImage(p)).length) continue;
    chapters.push({ title: title || `第 ${chapters.length + 1} 节`, part: undefined, paragraphs });
  }

  const desc = opf.match(/<dc:description[^>]*>([\s\S]*?)<\/dc:description>/)?.[1];
  const intro = desc ? textOf(decode(desc)).split(/\n+/).filter(Boolean) : [];
  return { intro, chapters, cover };
}

/* ----------------------------------------------------------------- main */

function main() {
  if (existsSync(join(OUT, 'books'))) rmSync(join(OUT, 'books'), { recursive: true });
  mkdirSync(join(OUT, 'books'), { recursive: true });

  const catalog = [];
  const corpusChars = new Set<string>();
  const dirs = SOURCES.flatMap((root) => readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => ({ root, name: d.name })));
  for (const dir of dirs) {
    const SRC = dir.root;
    const metaPath = join(SRC, dir.name, 'meta.json');
    if (!existsSync(metaPath)) continue;
    const meta: BookMeta = JSON.parse(readFileSync(metaPath, 'utf8'));
    const bookDir = join(OUT, 'books', meta.id);
    mkdirSync(bookDir, { recursive: true });

    const file = join(SRC, dir.name, meta.source);
    const parsed = meta.source.endsWith('.epub') ? parseEpub(meta, readFileSync(file), bookDir, join(SRC, dir.name)) : parseTxt(meta, readFileSync(file, 'utf8'));

    // txt 中引用书目录下的图片：复制到输出目录并改写地址
    const srcDir = join(SRC, dir.name);
    for (const c of parsed.chapters) {
      c.paragraphs = c.paragraphs.map((p) => {
        const m = p.match(/^!\[([^\]]*)\]\((.+)\)$/s);
        if (!m || /^(https?:|books\/)/.test(m[2])) return p;
        mkdirSync(join(bookDir, posix.dirname(m[2])), { recursive: true });
        writeFileSync(join(bookDir, m[2]), readFileSync(join(srcDir, m[2])));
        return `![${m[1]}](books/${meta.id}/${m[2]})`;
      });
    }
    if (meta.cover && !parsed.cover) {
      parsed.cover = `cover${extname(meta.cover)}`;
      writeFileSync(join(bookDir, parsed.cover), readFileSync(join(srcDir, meta.cover)));
    }

    const chapters: Chapter[] = parsed.chapters.map((c, index) => ({ ...c, id: `ch-${String(index + 1).padStart(3, '0')}`, index }));
    for (const ch of chapters) writeFileSync(join(bookDir, `${ch.id}.json`), JSON.stringify(ch));
    const toc = chapters.map(({ id, index, title, part, paragraphs }) => ({ id, index, title, part, words: countWords(paragraphs) }));
    const words = toc.reduce((n, c) => n + c.words, 0);

    const { source: _s, strip: _st, skip: _sk, partPattern: _pp, chapterPattern: _cp, builtinHeadings: _bh, cover: _c, intro: introOverride, ...publicMeta } = meta;
    const book = {
      ...publicMeta,
      cover: parsed.cover ? `books/${meta.id}/${parsed.cover}` : undefined,
      intro: introOverride ?? parsed.intro,
      words,
      chapterCount: chapters.length,
    };
    writeFileSync(join(bookDir, 'toc.json'), JSON.stringify({ book, toc }));

    // 搜索语料：[章节 id, 段落[]]，非正文段落置空以保持下标与章节文件一致
    const search = chapters.map((c) => [c.id, c.paragraphs.map((p) => (isImage(p) ? '' : p))]);
    writeFileSync(join(bookDir, 'search.json'), JSON.stringify(search));
    for (const c of chapters) for (const p of c.paragraphs) if (!isImage(p)) for (const ch of p) corpusChars.add(ch);
    catalog.push(book);
    const images = chapters.reduce((n, c) => n + c.paragraphs.filter(isImage).length, 0);
    console.log(`✓ ${meta.title}: ${chapters.length} 章, ${words.toLocaleString()} 字${images ? `, ${images} 张图` : ''}`);
  }
  catalog.sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.title.localeCompare(b.title, 'zh'));
  writeFileSync(join(OUT, 'books.json'), JSON.stringify(catalog.map(({ intro: _i, ...b }) => b)));
  writeFileSync(join(OUT, 'search-map.json'), JSON.stringify(buildCharMap(corpusChars)));
}

/**
 * 逐字“繁→简”映射：覆盖语料里出现的繁体字，以及语料里简体字对应的繁体写法
 * （这样在简体书里用繁体搜索也能命中）。逐字映射保证归一化前后字符位置不变。
 */
function buildCharMap(chars: Set<string>) {
  const t2s = OpenCC.Converter({ from: 'hk', to: 'cn' });
  const s2t = OpenCC.Converter({ from: 'cn', to: 'hk' });
  const tw2s = OpenCC.Converter({ from: 'tw', to: 'cn' });
  const map: Record<string, string> = {};
  const add = (from: string, to: string) => {
    if (from !== to && [...from].length === 1 && [...to].length === 1 && !(from in map)) map[from] = to;
  };
  for (const c of chars) {
    if (!/[\u3400-\u9fff\uf900-\ufaff]/.test(c)) continue;
    add(c, t2s(c));
    add(c, tw2s(c));
    const simp = map[c] ?? c;
    for (const t of [s2t(simp)]) add(t, simp);
  }
  return map;
}

main();
