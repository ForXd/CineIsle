'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { CaretRight, Play, Star } from '@phosphor-icons/react';
import { Header } from '@/components/header';
import { SmartImage } from '@/components/smart-image';
import { api } from '@/lib/client-api';
import { db } from '@/lib/db';
import { resolveSource, useAppStore } from '@/lib/store';
import { buildWatchUrl, formatTime } from '@/lib/utils';

const movies = { id: 'movies', title: '电影', list: 'douban_movie_weekly' };
const shows = { id: 'series', title: '剧集', list: 'douban_tv_chinese' };
const history = { id: 'history', title: '继续观看', list: '' };
type Program = { id: string; title: string; cover?: string; detail?: string; href: string };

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
            <p>{resume ? '继续观看' : `${category.title}节目单`}</p>
            <h1>{selected?.title ?? '电视节目单'}</h1>
            {selected && (
              <Link href={selected.href} className="tv-play">
                <Play weight="fill" aria-hidden />
                {resume ? '继续播放' : '查找片源'}
              </Link>
            )}
          </div>
        </div>
        <div className="tv-guide-columns">
          <nav className="tv-channels" aria-label="节目分类" ref={menu}>
            <h2>节目分类</h2>
            {categories.map((item) => (
              <button
                type="button"
                key={item.id}
                aria-pressed={item.id === category.id}
                data-remote-start={item.id === category.id || undefined}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowRight') return;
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
                <CaretRight aria-hidden />
              </button>
            ))}
          </nav>
          <section className="tv-list" aria-label={`${category.title}节目`}>
            <div className="tv-list-heading">
              <h2>{category.title}</h2>
              {programs.length > 0 && <span>{programs.length} 部</span>}
            </div>
            <div ref={list} className="tv-rows">
              {programs.map((item, index) => (
                <Link
                  key={item.id}
                  href={item.href}
                  className="tv-program"
                  data-remote-id={`program-${item.id}`}
                  onFocus={() => setPreviewId(item.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      menu.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
                    }
                  }}
                >
                  <span className="tv-number">{String(index + 1).padStart(2, '0')}</span>
                  <strong>{item.title}</strong>
                  <span className="tv-detail">
                    {!resume && item.detail && <Star aria-hidden />}
                    {item.detail}
                  </span>
                  <CaretRight aria-hidden />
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
            <kbd>方向键</kbd>选择节目
          </span>
          <span>
            <kbd>确认</kbd>打开
          </span>
          <span>
            <kbd>返回</kbd>上一级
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
