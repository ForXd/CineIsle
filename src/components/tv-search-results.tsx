'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { FilmSlate, ListNumbers, Play, Stack } from '@phosphor-icons/react';
import { parseM3u8Playlist } from '@/lib/m3u8-parse';
import { api } from '@/lib/client-api';
import { useAppStore } from '@/lib/store';
import { buildWatchUrl } from '@/lib/utils';
import { formatRemarks } from '@/lib/remarks';
import type { SearchResultItem, SourceConfig, VideoDetail } from '@/lib/types';
import type { AggregatedGroup } from './video-card';
import { SmartImage } from './smart-image';

type Resolved = { item: SearchResultItem; source: SourceConfig; detail: VideoDetail };
type Action = 'play' | 'episodes';
type Feedback = { key: string; message: string; working: boolean };

function identity(group: AggregatedGroup) {
  return JSON.stringify([group.name, group.year]);
}

function watchUrl({ item, source }: Resolved, index: number) {
  return buildWatchUrl({
    tvMode: true,
    sourceKey: source.key,
    sourceUrl: source.url,
    detail: source.detail,
    vodId: item.vodId,
    title: item.name,
    index,
  });
}

async function readMediaPrefix(url: string, parent: AbortSignal) {
  const signal = AbortSignal.any([parent, AbortSignal.timeout(5500)]);
  const target = /\.m3u8(?:[?#]|$)/i.test(url)
    ? (await parseM3u8Playlist(url, 0, undefined, { signal })).segments[0].url
    : url;
  const response = await fetch(target, { headers: { Range: 'bytes=0-1023' }, signal });
  const reader = response.body?.getReader();
  try {
    if (!response.ok || !reader || response.headers.get('content-type')?.includes('text/html'))
      throw new Error('Media unavailable');
    if (!(await reader.read()).value?.byteLength) throw new Error('Empty media');
  } finally {
    await reader?.cancel();
  }
}

export function TvSearchResults({
  groups,
  sources,
}: {
  groups: AggregatedGroup[];
  sources: SourceConfig[];
}) {
  const router = useRouter();
  const cache = useQueryClient();
  const catalogue = useRef({ groups, sources });
  useEffect(() => {
    catalogue.current = { groups, sources };
  }, [groups, sources]);
  const request = useRef<AbortController | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [episodes, setEpisodes] = useState<{ key: string; result: Resolved } | null>(null);
  const cancel = () => {
    request.current?.abort();
    request.current = null;
    setFeedback(null);
    setEpisodes(null);
  };
  useEffect(() => () => request.current?.abort(), []);
  const activate = async (
    group: AggregatedGroup,
    chosen: SearchResultItem | undefined,
    action: Action
  ) => {
    cancel();
    const controller = new AbortController();
    request.current = controller;
    const key = identity(group);
    const tried = new Set<string>();
    const started = Date.now();
    let fallback: Resolved | undefined;
    const autoPlay = !chosen && action === 'play';
    const resolveNext = async (): Promise<Resolved | undefined> => {
      while (!controller.signal.aborted) {
        if (fallback && Date.now() - started > 12000) return;
        const current = catalogue.current;
        const candidates = chosen
          ? [chosen]
          : (current.groups.find((g) => identity(g) === key) ?? group).items;
        const candidateKey = (item: SearchResultItem) =>
          JSON.stringify([item.sourceKey, item.vodId]);
        const item = candidates.find((candidate) => !tried.has(candidateKey(candidate)));
        if (!item) return;
        tried.add(candidateKey(item));
        const source = current.sources.find((s) => s.key === item.sourceKey);
        if (!source) continue;
        const queryKey = ['detail', source.key, item.vodId, source.url];
        setFeedback({
          key,
          working: true,
          message: autoPlay ? '正在查找可播放的片源…' : '正在读取剧集…',
        });
        try {
          const state = cache.getQueryState<VideoDetail>(queryKey);
          const detail = state?.data;
          const fresh = detail && Date.now() - state.dataUpdatedAt < 300_000;
          const data = fresh ? detail : await api.detail(item.vodId, source, controller.signal);
          if (controller.signal.aborted) return;
          if (!data.episodes.length) continue;
          if (!fresh) cache.setQueryData(queryKey, data);
          const result = { item, source, detail: data };
          fallback ??= result;
          if (autoPlay) await readMediaPrefix(data.episodes[0], controller.signal);
          return result;
        } catch {
          if (controller.signal.aborted) return;
        }
      }
    };
    // Two lanes let a healthy source win while a slow CDN times out.
    // If all direct reads fail, let the player's native/proxy recovery try the first usable detail.
    const lanes = autoPlay ? 2 : 1;
    const workers = Array.from({ length: lanes }, async () => {
      const result = await resolveNext();
      if (!result) throw new Error('No readable source');
      return result;
    });
    const result = await Promise.any(workers).catch(() => fallback);
    if (controller.signal.aborted) return;
    controller.abort();
    if (result) {
      if (action === 'play') {
        setFeedback({ key, working: true, message: '正在打开播放器…' });
        router.push(watchUrl(result, 0));
      } else {
        setFeedback(null);
        setEpisodes({ key, result });
      }
      return;
    }
    setFeedback({
      key,
      working: false,
      message: chosen
        ? '这个片源暂时没有可用剧集，请切换片源重试。'
        : '当前片源均未返回可用剧集，请稍后重试或在设置中添加片源。',
    });
  };
  return (
    <div className="tv-results">
      {groups.map((group, i) => {
        const key = identity(group);
        return (
          <TelevisionResult
            key={key}
            group={group}
            first={i === 0}
            feedback={feedback?.key === key ? feedback : null}
            episodes={episodes?.key === key ? episodes.result : null}
            onActivate={(chosen, action) => void activate(group, chosen, action)}
            onCancel={cancel}
          />
        );
      })}
    </div>
  );
}

function TelevisionResult({
  group,
  first,
  feedback,
  episodes,
  onActivate,
  onCancel,
}: {
  group: AggregatedGroup;
  first: boolean;
  feedback: Feedback | null;
  episodes: Resolved | null;
  onActivate: (item: SearchResultItem | undefined, action: Action) => void;
  onCancel: () => void;
}) {
  const mode = useAppStore((s) => s.imageProxyMode),
    proxy = useAppStore((s) => s.customImageProxy);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [selected, setSelected] = useState<SearchResultItem>();
  const preferred = group.items.find(
    (i) => i.sourceKey === selected?.sourceKey && i.vodId === selected.vodId
  );
  const play = useRef<HTMLButtonElement>(null),
    chooseEpisodes = useRef<HTMLButtonElement>(null),
    chooseSource = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();
  useEffect(() => {
    if (
      (episodes && document.activeElement === chooseEpisodes.current) ||
      (sourceOpen && document.activeElement === chooseSource.current)
    )
      (
        panel.current?.querySelector<HTMLElement>('[aria-pressed="true"]') ??
        panel.current?.querySelector<HTMLElement>('a, button')
      )?.focus();
  }, [episodes, sourceOpen]);
  const close = () => {
    const trigger = sourceOpen ? chooseSource : chooseEpisodes;
    setSourceOpen(false);
    onCancel();
    trigger.current?.focus();
  };
  return (
    <article
      className="tv-result"
      onKeyDown={(event) => {
        if (
          (event.key === 'Escape' || event.key === 'BrowserBack') &&
          (sourceOpen || episodes || feedback?.working)
        ) {
          event.preventDefault();
          close();
        }
      }}
    >
      <div className="tv-result-main">
        <div className="tv-result-art">
          <FilmSlate aria-hidden />
          {group.pic && <SmartImage url={group.pic} mode={mode} customProxy={proxy} alt="" />}
        </div>
        <div className="tv-result-info">
          <h3>{group.name}</h3>
          <p className="tv-result-meta">
            {[
              group.year,
              group.typeName,
              formatRemarks(group.remarks),
              group.items.some((item) => item.isAdult) ? '成人' : undefined,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <div className="tv-result-actions">
            <button
              type="button"
              ref={play}
              data-tv-result-play
              data-remote-start={first || undefined}
              data-remote-id={`play-${identity(group)}`}
              onClick={() => {
                if (feedback?.working) return;
                setSourceOpen(false);
                onActivate(preferred, 'play');
              }}
            >
              <Play weight="fill" aria-hidden />
              立即播放
            </button>
            <button
              type="button"
              data-remote-id={`episodes-${identity(group)}`}
              ref={chooseEpisodes}
              aria-expanded={!!episodes}
              aria-controls={panelId}
              onClick={() => {
                if (episodes) {
                  close();
                  return;
                }
                setSourceOpen(false);
                onActivate(preferred, 'episodes');
              }}
            >
              <ListNumbers aria-hidden />
              选集
            </button>
            {group.items.length > 1 && (
              <button
                type="button"
                data-remote-id={`source-${identity(group)}`}
                ref={chooseSource}
                aria-expanded={sourceOpen}
                aria-controls={panelId}
                onClick={() => {
                  onCancel();
                  setSourceOpen(!sourceOpen);
                }}
              >
                <Stack aria-hidden />
                片源 · {group.items.length}
              </button>
            )}
          </div>
          {preferred && <p className="tv-result-meta">当前片源 · {preferred.sourceName}</p>}
          {feedback && (
            <p role="status" className="tv-result-feedback">
              {feedback.message}
            </p>
          )}
        </div>
      </div>
      <div id={panelId} ref={panel} hidden={!sourceOpen && !episodes} className="tv-result-panel">
        {sourceOpen && (
          <>
            <h4>选择片源</h4>
            <div className="tv-result-options">
              <button
                type="button"
                aria-pressed={!preferred}
                onClick={() => {
                  setSelected(undefined);
                  setSourceOpen(false);
                  play.current?.focus();
                }}
              >
                自动选择
              </button>
              {group.items.map((item) => (
                <button
                  key={JSON.stringify([item.sourceKey, item.vodId])}
                  type="button"
                  aria-pressed={preferred === item}
                  onClick={() => {
                    setSelected(item);
                    setSourceOpen(false);
                    play.current?.focus();
                  }}
                >
                  {item.sourceName}
                </button>
              ))}
            </div>
          </>
        )}
        {episodes && (
          <>
            <h4>选择剧集 · {episodes.source.name}</h4>
            <div className="tv-result-options">
              {episodes.detail.episodes.map((_, index) => {
                const href = watchUrl(episodes, index);
                return (
                  <Link key={href} href={href} prefetch={false}>
                    第 {index + 1} 集
                  </Link>
                );
              })}
            </div>
          </>
        )}
      </div>
    </article>
  );
}
