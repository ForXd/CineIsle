'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  CaretLeft,
  CaretRight,
  FilmSlate,
  MagnifyingGlass,
  Play,
  Star,
} from '@phosphor-icons/react';
import { Header } from '@/components/header';
import { SmartImage } from '@/components/smart-image';
import { api } from '@/lib/client-api';
import { db } from '@/lib/db';
import { resolveSource, useAppStore } from '@/lib/store';
import { buildWatchUrl, formatTime } from '@/lib/utils';

const movies = { id: 'movies', title: '电影', list: 'douban_movie_weekly' };
const shows = { id: 'series', title: '剧集', list: 'douban_tv_chinese' };
const history = { id: 'history', title: '继续观看', list: '' };
type Program = {
  id: string;
  title: string;
  cover?: string;
  detail?: string;
  href: string;
  progress?: number;
};

function Guide() {
  const params = useSearchParams();
  const router = useRouter();
  const source = useAppStore((s) => s.recommendSource);
  const enabled = useAppStore((s) => s.doubanEnabled);
  const mode = useAppStore((s) => s.imageProxyMode);
  const customProxy = useAppStore((s) => s.customImageProxy);
  const categories = !enabled
    ? [history]
    : source === 'bangumi'
      ? [{ id: 'anime', title: '新番放送', list: '' }, history]
      : source === 'hot-list'
        ? [
            movies,
            shows,
            { id: 'world', title: '海外剧集', list: 'douban_tv_global' },
            { id: 'variety', title: '综艺', list: 'douban_show_chinese' },
            history,
          ]
        : [movies, shows, history];
  const category = categories.find((item) => item.id === params.get('channel')) ?? categories[0];
  const resume = category.id === 'history';
  const recent = useLiveQuery(
    () => (resume ? db.history.orderBy('timestamp').reverse().limit(40).toArray() : []),
    [resume]
  );
  const listing = useQuery({
    queryKey: ['television-programs', source, category.id],
    enabled: !resume,
    queryFn: async ({ signal }) => {
      if (source === 'bangumi')
        return (await api.bangumiCalendar(signal)).days.flatMap((day) => day.items);
      if (source === 'douban')
        return (await api.douban(category.id === 'movies' ? 'movie' : 'tv', '热门', 0, 36, signal))
          .items;
      return (await api.hotList(category.list, signal)).items;
    },
  });
  const programs: Program[] = resume
    ? (recent ?? []).map((entry) => {
        const station = resolveSource(useAppStore.getState(), entry.sourceKey);
        return {
          id: entry.id,
          title: entry.title,
          cover: entry.pic,
          progress:
            entry.duration > 0
              ? Math.max(0, Math.min(100, (100 * entry.playbackPosition) / entry.duration))
              : undefined,
          detail: `第 ${entry.episodeIndex + 1} 集 · ${formatTime(entry.playbackPosition)}`,
          href: buildWatchUrl({
            tvMode: true,
            sourceKey: entry.sourceKey,
            vodId: entry.vodId,
            index: entry.episodeIndex,
            title: entry.title,
            sourceUrl: station?.url ?? entry.sourceUrl,
            detail: station?.detail,
          }),
        };
      })
    : (listing.data ?? []).map((item) => ({
        ...item,
        detail: item.rating ? `${item.rating} 分` : '',
        href: `/tv/search?s=${encodeURIComponent(item.title)}&channel=${category.id}`,
      }));
  const [previewId, setPreviewId] = useState('');
  const selected = programs.find((p) => p.id === previewId) ?? programs[0];
  const menu = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [railEdges, setRailEdges] = useState({ start: true, end: true });
  useEffect(() => {
    const node = list.current;
    if (!node || !programs.length) return;
    const sync = () => {
      const start = node.scrollLeft < 2;
      const end = node.scrollLeft + node.clientWidth >= node.scrollWidth - 2;
      setRailEdges((old) => (old.start === start && old.end === end ? old : { start, end }));
    };
    const observer = new ResizeObserver(sync);
    observer.observe(node);
    sync();
    node.addEventListener('scroll', sync, { passive: true });
    return () => {
      observer.disconnect();
      node.removeEventListener('scroll', sync);
    };
  }, [programs.length]);
  const scrollRail = (direction: number) => {
    const node = list.current;
    node?.scrollBy({
      left: direction * node.clientWidth * 0.85,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    });
  };
  const pendingCategory = useRef<string | null>(null);
  const enterPrograms = useCallback(
    () => list.current?.querySelector<HTMLElement>('a,button')?.focus(),
    []
  );
  useEffect(() => {
    if (pendingCategory.current !== category.id || !programs.length) return;
    pendingCategory.current = null;
    if (document.activeElement === menu.current?.querySelector('[aria-pressed="true"]'))
      enterPrograms();
  }, [category.id, programs.length, enterPrograms]);
  const choose = (id: string) => {
    setPreviewId('');
    router.replace(`/tv?channel=${id}`, { scroll: false });
  };
  return (
    <>
      <Header />
      <main className="tv-guide">
        <div className="tv-preview">
          {selected?.cover && (
            <SmartImage
              key={selected.cover}
              url={selected.cover}
              mode={mode}
              customProxy={customProxy}
              alt=""
              className="tv-art"
              loading="eager"
            />
          )}
          <div className="tv-preview-copy">
            <p className="tv-category-name">{resume ? '继续观看' : `${category.title}节目单`}</p>
            <h1>{selected?.title ?? (resume ? '继续观看' : '电视节目单')}</h1>
            {selected?.detail && (
              <div className="tv-meta">
                {!resume && <Star weight="fill" aria-hidden />}
                {selected.detail}
              </div>
            )}
            {selected && (
              <Link href={selected.href} className="tv-play">
                {resume ? (
                  <Play weight="fill" aria-hidden />
                ) : (
                  <MagnifyingGlass weight="bold" aria-hidden />
                )}
                {resume ? '继续播放' : '查找片源'}
              </Link>
            )}
          </div>
        </div>
        <div className="tv-guide-columns">
          <nav className="tv-channels" aria-label="节目分类" ref={menu}>
            <h2 className="sr-only">节目分类</h2>
            {categories.map((item) => (
              <button
                type="button"
                key={item.id}
                aria-pressed={item.id === category.id}
                data-remote-start={item.id === category.id || undefined}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowDown') return;
                  e.preventDefault();
                  if (item.id === category.id) enterPrograms();
                  else {
                    pendingCategory.current = item.id;
                    choose(item.id);
                  }
                }}
                onClick={() => {
                  pendingCategory.current = null;
                  if (item.id === category.id) enterPrograms();
                  else choose(item.id);
                }}
              >
                {item.title}
              </button>
            ))}
          </nav>
          <section className="tv-list" aria-label={`${category.title}节目`}>
            <div className="tv-list-heading">
              <h2>{resume ? '接着上次看' : `${category.title}推荐`}</h2>
              {programs.length > 0 && <span>{programs.length} 部</span>}
              {programs.length > 0 && !(railEdges.start && railEdges.end) && (
                <div className="tv-shelf-controls">
                  <button
                    type="button"
                    disabled={railEdges.start}
                    aria-label="向前浏览节目"
                    aria-controls="tv-programs"
                    onClick={() => scrollRail(-1)}
                  >
                    <CaretLeft weight="bold" aria-hidden />
                  </button>
                  <button
                    type="button"
                    disabled={railEdges.end}
                    aria-label="向后浏览节目"
                    aria-controls="tv-programs"
                    onClick={() => scrollRail(1)}
                  >
                    <CaretRight weight="bold" aria-hidden />
                  </button>
                </div>
              )}
            </div>
            <div
              id="tv-programs"
              ref={list}
              className={programs.length ? 'tv-rows' : 'tv-empty'}
              data-remote-row={programs.length ? true : undefined}
            >
              {programs.map((item, index) => (
                <Link
                  key={item.id}
                  href={item.href}
                  className="tv-program"
                  data-remote-id={`program-${item.id}`}
                  aria-label={item.title}
                  onFocus={() => setPreviewId(item.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      menu.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
                    }
                  }}
                >
                  <span className="tv-cover">
                    <FilmSlate className="tv-placeholder" aria-hidden />
                    {item.cover && (
                      <SmartImage
                        url={item.cover}
                        mode={mode}
                        customProxy={customProxy}
                        alt=""
                        loading={index < 5 ? 'eager' : 'lazy'}
                      />
                    )}
                    {item.progress !== undefined && (
                      <span className="tv-progress">
                        <span style={{ width: `${item.progress}%` }} />
                      </span>
                    )}
                  </span>
                  <strong>{item.title}</strong>
                  {item.detail && (
                    <span className="tv-detail">
                      {!resume && <Star weight="fill" aria-hidden />}
                      {item.detail}
                    </span>
                  )}
                </Link>
              ))}
              {!programs.length &&
                (listing.isError && !resume ? (
                  <>
                    <p role="status">节目单暂时无法加载</p>
                    <button
                      className="tv-play"
                      type="button"
                      onClick={() => void listing.refetch()}
                    >
                      重新加载
                    </button>
                  </>
                ) : (
                  <p role="status">
                    {resume
                      ? recent === undefined
                        ? '正在读取观看进度…'
                        : '暂无观看记录'
                      : listing.isPending
                        ? '正在加载节目单…'
                        : '暂无节目'}
                  </p>
                ))}
            </div>
          </section>
        </div>
        <footer className="tv-keys">
          <span>
            <kbd>← →</kbd>浏览影片
          </span>
          <span>
            <kbd>确认</kbd>打开
          </span>
          <span>
            <kbd>↑</kbd>返回分类
          </span>
        </footer>
      </main>
    </>
  );
}
export default function TelevisionPage() {
  return (
    <Suspense>
      <Guide />
    </Suspense>
  );
}
