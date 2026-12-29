export interface BookSummary {
  id: string;
  title: string;
  subtitle?: string;
  author: string;
  coverColor?: string;
  cover?: string; // 相对 data/ 的封面图路径
  order?: number;
  tags?: string[];
  words: number;
  chapterCount: number;
}

export interface BookDetail extends BookSummary {
  intro: string[];
}

export interface TocItem {
  id: string;
  index: number;
  title: string;
  part?: string;
  words: number;
}

export interface Chapter {
  id: string;
  index: number;
  title: string;
  part?: string;
  paragraphs: string[];
}

/** 文本锚点：章内段落下标 + 段内字符区间 + 原文（用于段落改动后的模糊重定位） */
export interface Anchor {
  p: number;
  s: number;
  e: number;
  quote: string;
}

/** 划线：私有数据，存在本地（可扩展为同步到用户自己的 Gist） */
export interface Highlight {
  id: string;
  bookId: string;
  chapterId: string;
  anchor: Anchor;
  color: 'yellow' | 'blue' | 'red';
  createdAt: string;
}

/** 想法：公开数据，存为 GitHub Discussion 的评论 */
export interface Thought {
  id: string; // Discussion comment node id
  bookId: string;
  chapterId: string;
  anchor?: Anchor; // 无锚点 = 章节评论
  body: string;
  author: { login: string; avatarUrl: string };
  createdAt: string;
  likes: number;
  viewerHasLiked?: boolean;
  replies: { id: string; body: string; author: { login: string; avatarUrl: string }; createdAt: string }[];
  url?: string;
}

export interface ReadingProgress {
  chapterId: string;
  paragraph: number;
  percent: number; // 全书进度 0-100
  updatedAt: string;
}
