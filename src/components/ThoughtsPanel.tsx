import { useState } from 'react';
import { githubEnabled, loginEnabled } from '../config.ts';
import { login } from '../lib/auth.ts';
import { addThought, deleteThought, replyThought, toggleLike, type ThoughtsSource } from '../lib/thoughts.ts';
import { useViewer } from '../lib/useAuth.ts';
import type { Anchor, BookDetail, Chapter, Thought } from '../types.ts';

const SOURCE_LABEL: Record<ThoughtsSource, string> = {
  live: '实时 · GitHub Discussions',
  snapshot: '快照 · 登录后查看最新',
  local: '仅保存在本机',
};

function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return '刚刚';
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} 天前`;
  return new Date(iso).toLocaleDateString('zh-CN');
}

export function ThoughtsPanel(props: {
  book: BookDetail;
  chapter: Chapter;
  thoughts: { list: Thought[]; source: ThoughtsSource };
  focusP: number | null;
  compose: Anchor | null | undefined;
  onCompose: (a: Anchor | null | undefined) => void;
  onClearFocus: () => void;
  onChanged: () => void;
  onClose: () => void;
}) {
  const { book, chapter, thoughts, focusP, compose } = props;
  const viewer = useViewer();
  const needLogin = githubEnabled && !viewer;
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const list = (focusP == null ? thoughts.list : thoughts.list.filter((t) => t.anchor?.p === focusP)).toSorted(
    (a, b) => b.likes - a.likes || b.createdAt.localeCompare(a.createdAt),
  );

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
      props.onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submit = () =>
    run(async () => {
      await addThought({ bookId: book.id, bookTitle: book.title, chapterId: chapter.id, chapterTitle: chapter.title, body: text, anchor: compose ?? undefined });
      setText('');
      props.onCompose(undefined);
    });

  return (
    <aside className="drawer drawer-right thoughts">
      <header>
        <h2>{focusP == null ? '本章想法' : '段落想法'}</h2>
        {focusP != null && (
          <button className="link" onClick={props.onClearFocus}>
            查看全部
          </button>
        )}
        <button className="link close" onClick={props.onClose} aria-label="关闭">
          ✕
        </button>
      </header>
      <p className="muted small">{SOURCE_LABEL[thoughts.source]}</p>

      {compose !== undefined ? (
        <div className="composer">
          {compose && <blockquote>{compose.quote}</blockquote>}
          {needLogin ? (
            <p>
              想法会公开发布到 GitHub Discussions。
              {loginEnabled && (
                <button className="btn btn-primary" onClick={login}>
                  GitHub 登录
                </button>
              )}
            </p>
          ) : (
            <>
              <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="写下你的想法…（支持 Markdown）" rows={4} />
              <div className="actions">
                <button className="link" onClick={() => props.onCompose(undefined)}>
                  取消
                </button>
                <button className="btn btn-primary" disabled={!text.trim() || busy} onClick={submit}>
                  {busy ? '发布中…' : '发布'}
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <button className="btn compose-btn" onClick={() => props.onCompose(null)}>
          写本章想法
        </button>
      )}
      {error && <p className="error">{error}</p>}

      {list.length === 0 && <p className="muted empty">还没有想法，来写第一条吧</p>}
      {list.map((t) => (
        <ThoughtItem key={t.id} t={t} mine={viewer?.login === t.author.login || thoughts.source === 'local'} busy={busy} run={run} chapterId={chapter.id} bookId={book.id} canWrite={!needLogin} />
      ))}
    </aside>
  );
}

function ThoughtItem({ t, mine, busy, run, bookId, chapterId, canWrite }: {
  t: Thought;
  mine: boolean;
  busy: boolean;
  run: (fn: () => Promise<unknown>) => void;
  bookId: string;
  chapterId: string;
  canWrite: boolean;
}) {
  const [replying, setReplying] = useState(false);
  const [reply, setReply] = useState('');
  return (
    <div className="thought">
      <div className="who">
        {t.author.avatarUrl ? <img src={t.author.avatarUrl} alt="" /> : <span className="avatar" />}
        <b>{t.author.login}</b>
        <span className="muted small">{timeAgo(t.createdAt)}</span>
      </div>
      {t.anchor && <blockquote>{t.anchor.quote}</blockquote>}
      <div className="body">{t.body}</div>
      <div className="ops">
        <button className={`link ${t.viewerHasLiked ? 'on' : ''}`} disabled={!canWrite || busy || !githubEnabled} onClick={() => run(() => toggleLike(t))}>
          👍 {t.likes || ''}
        </button>
        {canWrite && (
          <button className="link" onClick={() => setReplying(!replying)}>
            回复 {t.replies.length || ''}
          </button>
        )}
        {t.url && (
          <a className="link" href={t.url} target="_blank" rel="noreferrer">
            GitHub
          </a>
        )}
        {mine && (
          <button className="link" disabled={busy} onClick={() => confirm('删除这条想法？') && run(() => deleteThought(bookId, chapterId, t))}>
            删除
          </button>
        )}
      </div>
      {t.replies.length > 0 && (
        <div className="replies">
          {t.replies.map((r) => (
            <div key={r.id}>
              <b>{r.author.login}</b>：{r.body}
            </div>
          ))}
        </div>
      )}
      {replying && (
        <div className="reply-box">
          <input value={reply} onChange={(e) => setReply(e.target.value)} placeholder="回复…" />
          <button
            className="btn"
            disabled={!reply.trim() || busy}
            onClick={() =>
              run(async () => {
                await replyThought(bookId, chapterId, t, reply);
                setReply('');
                setReplying(false);
              })
            }
          >
            发送
          </button>
        </div>
      )}
    </div>
  );
}
