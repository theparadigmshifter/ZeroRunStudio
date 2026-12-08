import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  ExternalLink,
  Lightbulb,
  Loader2,
  RefreshCw,
  Search,
  Send,
} from 'lucide-react';
import type {
  EngineId,
  GeneratedSearchIdea,
  StudioConfig,
  TrendCandidate,
} from '../types.ts';
import { generateSearchIdeasApi, scoutTrendsApi } from '../lib/api.ts';
import { useProcessEta } from '../lib/processEta.ts';
import { AgentAvatar } from './AgentAvatar.tsx';
import {
  ENGINE_DISPATCH_BUTTONS,
  EngineImageIdeasDrawer,
  FeedPreviewThumb,
  ImageIdeasToggleButton,
} from './TrendVisualPreviews.tsx';

interface TrendScoutPanelProps {
  config: StudioConfig;
  onDispatchToEngine: (engineId: EngineId, topic: TrendCandidate) => void;
  onSaveConfig: (next: Partial<StudioConfig>) => Promise<void>;
}

const VIBE_SEEDS = [
  'Weird History & Dark Science',
  'Budget AI Hardware & Local LLMs',
  'Overhyped SaaS & Startup Drama',
  'Aviation & Engineering Mysteries',
  'Biohacking & Desk Ergonomics',
  'Retro Consoles & Emulation',
];

const ENGINE_LABEL: Record<string, string> = {
  'satire-commentary': '01. Satire',
  'vintage-comic': '02. Comic',
  'trend-jacking': '03. Trend-Jack',
  'seo-directory': '04. SEO Guide',
  'music-electronic-gear': '05. MUSIC',
};

export const TrendScoutPanel: React.FC<TrendScoutPanelProps> = ({
  config,
  onDispatchToEngine,
  onSaveConfig,
}) => {
  const [source, setSource] = useState<'reddit' | 'hackernews' | 'search'>('hackernews');
  const [subreddit, setSubreddit] = useState<string>(config.subreddits[0] ?? 'GTA6');
  const [customSubreddit, setCustomSubreddit] = useState('');
  const [globalQueryInput, setGlobalQueryInput] = useState('');
  const [activeGlobalQuery, setActiveGlobalQuery] = useState('');
  const [sort, setSort] = useState<'hot' | 'rising'>('hot');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<TrendCandidate[]>([]);
  const [lastFetchedCommunity, setLastFetchedCommunity] = useState<string>('');

  // AI New Subjects & Search Idea Generator state
  const [seedTopic, setSeedTopic] = useState('');
  const [ideaEngineFilter, setIdeaEngineFilter] = useState<EngineId | 'any'>('any');
  const [generatingIdeas, setGeneratingIdeas] = useState(false);
  const [ideaError, setIdeaError] = useState<string | null>(null);
  const [ideas, setIdeas] = useState<GeneratedSearchIdea[]>([]);
  const [trackedNotice, setTrackedNotice] = useState<string | null>(null);
  const [expandedImageIdeaId, setExpandedImageIdeaId] = useState<string | null>(null);
  const scoutEta = useProcessEta(loading, 2500);
  const ideasEta = useProcessEta(generatingIdeas, 4500);

  const runScout = async (
    nextSource: 'reddit' | 'hackernews' | 'search' = source,
    nextSub: string = subreddit,
    nextSort: 'hot' | 'rising' = sort,
    nextQuery: string = activeGlobalQuery
  ) => {
    setLoading(true);
    setError(null);
    try {
      const result = await scoutTrendsApi({
        source: nextSource,
        subreddit: nextSource === 'reddit' ? nextSub : undefined,
        query: nextSource === 'search' ? nextQuery : undefined,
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
    void runScout('hackernews', subreddit, sort, '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = customSubreddit.trim().replace(/^r\//i, '');
    if (!cleaned) return;
    setSource('reddit');
    setSubreddit(cleaned);
    void runScout('reddit', cleaned, sort, activeGlobalQuery);
  };

  const handleGlobalSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = globalQueryInput.trim();
    if (!q) return;
    setSource('search');
    setActiveGlobalQuery(q);
    void runScout('search', subreddit, sort, q);
  };

  const handleGenerateIdeas = async (customSeed?: string) => {
    const chosenSeed = customSeed !== undefined ? customSeed : seedTopic;
    if (customSeed !== undefined) setSeedTopic(customSeed);
    setGeneratingIdeas(true);
    setIdeaError(null);
    try {
      const generated = await generateSearchIdeasApi({
        seedTopic: chosenSeed,
        targetEngine: ideaEngineFilter,
      });
      setIdeas(generated);
    } catch (err) {
      setIdeaError(
        err instanceof Error ? err.message : 'Failed to generate search ideas.'
      );
    } finally {
      setGeneratingIdeas(false);
    }
  };

  const handleTrackSubreddit = async (sub: string) => {
    const cleaned = sub.trim().replace(/^r\//i, '');
    if (!cleaned) return;
    if (config.subreddits.some((s) => s.toLowerCase() === cleaned.toLowerCase())) {
      setTrackedNotice(`r/${cleaned} already tracked`);
      setTimeout(() => setTrackedNotice(null), 1800);
      return;
    }
    await onSaveConfig({ subreddits: [...config.subreddits, cleaned] });
    setTrackedNotice(`Added r/${cleaned} to tracked subreddits`);
    setTimeout(() => setTrackedNotice(null), 2000);
  };

  const handleDispatchIdea = (idea: GeneratedSearchIdea) => {
    const candidate: TrendCandidate = {
      id: idea.id,
      source: 'reddit',
      community: `r/${idea.subreddit}`,
      title: idea.subject,
      url: `https://www.reddit.com/search/?q=${encodeURIComponent(idea.searchQuery)}`,
      score: 0,
      comments: 0,
      snippet: `${idea.hookConcept} (${idea.monetizationNote})`,
      topicHash: `idea-${idea.id}`,
      isDuplicate: false,
      fetchedAt: new Date().toISOString(),
    };
    onDispatchToEngine(idea.recommendedEngine, candidate);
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
        <div className="flex items-start gap-3">
          <AgentAvatar agentId="angle-extractor" size="md" />
          <div>
            <p className="text-xs font-medium text-slate-400">
              Pip Wiretap · Zero-Key Live Discovery · Visual Concept Previews · 48h Dedup
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-100">
              Live Trend Scout & Topic Finder
            </h1>
          </div>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void runScout(source, subreddit, sort, activeGlobalQuery)}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span className="tabular-nums">
            {loading ? `Scouting · ${scoutEta.compactEta}` : 'Refresh Live Feed'}
          </span>
        </button>
      </div>

      {/* AI Search Idea & New Subject Generator */}
      <section className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Lightbulb className="h-4 w-4 text-emerald-400" />
              <h2 className="text-sm font-semibold text-slate-100">
                New Subject & Search Idea Generator
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Brainstorm untapped niches, Reddit search queries, and subreddits beyond your default feeds.
            </p>
          </div>
          {trackedNotice && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
              <Check className="h-3.5 w-3.5" />
              <span>{trackedNotice}</span>
            </span>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleGenerateIdeas();
          }}
          className="flex flex-col gap-2.5 lg:flex-row"
        >
          <input
            type="text"
            value={seedTopic}
            onChange={(e) => setSeedTopic(e.target.value)}
            placeholder="Enter a broad niche, interest, or blank for wildcards (e.g. aviation disasters, local AI, desk gear)..."
            className="flex-1 rounded-md border border-slate-700 bg-[#0A0E17] px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <select
            value={ideaEngineFilter}
            onChange={(e) => setIdeaEngineFilter(e.target.value as EngineId | 'any')}
            className="rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
            aria-label="Engine fit filter"
          >
            <option value="any">All 4 Engines</option>
            <option value="satire-commentary">01. Satire Shorts</option>
            <option value="vintage-comic">02. Vintage Comic</option>
            <option value="trend-jacking">03. Trend-Jacking</option>
            <option value="seo-directory">04. SEO Directories</option>
          </select>
          <button
            type="submit"
            disabled={generatingIdeas}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {generatingIdeas ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span className="tabular-nums">Generating · {ideasEta.compactEta}</span>
              </>
            ) : (
              <>
                <Lightbulb className="h-3.5 w-3.5" />
                <span>Generate Search Ideas</span>
              </>
            )}
          </button>
        </form>

        {/* Quick Vibe Starters */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-slate-500">Quick Vibes:</span>
          {VIBE_SEEDS.map((vibe) => (
            <button
              key={vibe}
              type="button"
              disabled={generatingIdeas}
              onClick={() => void handleGenerateIdeas(vibe)}
              className="rounded-md border border-slate-800 bg-[#0A0E17] px-2.5 py-1 text-[11px] text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300 transition-colors whitespace-nowrap shrink-0"
            >
              {vibe}
            </button>
          ))}
        </div>

        {ideaError && (
          <div className="rounded-md border border-red-500/40 bg-red-950/30 p-3 text-xs text-red-200">
            {ideaError}
          </div>
        )}

        {ideas.length > 0 && (
          <div className="grid grid-cols-1 gap-3 pt-1 md:grid-cols-2 xl:grid-cols-3">
            {ideas.map((idea) => (
              <div
                key={idea.id}
                className="flex flex-col justify-between rounded-md border border-slate-800 bg-[#0A0E17] p-3.5 space-y-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-slate-400">
                    <span>{ENGINE_LABEL[idea.recommendedEngine]}</span>
                    <span>r/{idea.subreddit}</span>
                  </div>
                  <h3 className="text-xs font-semibold text-slate-100 leading-snug">
                    {idea.subject}
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">{idea.hookConcept}</p>
                  <p className="font-mono text-[11px] text-emerald-400/90">
                    Query: "{idea.searchQuery}"
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-800/80 pt-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSource('search');
                      setGlobalQueryInput(idea.searchQuery);
                      setActiveGlobalQuery(idea.searchQuery);
                      void runScout('search', subreddit, sort, idea.searchQuery);
                    }}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#111827] px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 whitespace-nowrap"
                  >
                    <Search className="h-3 w-3" />
                    <span>Search Live</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSource('reddit');
                      setSubreddit(idea.subreddit);
                      void runScout('reddit', idea.subreddit, sort, activeGlobalQuery);
                    }}
                    className="rounded border border-slate-700 bg-[#111827] px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-slate-500 whitespace-nowrap"
                  >
                    Scout r/{idea.subreddit}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTrackSubreddit(idea.subreddit)}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#111827] px-2 py-1 text-[11px] text-slate-300 hover:border-emerald-500/50 whitespace-nowrap"
                    title={`Add r/${idea.subreddit} to presets`}
                  >
                    <BookmarkPlus className="h-3 w-3" />
                    <span>Pin Sub</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDispatchIdea(idea)}
                    className="inline-flex items-center gap-1 rounded bg-emerald-600/20 border border-emerald-500/40 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-600/30 whitespace-nowrap"
                  >
                    <Send className="h-3 w-3" />
                    <span>Use Idea</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Feed Presets & Controls */}
      <div className="flex flex-col gap-4 rounded-lg border border-slate-800 bg-[#111827] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-[#0A0E17] p-1 border border-slate-800">
            <button
              type="button"
              onClick={() => {
                setSource('hackernews');
                void runScout('hackernews', subreddit, sort, activeGlobalQuery);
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
                    void runScout('reddit', sub, sort, activeGlobalQuery);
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

          {(source === 'reddit' || source === 'search') && (
            <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0A0E17] p-1">
              {(['hot', 'rising'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setSort(mode);
                    void runScout(source, subreddit, mode, activeGlobalQuery);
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

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <form onSubmit={handleGlobalSearchSubmit} className="flex gap-2">
            <input
              type="text"
              value={globalQueryInput}
              onChange={(e) => setGlobalQueryInput(e.target.value)}
              placeholder="Search Reddit globally (any keyword)..."
              className="flex-1 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-md bg-slate-800 border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              Search All
            </button>
          </form>

          <form onSubmit={handleCustomSubmit} className="flex gap-2">
            <input
              type="text"
              value={customSubreddit}
              onChange={(e) => setCustomSubreddit(e.target.value)}
              placeholder="Custom subreddit (e.g. hardware, history)"
              className="flex-1 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              Fetch Sub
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
            onClick={() => void runScout('hackernews', subreddit, sort, '')}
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
            No threads matched your filter. Try refreshing, searching another keyword, or generating new ideas above.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {filteredItems.map((item) => {
              const ideasOpen = expandedImageIdeaId === item.id;
              return (
                <div key={item.id} className="transition-colors hover:bg-slate-800/20">
                  <div className="flex flex-col gap-3 px-4 py-4">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <FeedPreviewThumb item={item} />

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-start gap-2 min-w-0">
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noreferrer"
                            className="line-clamp-2 text-sm font-semibold leading-snug text-slate-100 hover:text-emerald-400 transition-colors"
                          >
                            {item.title}
                          </a>
                          <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-slate-400 tabular-nums">
                          <span className="whitespace-nowrap text-slate-300">{item.community}</span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className="whitespace-nowrap">{item.score.toLocaleString()} pts</span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className="whitespace-nowrap">
                            {item.comments.toLocaleString()} comments
                          </span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className="whitespace-nowrap text-slate-500">
                            hash {item.topicHash}
                          </span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span
                            className={`whitespace-nowrap font-medium ${
                              item.isDuplicate ? 'text-amber-400' : 'text-emerald-400'
                            }`}
                          >
                            {item.isDuplicate ? 'Duplicate (<48h)' : 'Fresh'}
                          </span>
                        </div>
                        {item.snippet && (
                          <p className="line-clamp-2 text-xs leading-relaxed text-slate-500">
                            {item.snippet}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Clean Aligned Dispatch & Visual Preview Action Bar */}
                    <div className="grid grid-cols-2 gap-2 border-t border-slate-800/60 pt-3 sm:grid-cols-3 lg:grid-cols-5">
                      <div className="flex flex-col items-stretch gap-1">
                        <ImageIdeasToggleButton
                          open={ideasOpen}
                          onToggle={() =>
                            setExpandedImageIdeaId((prev) => (prev === item.id ? null : item.id))
                          }
                        />
                        <span className="truncate text-center font-mono text-[10px] text-slate-500 tabular-nums">
                          4 visual previews
                        </span>
                      </div>

                      {ENGINE_DISPATCH_BUTTONS.map((eng) => (
                        <div key={eng.id} className="flex flex-col items-stretch gap-1 min-w-0">
                          <button
                            type="button"
                            onClick={() => onDispatchToEngine(eng.id, item)}
                            className={`inline-flex w-full items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                              eng.id === 'satire-commentary'
                                ? 'border-slate-700 bg-[#0A0E17] text-slate-100 hover:border-emerald-500/60 hover:text-emerald-300'
                                : 'border-slate-700 bg-[#0A0E17] text-slate-300 hover:border-emerald-500/50 hover:text-slate-100'
                            }`}
                          >
                            {eng.id === 'satire-commentary' && <Send className="h-3 w-3 shrink-0" />}
                            <span className="truncate">{eng.buttonLabel}</span>
                          </button>
                          <span
                            className="truncate text-center font-mono text-[10px] text-emerald-400/90 tabular-nums"
                            title={`${eng.costLine} (${eng.paidNote})`}
                          >
                            {eng.costLine} · <span className="text-slate-500">{eng.paidNote}</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {ideasOpen && (
                    <EngineImageIdeasDrawer
                      item={item}
                      onDispatchToEngine={onDispatchToEngine}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
