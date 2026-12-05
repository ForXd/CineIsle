'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useTelevisionAudio } from './use-television-audio';
import { useFocusTrap } from './use-focus-trap';
import { ArrowsOut, CaretLeft, CaretRight, ListNumbers, PlayPause } from '@phosphor-icons/react';

export function PlaybackRemote({
  onToggle,
  onPrevious,
  onNext,
  live = false,
  episodes,
}: {
  onToggle: () => void;
  onPrevious?: () => void;
  onNext?: () => void;
  live?: boolean;
  episodes?: { count: number; current: number; select: (index: number) => void };
}) {
  const toolbar = useRef<HTMLFieldSetElement>(null);
  const frame = useRef<HTMLElement | null>(null);
  const audioMessage = useTelevisionAudio(toolbar);
  const picker = useRef<HTMLDialogElement>(null);
  const [theater, setTheater] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    frame.current = toolbar.current?.closest<HTMLElement>('.remote-player') ?? null;
    const sync = () => setFullscreen(document.fullscreenElement === frame.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  useEffect(() => {
    const node = frame.current;
    if (!node || !theater) return;
    node.classList.add('remote-theater');
    const desktop = (window as Window & { cineIsleVideoFullscreen?: (value: boolean) => void })
      .cineIsleVideoFullscreen;
    desktop?.(true);
    return () => {
      node.classList.remove('remote-theater');
      desktop?.(false);
    };
  }, [theater]);
  useEffect(() => {
    const node = frame.current;
    if (!node || (!theater && !fullscreen)) return;
    let idle: ReturnType<typeof setTimeout>;
    const reveal = () => {
      node.removeAttribute('data-controls-idle');
      clearTimeout(idle);
      idle = setTimeout(() => node.setAttribute('data-controls-idle', ''), 2600);
    };
    reveal();
    node.addEventListener('pointermove', reveal);
    node.addEventListener('focusin', reveal);
    window.addEventListener('keydown', reveal);
    return () => {
      clearTimeout(idle);
      node.removeAttribute('data-controls-idle');
      node.removeEventListener('pointermove', reveal);
      node.removeEventListener('focusin', reveal);
      window.removeEventListener('keydown', reveal);
    };
  }, [theater, fullscreen]);
  useFocusTrap(theater, frame);
  const toggleFullscreen = async () => {
    if (theater) return setTheater(false);
    if (document.fullscreenElement) return document.exitFullscreen();
    if ('cineIsleVideoFullscreen' in window) return setTheater(true);
    try {
      if (!frame.current?.requestFullscreen) return setTheater(true);
      await frame.current.requestFullscreen();
    } catch {
      setTheater(true);
    }
  };
  const openEpisodes = () => {
    if (!episodes?.count || !picker.current) return;
    picker.current.showModal();
    picker.current.querySelector<HTMLElement>('[aria-current="true"]')?.focus();
  };
  const shortcut = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    const key = event.key.toLowerCase();
    if (picker.current?.open) {
      if (['e', 'escape', 'browserback'].includes(key)) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) picker.current.close();
      }
      return;
    }
    if (
      (event.target instanceof HTMLElement &&
        (event.target.isContentEditable || event.target.closest('input,textarea,select'))) ||
      document.querySelector('dialog[open],[aria-modal="true"]')
    )
      return;
    if (
      key === 'f' ||
      (key === 'e' && episodes?.count) ||
      ((key === 'escape' || key === 'browserback') && theater)
    ) {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (key === 'f') void toggleFullscreen();
      else if (key === 'e') openEpisodes();
      else setTheater(false);
    }
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => shortcut(event);
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, []);
  return (
    <>
      <fieldset ref={toolbar} className="playback-remote" aria-label="遥控播放操作">
        {audioMessage && <span role="status">{audioMessage}</span>}
        <button type="button" data-remote-start onClick={onToggle}>
          <PlayPause aria-hidden />
          播放 / 暂停
        </button>
        <button type="button" disabled={!onPrevious} onClick={onPrevious}>
          <CaretLeft aria-hidden />
          {live ? '上一台' : '快退 10 秒'}
        </button>
        <button type="button" disabled={!onNext} onClick={onNext}>
          {live ? '下一台' : '快进 10 秒'}
          <CaretRight aria-hidden />
        </button>
        {episodes && episodes.count > 0 && (
          <button type="button" onClick={openEpisodes} aria-haspopup="dialog" aria-keyshortcuts="E">
            <ListNumbers aria-hidden />
            选集 <kbd>E</kbd>
          </button>
        )}
        <button
          type="button"
          aria-keyshortcuts="F"
          aria-pressed={fullscreen || theater}
          onClick={toggleFullscreen}
        >
          <ArrowsOut aria-hidden />
          {fullscreen || theater ? '退出全屏' : '全屏'} <kbd>F</kbd>
        </button>
      </fieldset>
      {episodes && (
        <dialog ref={picker} className="playback-episodes" aria-label="选择剧集">
          <header>
            <h2>选择剧集</h2>
            <button type="button" onClick={() => picker.current?.close()}>
              关闭
            </button>
          </header>
          <div>
            {Array.from({ length: episodes.count }, (_, i) => i + 1).map((number) => (
              <button
                type="button"
                key={number}
                aria-current={number === episodes.current + 1 ? 'true' : undefined}
                onClick={() => {
                  picker.current?.close();
                  episodes.select(number - 1);
                }}
              >
                第 {number} 集
              </button>
            ))}
          </div>
        </dialog>
      )}
    </>
  );
}
