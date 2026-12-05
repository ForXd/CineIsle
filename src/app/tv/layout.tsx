import type { ReactNode } from 'react';
import './tv.css';

export const metadata = { title: '电视节目单 · 映屿 CineIsle' };

export default function TelevisionLayout({ children }: { children: ReactNode }) {
  return <div className="tv-mode">{children}</div>;
}
