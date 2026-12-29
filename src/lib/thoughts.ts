/**
 * 想法（公开笔记）的数据访问层。
 *
 * 读：
 *   - 已登录：GraphQL 实时读取该章 Discussion 的全部 comments
 *   - 未登录：读取构建时由 GitHub Action 生成的快照 data/notes/<book>/<chapter>.json
 *     （Discussions 没有匿名 API，快照让游客也能看到想法，且不消耗 API 配额）
 * 写：GraphQL mutation（addDiscussionComment / addDiscussionReply / addReaction）
 * 未配置 GitHub：全部退化为 localStorage。
 */
import { MAX_PUBLIC_QUOTE, config, dataUrl, githubEnabled } from '../config.ts';
import type { Anchor, Thought } from '../types.ts';
import { getToken, getViewer } from './auth.ts';
import { graphql } from './github.ts';
import { getLocalThoughts, setLocalThoughts } from './local.ts';
import { COMMENT_FIELDS, discussionKey, discussionTitle, encodeThought, toThought, type RawComment } from './noteFormat.ts';

export type ThoughtsSource = 'live' | 'snapshot' | 'local';

const idCache = new Map<string, string | null>();
const DISCUSSION_ID_KEY = (key: string) => `discussion:${key}`;

async function findDiscussionId(key: string): Promise<string | null> {
  if (idCache.has(key)) return idCache.get(key)!;
  const cached = localStorage.getItem(DISCUSSION_ID_KEY(key));
  if (cached) return cached;
  const data = await graphql<{ search: { nodes: { id: string; title: string }[] } }>(
    `query($q: String!) { search(type: DISCUSSION, query: $q, first: 5) { nodes { ... on Discussion { id title } } } }`,
    { q: `repo:${config.repo} in:title "[${key}]"` },
  );
  const hit = data.search.nodes.find((n) => n.title?.endsWith(`[${key}]`));
  idCache.set(key, hit?.id ?? null);
  if (hit) localStorage.setItem(DISCUSSION_ID_KEY(key), hit.id);
  return hit?.id ?? null;
}

let idsPromise: Promise<{ repoId: string; categoryId: string }> | null = null;
/** 按仓库名和分类名查出 GraphQL node id（只查一次） */
function resolveIds() {
  idsPromise ??= (async () => {
    const [owner, name] = config.repo!.split('/');
    const data = await graphql<{ repository: { id: string; discussionCategories: { nodes: { id: string; name: string }[] } } | null }>(
      `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) {
        id discussionCategories(first: 50) { nodes { id name } } } }`,
      { owner, name },
    );
    if (!data.repository) throw new Error(`找不到仓库 ${config.repo}`);
    const cat = data.repository.discussionCategories.nodes.find((c) => c.name === config.category);
    if (!cat) throw new Error(`仓库 ${config.repo} 还没有名为「${config.category}」的 Discussion 分类，请先在 GitHub 上创建`);
    return { repoId: data.repository.id, categoryId: cat.id };
  })().catch((e) => {
    idsPromise = null;
    throw e;
  });
  return idsPromise;
}

async function ensureDiscussion(key: string, bookTitle: string, chapterTitle: string): Promise<string> {
  const existing = await findDiscussionId(key);
  if (existing) return existing;
  const { repoId, categoryId } = await resolveIds();
  const link = `${location.origin}${location.pathname}#/book/${key.replace('/', '/read/')}`;
  const data = await graphql<{ createDiscussion: { discussion: { id: string } } }>(
    `mutation($repo: ID!, $cat: ID!, $title: String!, $body: String!) {
      createDiscussion(input: { repositoryId: $repo, categoryId: $cat, title: $title, body: $body }) { discussion { id } }
    }`,
    {
      repo: repoId,
      cat: categoryId,
      title: discussionTitle(bookTitle, chapterTitle, key),
      body: `本帖用于存放《${bookTitle}》${chapterTitle} 的读者想法，由阅读站自动创建。\n\n[在阅读器中打开](${link})`,
    },
  );
  const id = data.createDiscussion.discussion.id;
  idCache.set(key, id);
  localStorage.setItem(DISCUSSION_ID_KEY(key), id);
  return id;
}

export async function loadThoughts(bookId: string, chapterId: string): Promise<{ list: Thought[]; source: ThoughtsSource }> {
  if (!githubEnabled) return { list: getLocalThoughts(bookId, chapterId), source: 'local' };

  if (getToken()) {
    try {
      const id = await findDiscussionId(discussionKey(bookId, chapterId));
      if (!id) return { list: [], source: 'live' };
      const list: Thought[] = [];
      let after: string | null = null;
      do {
        const data: { node: { comments: { nodes: RawComment[]; pageInfo: { hasNextPage: boolean; endCursor: string } } } } =
          await graphql(
            `query($id: ID!, $after: String) { node(id: $id) { ... on Discussion {
              comments(first: 100, after: $after) { nodes { ${COMMENT_FIELDS} } pageInfo { hasNextPage endCursor } }
            } } }`,
            { id, after },
          );
        list.push(...data.node.comments.nodes.map((c) => toThought(c, bookId, chapterId)));
        after = data.node.comments.pageInfo.hasNextPage ? data.node.comments.pageInfo.endCursor : null;
      } while (after);
      return { list, source: 'live' };
    } catch (e) {
      console.warn('实时读取失败，回退到快照', e);
    }
  }

  const res = await fetch(dataUrl(`notes/${bookId}/${chapterId}.json`));
  return { list: res.ok ? await res.json() : [], source: 'snapshot' };
}

export async function addThought(opts: {
  bookId: string;
  bookTitle: string;
  chapterId: string;
  chapterTitle: string;
  body: string;
  anchor?: Anchor;
}): Promise<Thought> {
  const { bookId, chapterId } = opts;
  if (!githubEnabled) {
    const v = getViewer();
    const t: Thought = {
      id: crypto.randomUUID(),
      bookId,
      chapterId,
      anchor: opts.anchor,
      body: opts.body,
      author: v ?? { login: '我', avatarUrl: '' },
      createdAt: new Date().toISOString(),
      likes: 0,
      replies: [],
    };
    setLocalThoughts(bookId, chapterId, [...getLocalThoughts(bookId, chapterId), t]);
    return t;
  }
  const discussionId = await ensureDiscussion(discussionKey(bookId, chapterId), opts.bookTitle, opts.chapterTitle);
  const data = await graphql<{ addDiscussionComment: { comment: RawComment } }>(
    `mutation($id: ID!, $body: String!) { addDiscussionComment(input: { discussionId: $id, body: $body }) {
      comment { ${COMMENT_FIELDS} } } }`,
    { id: discussionId, body: encodeThought(opts.body, opts.anchor, MAX_PUBLIC_QUOTE) },
  );
  return toThought(data.addDiscussionComment.comment, bookId, chapterId);
}

export async function replyThought(bookId: string, chapterId: string, thought: Thought, body: string) {
  if (!githubEnabled) {
    const list = getLocalThoughts(bookId, chapterId).map((t) =>
      t.id === thought.id
        ? { ...t, replies: [...t.replies, { id: crypto.randomUUID(), body, createdAt: new Date().toISOString(), author: { login: '我', avatarUrl: '' } }] }
        : t,
    );
    setLocalThoughts(bookId, chapterId, list);
    return;
  }
  const discussionId = await findDiscussionId(discussionKey(bookId, chapterId));
  await graphql(
    `mutation($d: ID!, $r: ID!, $body: String!) { addDiscussionComment(input: { discussionId: $d, replyToId: $r, body: $body }) { comment { id } } }`,
    { d: discussionId, r: thought.id, body },
  );
}

export async function toggleLike(thought: Thought) {
  if (!githubEnabled) return;
  const op = thought.viewerHasLiked ? 'removeReaction' : 'addReaction';
  await graphql(`mutation($id: ID!) { ${op}(input: { subjectId: $id, content: THUMBS_UP }) { clientMutationId } }`, { id: thought.id });
}

export async function deleteThought(bookId: string, chapterId: string, thought: Thought) {
  if (!githubEnabled) {
    setLocalThoughts(bookId, chapterId, getLocalThoughts(bookId, chapterId).filter((t) => t.id !== thought.id));
    return;
  }
  await graphql(`mutation($id: ID!) { deleteDiscussionComment(input: { id: $id }) { clientMutationId } }`, { id: thought.id });
}
