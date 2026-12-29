import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { groupByPart } from '../pages/BookPage.tsx';
import type { TocItem } from '../types.ts';

export function TocPanel({ bookId, toc, current, onClose }: { bookId: string; toc: TocItem[]; current: string; onClose: () => void }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.querySelector('.current')?.scrollIntoView({ block: 'center' });
  }, []);
  return (
    <aside className="drawer drawer-left toc" ref={ref}>
      <h2>目录</h2>
      {groupByPart(toc).map((g, gi) => (
        <div key={gi}>
          {g.part && <h3>{g.part}</h3>}
          {g.items.map((c) => (
            <Link key={c.id} to={`/book/${bookId}/read/${c.id}`} onClick={onClose} className={c.id === current ? 'current' : ''}>
              {c.title}
            </Link>
          ))}
        </div>
      ))}
    </aside>
  );
}
