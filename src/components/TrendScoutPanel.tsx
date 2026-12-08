import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  RefreshCw,
  Search,
  Send,
} from 'lucide-react';
import type { EngineId, StudioConfig, TrendCandidate } from '../types.ts';
import { scoutTrendsApi } from '../lib/api.ts';

interface TrendScoutPanelProps {
  config: StudioConfig;
  onDispatchToEngine: (engineId: EngineId, topic: TrendCandidate) => void;
}

export const TrendScoutPanel: React.FC<TrendScoutPanelProps> = ({
  config,
  onDispatchToEngine,
}) => {
  const [source, setSource] = useState<'reddit' | 'hackernews'>('reddit');
  const [subreddit, setSubreddit] = useState<string>(config.subreddits[0] ?? 'GTA6');
  const [customSubreddit, setCustomSubreddit] = useState('');
  const [sort, setSort] = useState<'hot' | 'rising'>('hot');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<TrendCandidate[]>([]);
  const [lastFetchedCommunity, setLastFetchedCommunity] = useState<string>('');

  const runScout = async (
    nextSource: 'reddit' | 'hackernews' = source,
    nextSub: string = subreddit,
    nextSort: 'hot' | 'rising' = sort
  ) => {
    setLoading(true);
    setError(null);
    try {
      const result = await scoutTrendsApi({
        source: nextSource,
        subreddit: nextSource === 'reddit' ? nextSub : undefined,
        sort: nextSort,
      });
      setItems(result.items);
      setLastFetchedCommunity(result.community);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch live feed.');
      setItems([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void runScout('hackernews', subreddit, sort);
    setSource('hackernews');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = customSubreddit.trim().replace(/^r\//i, '');
    if (!cleaned) return;
    setSource('reddit');
    setSubreddit(cleaned);
    void runScout('reddit', cleaned, sort);
  };

  const filteredItems = items.filter((item) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      item.title.toLowerCase().includes(q) ||
      item.community.toLowerCase().includes(q) ||
      item.snippet.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-400">
            Zero-Key Public Endpoints · Semantic 48-Hour Deduplication
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-100">
            Live Trend Scout
          </h1>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void runScout(source, subreddit, sort)}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{loading ? 'Scouting...' : 'Refresh Live Feed'}</span>
        </button>
      </div>

      {/* Feed Presets & Controls */}
      <div className="flex flex-col gap-4 rounded-lg border border-slate-800 bg-[#111827] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-[#0A0E17] p-1 border border-slate-800">
            <button
              type="button"
              onClick={() => {
                setSource('hackernews');
                void runScout('hackernews', subreddit, sort);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                source === 'hackernews'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Hacker News Top
            </button>
            {config.subreddits.map((sub) => {
              const active = source === 'reddit' && subreddit.toLowerCase() === sub.toLowerCase();
              return (
                <button
                  key={sub}
                  type="button"
                  onClick={() => {
                    setSource('reddit');
                    setSubreddit(sub);
                    void runScout('reddit', sub, sort);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  r/{sub}
                </button>
              );
            })}
          </div>

          {source === 'reddit' && (
            <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0A0E17] p-1">
              {(['hot', 'rising'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setSort(mode);
                    void runScout('reddit', subreddit, mode);
                  }}
                  className={`rounded-md px-3 py-1 text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 ${
                    sort === mode
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <form onSubmit={handleCustomSubmit} className="flex gap-2">
            <input
              type="text"
              value={customSubreddit}
              onChange={(e) => setCustomSubreddit(e.target.value)}
              placeholder="Custom subreddit (e.g. hardware, pcmasterrace)"
              className="flex-1 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              Fetch Subreddit
            </button>
          </form>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter fetched threads..."
              className="w-full rounded-md border border-slate-700 bg-[#0A0E17] py-2 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {error && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-950/25 p-4 text-xs text-amber-200">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <p className="font-medium text-amber-100">Upstream Feed Notice</p>
              <p className="mt-0.5 text-amber-300/90">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void runScout('hackernews', subreddit, sort)}
            className="rounded border border-amber-500/40 px-2.5 py-1 text-xs font-medium text-amber-200 hover:bg-amber-500/10 whitespace-nowrap shrink-0"
          >
            Switch to Hacker News
          </button>
        </div>
      )}

      {/* Results Table */}
      <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#111827]">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3 text-xs text-slate-400">
          <span>
            Feed: <strong className="text-slate-200">{lastFetchedCommunity || 'Initializing'}</strong>
          </span>
          <span className="font-mono tabular-nums">{filteredItems.length} threads</span>
        </div>

        {loading ? (
          <div className="divide-y divide-slate-800">
            {[1, 2, 3, 4, 5].map((n) => (
              <div key={n} className="flex items-center justify-between px-4 py-4 animate-pulse">
                <div className="space-y-2 w-2/3">
                  <div className="h-4 w-3/4 rounded bg-slate-800" />
                  <div className="h-3 w-1/2 rounded bg-slate-800/70" />
                </div>
                <div className="h-8 w-36 rounded bg-slate-800" />
              </div>
            ))}
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No threads matched your filter. Try refreshing or switching feeds.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {filteredItems.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-slate-800/30 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="truncate text-sm font-medium text-slate-100 hover:text-emerald-400 transition-colors"
                    >
                      {item.title}
                    </a>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-slate-400 tabular-nums">
                    <span>{item.community}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.score.toLocaleString()} pts</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.comments.toLocaleString()} comments</span>
                    <span aria-hidden="true">·</span>
                    <span>hash {item.topicHash}</span>
                    <span aria-hidden="true">·</span>
                    <span className={item.isDuplicate ? 'text-amber-400' : 'text-emerald-400'}>
                      {item.isDuplicate ? 'Duplicate (<48h)' : 'Fresh'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onDispatchToEngine('satire-commentary', item)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Send className="h-3 w-3" />
                    <span>Engine 1 (Satire)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDispatchToEngine('vintage-comic', item)}
                    className="rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-500 hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
                  >
                    Engine 2
                  </button>
                  <button
                    type="button"
                    onClick={() => onDispatchToEngine('trend-jacking', item)}
                    className="rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-500 hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
                  >
                    Engine 3
                  </button>
                  <button
                    type="button"
                    onClick={() => onDispatchToEngine('seo-directory', item)}
                    className="rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-500 hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
                  >
                    Engine 4
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
