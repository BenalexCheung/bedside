import { dataUrl } from '../config.ts';
import type { BookDetail, BookSummary, Chapter, TocItem } from '../types.ts';

const cache = new Map<string, Promise<unknown>>();
function getJSON<T>(path: string): Promise<T> {
  if (!cache.has(path)) {
    cache.set(
      path,
      fetch(dataUrl(path)).then((r) => {
        if (!r.ok) throw new Error(`加载失败：${path}`);
        return r.json();
      }),
    );
  }
  return cache.get(path) as Promise<T>;
}

export const fetchCatalog = () => getJSON<BookSummary[]>('books.json');
export const fetchBook = (id: string) => getJSON<{ book: BookDetail; toc: TocItem[] }>(`books/${id}/toc.json`);
export const fetchChapter = (bookId: string, chapterId: string) => getJSON<Chapter>(`books/${bookId}/${chapterId}.json`);

/** 全书进度：已读章节字数 + 当前章内进度 */
export function bookPercent(toc: TocItem[], chapterIndex: number, chapterFraction: number) {
  const total = toc.reduce((n, c) => n + c.words, 0) || 1;
  const before = toc.slice(0, chapterIndex).reduce((n, c) => n + c.words, 0);
  return Math.min(100, Math.round(((before + toc[chapterIndex].words * chapterFraction) / total) * 1000) / 10);
}
