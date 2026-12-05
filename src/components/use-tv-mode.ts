'use client';

import { usePathname } from 'next/navigation';

export function useTvMode() {
  const path = usePathname();
  return path === '/tv' || path.startsWith('/tv/');
}
