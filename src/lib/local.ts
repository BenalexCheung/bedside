/**
 * 私有数据：阅读进度、划线、阅读设置 —— 只存在浏览器里。
 * 后续可加一个 GistBackend，把这几个 key 同步到用户自己的 secret gist 实现多端同步。
 */
import type { Highlight, ReadingProgress, Thought } from '../types.ts';

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
const write = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

// 阅读进度
export const getProgress = (bookId: string) => read<ReadingProgress | null>(`progress:${bookId}`, null);
export const setProgress = (bookId: string, p: ReadingProgress) => write(`progress:${bookId}`, p);

// 划线
export const getHighlights = (bookId: string) => read<Highlight[]>(`highlights:${bookId}`, []);
export function addHighlight(h: Highlight) {
  write(`highlights:${h.bookId}`, [...getHighlights(h.bookId), h]);
}
export function removeHighlight(bookId: string, id: string) {
  write(`highlights:${bookId}`, getHighlights(bookId).filter((h) => h.id !== id));
}

// 未配置 GitHub 时的本地想法
export const getLocalThoughts = (bookId: string, chapterId: string) =>
  read<Thought[]>(`thoughts:${bookId}:${chapterId}`, []);
export const setLocalThoughts = (bookId: string, chapterId: string, list: Thought[]) =>
  write(`thoughts:${bookId}:${chapterId}`, list);

// 阅读设置
export interface ReaderSettings {
  fontSize: number;
  lineHeight: number;
  theme: 'paper' | 'white' | 'green' | 'dark';
  font: 'serif' | 'sans';
  width: number;
}
export const defaultSettings: ReaderSettings = { fontSize: 19, lineHeight: 1.9, theme: 'paper', font: 'serif', width: 720 };
export const getSettings = () => ({ ...defaultSettings, ...read<Partial<ReaderSettings>>('settings', {}) });
export const saveSettings = (s: ReaderSettings) => write('settings', s);
