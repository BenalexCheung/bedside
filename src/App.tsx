import { Route, Routes, useParams } from 'react-router-dom';
import { Shelf } from './pages/Shelf.tsx';
import { SearchPage } from './pages/SearchPage.tsx';
import { BookPage } from './pages/BookPage.tsx';
import { Reader } from './pages/Reader.tsx';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Shelf />} />
      <Route path="/search" element={<SearchPage />} />
      <Route path="/book/:bookId" element={<BookPage />} />
      <Route path="/book/:bookId/read/:chapterId" element={<ReaderForBook />} />
      <Route path="*" element={<Shelf />} />
    </Routes>
  );
}

/** 换书时整体重建阅读器，避免上一本书的状态残留 */
function ReaderForBook() {
  const { bookId } = useParams();
  return <Reader key={bookId} />;
}
