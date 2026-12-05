'use client';

import { useEffect } from 'react';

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
  if (!candidates.includes(current)) return candidates[0];
  const horizontal = key === 'ArrowRight' || key === 'ArrowLeft';
  const sign = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1;
  const origin = current.getBoundingClientRect();
  let best: HTMLElement | undefined;
  let bestScore = Infinity;
  for (const item of candidates) {
    const box = item.getBoundingClientRect();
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
  useEffect(() => {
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
      const dialog =
        current.closest('[role="dialog"],[role="alertdialog"],dialog[open]') ??
        Array.from(document.querySelectorAll('[role="dialog"],[role="alertdialog"],dialog[open]'))
          .filter((el) => el.getClientRects().length)
          .at(-1);
      if (event.key === 'BrowserBack' && dialog) {
        event.preventDefault();
        if (!event.repeat)
          current.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
          );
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
      if (current.matches('input') && ['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      const scope = dialog ?? document.fullscreenElement ?? document;
      const candidates = Array.from(scope.querySelectorAll<HTMLElement>(controls)).filter(visible);
      const next = nextControl(current, candidates, event.key);
      if (!next) return;
      event.preventDefault();
      next.focus({ preventScroll: true });
      next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return null;
}
