import { useEffect, useState } from 'react';
import { getViewer, onAuthChange, type Viewer } from './auth.ts';

export function useViewer(): Viewer | null {
  const [viewer, setViewer] = useState(getViewer);
  useEffect(() => onAuthChange(setViewer), []);
  return viewer;
}
