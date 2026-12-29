/**
 * “想法”在 GitHub Discussions 里的存储格式 —— 前端与 scripts/fetch-discussions.ts 共用。
 *
 * 一章 = 一个 Discussion
 *   标题: 《金钱风云》第一章 突如其来 [jinqian-fengyun/ch-003]
 *   正文: 说明文字 + 跳转链接
 *
 * 一条想法 = 一条 Discussion comment，正文对人类可读，在 GitHub 网页上也能正常看：
 *
 *   > 被划线的原文
 *
 *   用户写的想法
 *
 *   <!-- reader:{"v":1,"p":12,"s":5,"e":30} -->
 *
 * 回复 = comment 的 reply；点赞 = 👍 reaction。
 */
import type { Anchor, Thought } from '../types.ts';

export const discussionKey = (bookId: string, chapterId: string) => `${bookId}/${chapterId}`;
export const discussionTitle = (bookTitle: string, chapterTitle: string, key: string) =>
  `《${bookTitle}》${chapterTitle} [${key}]`;
export const KEY_IN_TITLE = /\[([\w-]+)\/(ch-\d{3})\]\s*$/;

const META_RE = /\n*<!--\s*reader:(\{.*?\})\s*-->\s*$/s;

/** 引用超过 maxQuote 字时只公开开头，以 “…” 结尾；阅读器按前缀 + 偏移定位 */
export function encodeThought(body: string, anchor?: Anchor, maxQuote = Infinity): string {
  const parts: string[] = [];
  if (anchor) {
    const quote = anchor.quote.length > maxQuote ? anchor.quote.slice(0, maxQuote) + '…' : anchor.quote;
    parts.push(quote.split('\n').map((l) => `> ${l}`).join('\n'));
  }
  parts.push(body.trim());
  if (anchor) parts.push(`<!-- reader:${JSON.stringify({ v: 1, p: anchor.p, s: anchor.s, e: anchor.e })} -->`);
  return parts.join('\n\n');
}

export function decodeThought(raw: string): { body: string; anchor?: Anchor } {
  const m = raw.match(META_RE);
  if (!m) return { body: raw.trim() };
  let meta: { p: number; s: number; e: number };
  try {
    meta = JSON.parse(m[1]);
  } catch {
    return { body: raw.trim() };
  }
  let rest = raw.slice(0, m.index).trim();
  const quoteLines: string[] = [];
  const lines = rest.split('\n');
  while (lines.length && lines[0].startsWith('>')) quoteLines.push(lines.shift()!.replace(/^>\s?/, ''));
  rest = lines.join('\n').trim();
  return { body: rest, anchor: { p: meta.p, s: meta.s, e: meta.e, quote: quoteLines.join('\n') } };
}

/** GraphQL 片段：读取一条 comment 所需的全部字段 */
export const COMMENT_FIELDS = /* GraphQL */ `
  id url body createdAt
  author { login avatarUrl }
  reactions(content: THUMBS_UP) { totalCount viewerHasReacted }
  replies(first: 50) { nodes { id body createdAt author { login avatarUrl } } }
`;

export interface RawComment {
  id: string;
  url: string;
  body: string;
  createdAt: string;
  author: { login: string; avatarUrl: string } | null;
  reactions: { totalCount: number; viewerHasReacted?: boolean };
  replies: { nodes: { id: string; body: string; createdAt: string; author: { login: string; avatarUrl: string } | null }[] };
}

const GHOST = { login: 'ghost', avatarUrl: 'https://avatars.githubusercontent.com/u/10137?v=4' };

export function toThought(c: RawComment, bookId: string, chapterId: string): Thought {
  const { body, anchor } = decodeThought(c.body);
  return {
    id: c.id,
    url: c.url,
    bookId,
    chapterId,
    anchor,
    body,
    author: c.author ?? GHOST,
    createdAt: c.createdAt,
    likes: c.reactions.totalCount,
    viewerHasLiked: c.reactions.viewerHasReacted,
    replies: c.replies.nodes.map((r) => ({ id: r.id, body: r.body, createdAt: r.createdAt, author: r.author ?? GHOST })),
  };
}
