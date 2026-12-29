/**
 * 全文搜索：纯前端逐段匹配。
 *
 * - 语料 data/books/<id>/search.json 在第一次搜索时才加载，之后缓存在内存
 * - 查询词与正文都经过“逐字繁→简 + 英文小写”归一化，所以简繁互通、不分大小写，
 *   且归一化前后长度一致，命中位置可以直接对应回原文
 * - 多个关键词用空格分隔，要求出现在同一段落
 */
import { dataUrl } from '../config.ts';
import { fetchBook, fetchCatalog } from './books.ts';

export interface SearchHit {
  bookId: string;
  bookTitle: string;
  chapterId: string;
  chapterTitle: string;
  p: number;
  s: number;
  e: number;
  snippet: { text: string; marks: [number, number][] };
}

export interface SearchResult {
  hits: SearchHit[];
  total: number;
  truncated: boolean;
}

type Corpus = { chapterId: string; chapterTitle: string; raw: string[]; norm: string[] }[];

let mapPromise: Promise<Record<string, string>> | null = null;
const loadMap = () =>
  (mapPromise ??= fetch(dataUrl('search-map.json')).then((r) => (r.ok ? r.json() : {}), () => ({})));

export function normalize(text: string, map: Record<string, string>) {
  let out = '';
  for (const ch of text) {
    const m = map[ch];
    out += m ?? (ch.length === 1 && ch >= 'A' && ch <= 'Z' ? ch.toLowerCase() : ch);
  }
  return out;
}

const corpora = new Map<string, Promise<Corpus>>();
function loadCorpus(bookId: string): Promise<Corpus> {
  if (!corpora.has(bookId)) {
    corpora.set(
      bookId,
      Promise.all([fetch(dataUrl(`books/${bookId}/search.json`)).then((r) => r.json()), fetchBook(bookId), loadMap()]).then(
        ([data, { toc }, map]: [[string, string[]][], Awaited<ReturnType<typeof fetchBook>>, Record<string, string>]) => {
          const titles = new Map(toc.map((c) => [c.id, c.title]));
          return data.map(([chapterId, raw]) => ({
            chapterId,
            chapterTitle: titles.get(chapterId) ?? chapterId,
            raw,
            norm: raw.map((p) => normalize(p, map)),
          }));
        },
      ),
    );
  }
  return corpora.get(bookId)!;
}

/** 预热：打开搜索框时就开始下载语料 */
export async function preloadSearch(bookIds?: string[]) {
  const ids = bookIds ?? (await fetchCatalog()).map((b) => b.id);
  ids.forEach((id) => void loadCorpus(id));
}

const CONTEXT_BEFORE = 24;
const CONTEXT_AFTER = 64;

export async function search(query: string, bookIds?: string[], limit = 300): Promise<SearchResult> {
  const map = await loadMap();
  const terms = [...new Set(normalize(query.trim(), map).split(/\s+/).filter(Boolean))];
  if (!terms.length) return { hits: [], total: 0, truncated: false };
  // 用最长的词定位命中位置，其余词只要求出现在同一段
  const [lead, ...rest] = terms.toSorted((a, b) => b.length - a.length);

  const catalog = await fetchCatalog();
  const books = bookIds ? catalog.filter((b) => bookIds.includes(b.id)) : catalog;
  const hits: SearchHit[] = [];
  let total = 0;

  for (const book of books) {
    const corpus = await loadCorpus(book.id);
    for (const ch of corpus) {
      ch.norm.forEach((norm, p) => {
        if (!norm || !rest.every((t) => norm.includes(t))) return;
        for (let at = norm.indexOf(lead); at >= 0; at = norm.indexOf(lead, at + lead.length)) {
          total++;
          if (hits.length >= limit) continue;
          const from = Math.max(0, at - CONTEXT_BEFORE);
          const to = Math.min(norm.length, at + lead.length + CONTEXT_AFTER);
          const window = norm.slice(from, to);
          const marks: [number, number][] = [];
          for (const t of terms) for (let i = window.indexOf(t); i >= 0; i = window.indexOf(t, i + t.length)) marks.push([i, i + t.length]);
          marks.sort((a, b) => a[0] - b[0]);
          hits.push({
            bookId: book.id,
            bookTitle: book.title,
            chapterId: ch.chapterId,
            chapterTitle: ch.chapterTitle,
            p,
            s: at,
            e: at + lead.length,
            snippet: { text: (from > 0 ? '…' : '') + ch.raw[p].slice(from, to) + (to < norm.length ? '…' : ''), marks: marks.map(([a, b]) => [a + (from > 0 ? 1 : 0), b + (from > 0 ? 1 : 0)]) },
          });
        }
      });
    }
  }
  return { hits, total, truncated: total > hits.length };
}
