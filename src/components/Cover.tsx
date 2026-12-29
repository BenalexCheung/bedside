import { dataUrl } from '../config.ts';
import type { BookSummary } from '../types.ts';

/** 有封面图用图，没有就生成一个排版封面 */
export function Cover({ book, size = 'md' }: { book: BookSummary; size?: 'sm' | 'md' | 'lg' }) {
  if (book.cover) return <img className={`cover cover-img cover-${size}`} src={dataUrl(book.cover)} alt={book.title} loading="lazy" />;
  return (
    <div className={`cover cover-${size}`} style={{ '--cover': book.coverColor ?? '#3d4a5c' } as React.CSSProperties}>
      <div className="cover-title">{book.title}</div>
      {book.subtitle && <div className="cover-sub">{book.subtitle}</div>}
      <div className="cover-author">{book.author}</div>
    </div>
  );
}
