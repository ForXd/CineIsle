'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

const controls = 'a[href],button,input,textarea,select,summary,[tabindex]';

function visible(element: HTMLElement) {
  return (
    element.tabIndex >= 0 &&
    !element.matches(':disabled,[aria-disabled="true"]') &&
    !element.closest('[inert],[aria-hidden="true"]') &&
    element.getClientRects().length > 0 &&
    getComputedStyle(element).visibility === 'visible'
  );
}

function nextControl(current: HTMLElement, candidates: HTMLElement[], key: string) {
  if (!candidates.includes(current))
    return (
      candidates.find((item) => item.hasAttribute('data-remote-start')) ??
      candidates.find((item) => item.matches('[aria-current="page"]')) ??
      candidates[0]
    );
  const horizontal = key === 'ArrowRight' || key === 'ArrowLeft';
  const sign = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1;
  const rail = current.closest('[data-remote-row]');
  if (horizontal && rail) {
    const row = candidates.filter((item) => rail.contains(item));
    return row[row.indexOf(current) + sign];
  }
  const origin = current.getBoundingClientRect();
  let best: HTMLElement | undefined;
  let bestScore = Infinity;
  for (const item of candidates) {
    const box = item.getBoundingClientRect();
    if (item === current || current.contains(item)) continue;
    const targetRail = item.closest('[data-remote-row]');
    if (targetRail && targetRail !== rail) {
      const bounds = targetRail.getBoundingClientRect();
      if (box.right <= bounds.left || box.left >= bounds.right) continue;
    }
    const dx = box.left + box.width / 2 - origin.left - origin.width / 2;
    const dy = box.top + box.height / 2 - origin.top - origin.height / 2;
    const forward = sign * (horizontal ? dx : dy);
    const sideways = Math.abs(horizontal ? dy : dx);
    if (forward < 1 || sideways > forward * 2) continue;
    const score = forward + sideways * 3;
    if (score < bestScore) {
      bestScore = score;
      best = item;
    }
  }
  return best;
}

export function RemoteNavigation() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().get('s');
  const tvMode = pathname === '/tv' || pathname.startsWith('/tv/');
  const route =
    (pathname === '/' || pathname === '/tv/search') && search
      ? `${pathname}?s=${encodeURIComponent(search)}`
      : pathname;
  const remembered = useRef(new Map<string, string>());
  useEffect(() => {
    if (tvMode) document.documentElement.dataset.remote = 'true';
    const markers = remembered.current;
    const identify = (el: HTMLElement) =>
      el.dataset.remoteId || el.getAttribute('aria-label') || el.textContent?.trim() || '';
    const record = (event: FocusEvent) => {
      const el = event.target;
      if (
        document.documentElement.dataset.remote &&
        el instanceof HTMLElement &&
        el.matches(controls) &&
        !el.closest('[role="dialog"],[role="alertdialog"],dialog')
      ) {
        if (markers.size > 24) markers.delete(markers.keys().next().value ?? '');
        markers.set(route, identify(el));
      }
    };
    const previous = markers.get(route);
    const awaitPrimary = route.startsWith('/tv/search?s=') || route === '/tv/watch';
    let observer: MutationObserver | undefined;
    let interacted = false;
    const stopWaiting = () => {
      interacted = true;
      observer?.disconnect();
    };
    if (awaitPrimary) {
      window.addEventListener('keydown', stopWaiting, true);
      window.addEventListener('pointerdown', stopWaiting, true);
    }
    const moveTo = (element?: HTMLElement) => {
      element?.focus({ preventScroll: true });
      element?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    const frame = requestAnimationFrame(() => {
      if (
        interacted ||
        !document.documentElement.dataset.remote ||
        document.querySelector('[aria-modal="true"],dialog[open]')
      )
        return;
      const items = Array.from(document.querySelectorAll<HTMLElement>(controls)).filter(visible);
      if (awaitPrimary && !items.some((el) => el.hasAttribute('data-remote-start'))) {
        observer = new MutationObserver(() => {
          const primary = document.querySelector<HTMLElement>('[data-remote-start]');
          if (!primary || !visible(primary)) return;
          observer?.disconnect();
          if (document.querySelector('[aria-modal="true"],dialog[open]')) return;
          const restored = Array.from(document.querySelectorAll<HTMLElement>(controls)).find(
            (el) => identify(el) === previous && visible(el)
          );
          moveTo(restored ?? primary);
        });
        observer.observe(document.body, { subtree: true, childList: true });
      }
      const destination =
        items.find((el) => identify(el) === previous) ??
        items.find((el) => el.hasAttribute('data-remote-start')) ??
        items.find((el) => el.matches('[aria-current="page"]')) ??
        items[0];
      moveTo(destination);
    });
    document.addEventListener('focusin', record);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('keydown', stopWaiting, true);
      window.removeEventListener('pointerdown', stopWaiting, true);
      document.removeEventListener('focusin', record);
    };
  }, [route, tvMode]);
  useEffect(() => {
    let lastBrowseUrl = '/';
    let lastTvBrowse = '/tv';
    let lastGuide = '/tv';
    let beforeInput: HTMLElement | null = null;
    const rememberBrowse = () => {
      if (location.pathname === '/tv') lastGuide = location.pathname + location.search;
      if (location.pathname === '/tv' || location.pathname === '/tv/search')
        lastTvBrowse = location.pathname + location.search;
      if (location.pathname === '/') lastBrowseUrl = location.pathname + location.search;
    };
    const pointer = () => {
      rememberBrowse();
      if (!document.querySelector('.tv-mode')) delete document.documentElement.dataset.remote;
    };
    const guardRepeat = (event: KeyboardEvent) => {
      if (
        event.repeat &&
        ['Enter', 'Select', 'BrowserBack', 'Escape'].includes(event.key) &&
        document.documentElement.dataset.remote
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey
      )
        return;
      const current = document.activeElement;
      if (!(current instanceof HTMLElement)) return;
      rememberBrowse();
      const dialog =
        current.closest('[role="dialog"],[role="alertdialog"],dialog[open]') ??
        Array.from(document.querySelectorAll('[aria-modal="true"],dialog[open]'))
          .filter((el) => el.getClientRects().length)
          .at(-1);
      if (event.key === 'BrowserBack' && document.fullscreenElement) {
        event.preventDefault();
        void document.exitFullscreen().catch(() => {});
        return;
      }
      if ((event.key === 'BrowserBack' || event.key === 'Escape') && !document.fullscreenElement) {
        if (
          event.key === 'BrowserBack' &&
          (dialog || current.matches('input,[aria-expanded="true"]'))
        ) {
          event.preventDefault();
          current.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
          );
          return;
        }
        if (
          current.matches('input,textarea') &&
          beforeInput?.isConnected &&
          document.documentElement.dataset.remote &&
          !current.matches('[aria-expanded="true"]') &&
          (!dialog || dialog.contains(beforeInput))
        ) {
          event.preventDefault();
          beforeInput.focus();
          return;
        }
        if (
          !dialog &&
          location.pathname === '/tv/search' &&
          current.matches('input') &&
          !current.matches('[aria-expanded="true"]')
        ) {
          event.preventDefault();
          router.replace(lastGuide);
          return;
        }
        if (
          dialog ||
          current.isContentEditable ||
          current.matches('input,textarea,select,[aria-expanded="true"]')
        )
          return;
        if (
          (event.key === 'BrowserBack' || document.documentElement.dataset.remote) &&
          (location.pathname !== '/' || location.search)
        ) {
          event.preventDefault();
          if (location.pathname === '/tv') {
            document.querySelector<HTMLElement>('.tv-exit')?.focus();
          } else if (location.pathname === '/tv/watch') router.replace(lastTvBrowse);
          else if (location.pathname.startsWith('/tv/')) {
            const channel = new URLSearchParams(location.search).get('channel');
            router.replace(channel ? `/tv?channel=${encodeURIComponent(channel)}` : lastGuide);
          } else router.replace(location.pathname === '/watch' ? lastBrowseUrl : '/');
        }
        return;
      }
      if (event.key === 'Select' && current.matches(controls) && visible(current)) {
        event.preventDefault();
        if (!event.repeat) current.click();
        return;
      }
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      if (
        current.isContentEditable ||
        current.matches(
          'textarea,select,input[type="range"],input[type="radio"],input[type="number"]'
        )
      )
        return;
      if (
        current instanceof HTMLInputElement &&
        ['ArrowLeft', 'ArrowRight'].includes(event.key) &&
        (current.value || !document.documentElement.dataset.remote)
      )
        return;
      document.documentElement.dataset.remote = 'true';
      const scope =
        dialog ?? document.fullscreenElement ?? current.closest('.remote-theater') ?? document;
      const candidates = Array.from(scope.querySelectorAll<HTMLElement>(controls)).filter(visible);
      const next = nextControl(current, candidates, event.key);
      if (!next) {
        if (
          current.closest('[data-remote-row]') &&
          (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
        )
          event.preventDefault();
        return;
      }
      event.preventDefault();
      if (next.matches('input,textarea')) beforeInput = current;
      next.focus({ preventScroll: true });
      next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', pointer, true);
    window.addEventListener('keydown', guardRepeat, true);
    return () => {
      window.removeEventListener('pointerdown', pointer, true);
      window.removeEventListener('keydown', guardRepeat, true);
      window.removeEventListener('keydown', onKey);
      delete document.documentElement.dataset.remote;
    };
  }, [router]);
  return null;
}
