/**
 * 构建时把 Discussions 里的想法导出成静态 JSON，供未登录游客读取。
 *
 *   GITHUB_TOKEN=xxx GH_REPO=owner/name [GH_CATEGORY='Reading Notes'] node scripts/fetch-discussions.ts
 *
 * 输出：
 *   public/data/notes/<bookId>/<chapterId>.json   该章所有想法
 *   public/data/notes/<bookId>/index.json         { chapterId: { total, byParagraph: { p: n } } }
 *
 * 在 GitHub Actions 中由 discussion / discussion_comment 事件触发重新部署，保持快照新鲜。
 * 读取失败（没有权限、仓库没开 Discussions 等）只告警并跳过，不影响网站构建。
 */
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { COMMENT_FIELDS, KEY_IN_TITLE, toThought, type RawComment } from '../src/lib/noteFormat.ts';
import type { Thought } from '../src/types.ts';

const token = process.env.GITHUB_TOKEN;
const repo = process.env.GH_REPO ?? process.env.VITE_GH_REPO;
const category = process.env.GH_CATEGORY || process.env.VITE_GH_CATEGORY || 'Reading Notes';
const OUT = join(new URL('..', import.meta.url).pathname, 'public', 'data', 'notes');

if (!token || !repo) {
  console.log('跳过想法快照：未设置 GITHUB_TOKEN / GH_REPO');
  process.exit(0);
}
const [owner, name] = repo.split('/');

async function gql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`${res.status} ${json.message ?? ''}`);
  if (json.errors) throw new Error(json.errors.map((e: { message: string }) => e.message).join('; '));
  return json.data;
}

interface Page<T> {
  nodes: T[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

async function main() {
  const byChapter = new Map<string, Thought[]>();
  let after: string | null = null;
  do {
    const data: { repository: { discussions: Page<{ id: string; title: string; category: { name: string }; comments: Page<RawComment> }> } } = await gql(
      `query($owner: String!, $name: String!, $after: String) {
        repository(owner: $owner, name: $name) {
          discussions(first: 50, after: $after) {
            nodes { id title category { name } comments(first: 100) { nodes { ${COMMENT_FIELDS} } pageInfo { hasNextPage endCursor } } }
            pageInfo { hasNextPage endCursor }
          }
        }
      }`,
      { owner, name, after },
    );
    for (const d of data.repository.discussions.nodes) {
      if (d.category.name !== category) continue;
      const m = d.title.match(KEY_IN_TITLE);
      if (!m) continue;
      const [, bookId, chapterId] = m;
      const comments = [...d.comments.nodes];
      let cAfter = d.comments.pageInfo.hasNextPage ? d.comments.pageInfo.endCursor : null;
      while (cAfter) {
        const more: { node: { comments: Page<RawComment> } } = await gql(
          `query($id: ID!, $after: String) { node(id: $id) { ... on Discussion {
            comments(first: 100, after: $after) { nodes { ${COMMENT_FIELDS} } pageInfo { hasNextPage endCursor } } } } }`,
          { id: d.id, after: cAfter },
        );
        comments.push(...more.node.comments.nodes);
        cAfter = more.node.comments.pageInfo.hasNextPage ? more.node.comments.pageInfo.endCursor : null;
      }
      // 并发创建可能产生同 key 的重复帖，这里合并
      const k = `${bookId}/${chapterId}`;
      byChapter.set(k, [...(byChapter.get(k) ?? []), ...comments.map((c) => toThought(c, bookId, chapterId))]);
    }
    after = data.repository.discussions.pageInfo.hasNextPage ? data.repository.discussions.pageInfo.endCursor : null;
  } while (after);

  if (existsSync(OUT)) rmSync(OUT, { recursive: true });
  const indexes = new Map<string, Record<string, { total: number; byParagraph: Record<number, number> }>>();
  for (const [k, list] of byChapter) {
    const [bookId, chapterId] = k.split('/');
    mkdirSync(join(OUT, bookId), { recursive: true });
    // 快照是给游客看的，去掉与具体 token 相关的字段
    const clean = list.map(({ viewerHasLiked: _v, ...t }) => t);
    writeFileSync(join(OUT, bookId, `${chapterId}.json`), JSON.stringify(clean));
    const byParagraph: Record<number, number> = {};
    for (const t of list) if (t.anchor) byParagraph[t.anchor.p] = (byParagraph[t.anchor.p] ?? 0) + 1;
    const idx = indexes.get(bookId) ?? {};
    idx[chapterId] = { total: list.length, byParagraph };
    indexes.set(bookId, idx);
  }
  for (const [bookId, idx] of indexes) writeFileSync(join(OUT, bookId, 'index.json'), JSON.stringify(idx));
  console.log(`✓ 想法快照：${byChapter.size} 个章节，${[...byChapter.values()].reduce((n, l) => n + l.length, 0)} 条想法`);
}

main().catch((e) => {
  console.warn(`⚠ 跳过想法快照：${(e as Error).message}`);
});
