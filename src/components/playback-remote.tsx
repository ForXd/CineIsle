'use client';

import { useEffect, useRef, useState } from 'react';
import { useFocusTrap } from './use-focus-trap';
import { ArrowsOut, CaretLeft, CaretRight, PlayPause } from '@phosphor-icons/react';

export function PlaybackRemote({
  onToggle,
  onPrevious,
  onNext,
  live = false,
}: {
  onToggle: () => void;
  onPrevious?: () => void;
  onNext?: () => void;
  live?: boolean;
}) {
  const toolbar = useRef<HTMLFieldSetElement>(null);
  const frame = useRef<HTMLElement | null>(null);
  const [theater, setTheater] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    frame.current = toolbar.current?.closest<HTMLElement>('.remote-player') ?? null;
    const sync = () => setFullscreen(document.fullscreenElement === frame.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  useEffect(() => {
    if (!theater) return;
    const node = frame.current;
    node?.classList.add('remote-theater');
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' && event.key !== 'BrowserBack') return;
      event.preventDefault();
      event.stopPropagation();
      setTheater(false);
    };
    window.addEventListener('keydown', close, true);
    return () => {
      node?.classList.remove('remote-theater');
      window.removeEventListener('keydown', close, true);
    };
  }, [theater]);
  useFocusTrap(theater, frame);
  const toggleFullscreen = async () => {
    if (theater) return setTheater(false);
    if (document.fullscreenElement) return document.exitFullscreen();
    try {
      if (!frame.current?.requestFullscreen) return setTheater(true);
      await frame.current.requestFullscreen();
    } catch {
      setTheater(true);
    }
  };
  return (
    <fieldset ref={toolbar} className="playback-remote" aria-label="遥控播放操作">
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
      <button type="button" aria-pressed={fullscreen || theater} onClick={toggleFullscreen}>
        <ArrowsOut aria-hidden />
        {fullscreen || theater ? '退出全屏' : '全屏'}
      </button>
    </fieldset>
  );
}
