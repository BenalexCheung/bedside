import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { SITE_NAME } from '../config.ts';
import { Account } from '../components/Account.tsx';
import { Cover } from '../components/Cover.tsx';
import { fetchCatalog } from '../lib/books.ts';
import { getProgress } from '../lib/local.ts';
import type { BookSummary } from '../types.ts';

export function Shelf() {
  const [books, setBooks] = useState<BookSummary[] | null>(null);
  const [error, setError] = useState<string>();
  const navigate = useNavigate();
  useEffect(() => {
    fetchCatalog().then(setBooks, (e) => setError(e.message));
  }, []);

  return (
    <div className="page">
      <header className="topbar">
        <h1 className="brand">{SITE_NAME}</h1>
        <form
          className="shelf-search"
          onSubmit={(e) => {
            e.preventDefault();
            const q = new FormData(e.currentTarget).get('q');
            navigate(`/search?q=${encodeURIComponent(String(q ?? ''))}`);
          }}
        >
          <input name="q" type="search" placeholder="搜索书中内容" />
        </form>
        <Account />
      </header>
      <main className="shelf">
        {error && <p className="muted">{error}（先运行 pnpm books 生成书籍数据）</p>}
        {books?.map((b) => {
          const p = getProgress(b.id);
          return (
            <Link key={b.id} to={`/book/${b.id}`} className="shelf-item">
              <Cover book={b} />
              <div className="shelf-title">{b.title}</div>
              <div className="muted small">{p ? `已读 ${p.percent}%` : b.author}</div>
            </Link>
          );
        })}
      </main>
      <footer className="disclaimer">
        本站为个人阅读器，书籍版权归原作者及出版方所有，仅供个人阅读，请勿转载传播。想法公开发布于 GitHub Discussions。
      </footer>
    </div>
  );
}
