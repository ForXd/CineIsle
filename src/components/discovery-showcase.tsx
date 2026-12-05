'use client';

import { useState } from 'react';
import { Broadcast, MagnifyingGlass, Play, Star } from '@phosphor-icons/react';
import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';
import { useAppStore, resolveSource } from '@/lib/store';
import { buildWatchUrl, formatTime } from '@/lib/utils';
import type { DoubanItem } from '@/lib/types';
import { SmartImage } from './smart-image';
import { Icon } from './icon';

/** Real recommendations and local playback progress share the discovery stage. */
export function DiscoveryShowcase({
  items,
  onPick,
}: {
  items: DoubanItem[];
  onPick: (title: string) => void;
}) {
  const [selected, setSelected] = useState(0);
  const mode = useAppStore((s) => s.imageProxyMode);
  const ratingSource = useAppStore((s) => (s.recommendSource === 'bangumi' ? 'Bangumi' : '豆瓣'));
  const customProxy = useAppStore((s) => s.customImageProxy);
  const customAPIs = useAppStore((s) => s.customAPIs);
  const envSources = useAppStore((s) => s.envSources);
  const history = useLiveQuery(() => db.history.orderBy('timestamp').reverse().limit(3).toArray());
  const featured = items.slice(0, 5);
  const current = featured[selected % Math.max(featured.length, 1)];

  const sidebarTitle = history?.length ? '继续观看' : items.length > 1 ? '值得一看' : '遥控操作';
  return (
    <div className="discovery-stage">
      <section className="feature-film" aria-label="精选推荐">
        {current && (
          <SmartImage
            key={current.cover}
            url={current.cover}
            mode={mode}
            customProxy={customProxy}
            alt=""
            loading="eager"
            className="feature-art"
          />
        )}
        <div className="feature-shade" />
        <div className="feature-copy">
          <p className="feature-eyebrow">{current ? '今日精选' : '映屿放映厅'}</p>
          <h1>{current?.title || '想看哪部影片？'}</h1>
          {current?.rating && (
            <p className="feature-meta">
              {ratingSource} {current.rating} 分
            </p>
          )}
          <div className="feature-actions">
            <button
              type="button"
              data-remote-start
              data-remote-id="featured-lookup"
              className="feature-lookup"
              aria-label={current ? `查找《${current.title}》片源` : '搜索影片'}
              onClick={() =>
                current
                  ? onPick(current.title)
                  : document.querySelector<HTMLInputElement>('.header-search input')?.focus()
              }
            >
              <MagnifyingGlass size={18} aria-hidden />
              {current ? '查找片源' : '搜索影片'}
            </button>
            <Link href="/live" className="feature-live">
              <Broadcast size={20} aria-hidden />
              看直播
            </Link>
          </div>
        </div>
        {featured.length > 1 && (
          <fieldset className="feature-pagination" aria-label="切换精选影片">
            {featured.map((item, i) => (
              <button
                type="button"
                key={item.id}
                aria-label={`精选 ${i + 1}：${item.title}`}
                aria-pressed={current?.id === item.id}
                onClick={() => setSelected(i)}
              />
            ))}
          </fieldset>
        )}
      </section>
      <aside className="watch-sidebar" aria-label={sidebarTitle}>
        <div className="section-heading">
          <h2>{sidebarTitle}</h2>
          {sidebarTitle === '继续观看' && <Icon name="clock" className="w-4 h-4 text-muted" />}
        </div>
        {history?.length
          ? history.map((item) => {
              const source = resolveSource({ customAPIs, envSources }, item.sourceKey);
              const progress =
                item.duration > 0
                  ? Math.min(100, Math.max(0, (item.playbackPosition / item.duration) * 100))
                  : 0;
              return (
                <Link
                  key={item.id}
                  className="watch-row"
                  href={buildWatchUrl({
                    sourceKey: item.sourceKey,
                    vodId: item.vodId,
                    index: item.episodeIndex,
                    title: item.title,
                    sourceUrl: source?.url || item.sourceUrl,
                    detail: source?.detail,
                  })}
                >
                  <div className="watch-cover">
                    <SmartImage url={item.pic} mode={mode} customProxy={customProxy} alt="" />
                    <span className="mini-play" aria-hidden>
                      <Play size={23} />
                    </span>
                    <span className="watch-progress" style={{ width: `${progress}%` }} />
                  </div>
                  <div className="watch-copy">
                    <h3>{item.title}</h3>
                    <span className="watch-tag">第 {item.episodeIndex + 1} 集</span>
                    <p>已观看 {formatTime(item.playbackPosition)}</p>
                  </div>
                </Link>
              );
            })
          : items.slice(1, 4).map((item, i) => (
              <button
                type="button"
                key={item.id}
                className="watch-row"
                onClick={() => onPick(item.title)}
              >
                <div className="watch-cover">
                  <SmartImage url={item.cover} mode={mode} customProxy={customProxy} alt="" />
                  <span className="mini-play" aria-hidden>
                    <Play size={23} />
                  </span>
                </div>
                <div className="watch-copy">
                  <h3>{item.title}</h3>
                  <span className="watch-tag">精选 {String(i + 1).padStart(2, '0')}</span>
                  <p className="watch-rating">
                    <Star size={13} />
                    {item.rating ? `${item.rating} ${ratingSource}` : '精选推荐'}
                  </p>
                </div>
              </button>
            ))}
        {!history?.length && items.length < 2 && (
          <dl className="remote-guide">
            <div>
              <dt>移动焦点</dt>
              <dd>
                <kbd>←</kbd>
                <kbd>↑</kbd>
                <kbd>↓</kbd>
                <kbd>→</kbd>
              </dd>
            </div>
            <div>
              <dt>打开所选项目</dt>
              <dd>
                <kbd>确认</kbd>
              </dd>
            </div>
            <div>
              <dt>收起面板或返回</dt>
              <dd>
                <kbd>返回</kbd>
              </dd>
            </div>
          </dl>
        )}
      </aside>
    </div>
  );
}
