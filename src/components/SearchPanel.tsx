import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { preloadSearch, search, type SearchHit, type SearchResult } from '../lib/search.ts';

function Snippet({ text, marks }: SearchHit['snippet']) {
  const out: React.ReactNode[] = [];
  let pos = 0;
  for (const [a, b] of marks) {
    if (a < pos) continue; // 重叠的标记跳过
    out.push(text.slice(pos, a), <mark key={a}>{text.slice(a, b)}</mark>);
    pos = b;
  }
  out.push(text.slice(pos));
  return <>{out}</>;
}

/** 搜索框 + 结果列表。scope 为当前书时可切换“全部书籍” */
export function SearchPanel({ scope, initialQuery = '', autoFocus, onPick }: {
  scope?: { bookId: string; title: string };
  initialQuery?: string;
  autoFocus?: boolean;
  onPick?: () => void;
}) {
  const navigate = useNavigate();
  const [q, setQ] = useState(initialQuery);
  const [onlyThis, setOnlyThis] = useState(Boolean(scope));
  const [result, setResult] = useState<SearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  const bookIds = onlyThis && scope ? [scope.bookId] : undefined; // undefined = 全部书籍

  useEffect(() => void preloadSearch(bookIds), [onlyThis]);

  useEffect(() => {
    const query = q.trim();
    if (!query) {
      setResult(null);
      return;
    }
    const id = ++seq.current;
    setLoading(true);
    const t = setTimeout(async () => {
      const r = await search(query, bookIds);
      if (id === seq.current) {
        setResult(r);
        setLoading(false);
      }
    }, 180);
    return () => clearTimeout(t);
  }, [q, onlyThis]);

  // 按 书 → 章 分组
  const groups = useMemo(() => {
    const g: { key: string; label: string; hits: SearchHit[] }[] = [];
    for (const h of result?.hits ?? []) {
      const key = `${h.bookId}/${h.chapterId}`;
      const last = g.at(-1);
      if (last?.key === key) last.hits.push(h);
      else g.push({ key, label: !bookIds ? `《${h.bookTitle}》${h.chapterTitle}` : h.chapterTitle, hits: [h] });
    }
    return g;
  }, [result]);

  const open = (h: SearchHit) => {
    const params = new URLSearchParams({ p: String(h.p), s: String(h.s), e: String(h.e) });
    navigate(`/book/${h.bookId}/read/${h.chapterId}?${params}`);
    onPick?.();
  };

  return (
    <div className="search">
      <div className="search-input">
        <input
          type="search"
          value={q}
          autoFocus={autoFocus}
          onChange={(e) => setQ(e.target.value)}
          placeholder={onlyThis && scope ? `在《${scope.title}》中搜索` : '搜索全部书籍'}
          onKeyDown={(e) => e.key === 'Enter' && result?.hits[0] && open(result.hits[0])}
        />
        {scope && (
          <label className="small muted">
            <input type="checkbox" checked={!onlyThis} onChange={(e) => setOnlyThis(!e.target.checked)} /> 全部书籍
          </label>
        )}
      </div>
      <p className="muted small search-status">
        {loading
          ? '搜索中…'
          : result
            ? result.total
              ? `共 ${result.total} 处${result.truncated ? `，显示前 ${result.hits.length} 处` : ''}`
              : '没有找到'
            : '支持简繁互通；多个关键词用空格分隔'}
      </p>
      {groups.map((g) => (
        <section key={g.key} className="search-group">
          <h3>
            {g.label} <span className="muted small">{g.hits.length}</span>
          </h3>
          {g.hits.map((h) => (
            <button key={`${h.p}-${h.s}`} className="search-hit" onClick={() => open(h)}>
              <Snippet {...h.snippet} />
            </button>
          ))}
        </section>
      ))}
    </div>
  );
}
