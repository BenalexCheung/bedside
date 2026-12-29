import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Cover } from '../components/Cover.tsx';
import { fetchBook } from '../lib/books.ts';
import { getProgress } from '../lib/local.ts';
import type { BookDetail, TocItem } from '../types.ts';

export function groupByPart(toc: TocItem[]) {
  const groups: { part?: string; items: TocItem[] }[] = [];
  for (const c of toc) {
    const last = groups.at(-1);
    if (last && last.part === c.part) last.items.push(c);
    else groups.push({ part: c.part, items: [c] });
  }
  return groups;
}

export function BookPage() {
  const { bookId = '' } = useParams();
  const [data, setData] = useState<{ book: BookDetail; toc: TocItem[] }>();
  const [showIntro, setShowIntro] = useState(false);
  useEffect(() => {
    fetchBook(bookId).then(setData);
  }, [bookId]);
  if (!data) return <div className="page loading">加载中…</div>;
  const { book, toc } = data;
  const progress = getProgress(bookId);
  const startId = progress?.chapterId ?? toc[0].id;

  return (
    <div className="page">
      <header className="topbar">
        <Link to="/" className="link">
          ← 书架
        </Link>
      </header>
      <main className="book">
        <section className="book-head">
          <Cover book={book} size="lg" />
          <div>
            <h1>{book.title}</h1>
            {book.subtitle && <p className="muted">{book.subtitle}</p>}
            <p>{book.author} 著</p>
            <p className="muted small">
              {book.chapterCount} 章 · {(book.words / 10000).toFixed(1)} 万字
              {book.tags?.length ? ` · ${book.tags.join(' / ')}` : ''}
            </p>
            <Link className="btn btn-primary" to={`/book/${bookId}/read/${startId}`}>
              {progress ? `继续阅读 · ${progress.percent}%` : '开始阅读'}
            </Link>
          </div>
        </section>

        {book.intro.length > 0 && (
          <section className={`intro ${showIntro ? 'open' : ''}`}>
            {book.intro.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
            <button className="link" onClick={() => setShowIntro(!showIntro)}>
              {showIntro ? '收起' : '展开全部'}
            </button>
          </section>
        )}

        <section className="toc">
          <h2>目录</h2>
          {groupByPart(toc).map((g, gi) => (
            <div key={gi}>
              {g.part && <h3>{g.part}</h3>}
              {g.items.map((c) => (
                <Link key={c.id} to={`/book/${bookId}/read/${c.id}`} className={c.id === progress?.chapterId ? 'current' : ''}>
                  <span>{c.title}</span>
                  <span className="muted small">{(c.words / 1000).toFixed(1)}k</span>
                </Link>
              ))}
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
