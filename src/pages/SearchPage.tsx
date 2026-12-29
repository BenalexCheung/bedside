import { Link, useSearchParams } from 'react-router-dom';
import { SearchPanel } from '../components/SearchPanel.tsx';

export function SearchPage() {
  const [params] = useSearchParams();
  return (
    <div className="page narrow">
      <header className="topbar">
        <Link to="/" className="link">
          ← 书架
        </Link>
      </header>
      <SearchPanel initialQuery={params.get('q') ?? ''} autoFocus />
    </div>
  );
}
