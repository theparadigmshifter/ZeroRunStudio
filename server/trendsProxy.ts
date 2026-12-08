import crypto from 'crypto';
import type { HistoryEntry, TrendCandidate } from '../src/types.ts';

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of',
  'with', 'by', 'is', 'are', 'was', 'were', 'be', 'been', 'this', 'that',
  'it', 'as', 'from', 'new', 'about', 'after', 'over', 'into', 'just', 'why',
  'how', 'what', 'when', 'who', 'will', 'can', 'has', 'have', 'had', 'not',
]);

export function computeTopicHash(title: string): string {
  const normalizedTokens = title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 2 && !STOP_WORDS.has(token))
    .slice(0, 6)
    .sort();

  const signature = normalizedTokens.join('-') || title.toLowerCase().trim();
  return crypto.createHash('sha1').update(signature).digest('hex').slice(0, 12);
}

function isWithin48Hours(isoDate: string): boolean {
  const time = Date.parse(isoDate);
  if (Number.isNaN(time)) return false;
  return Date.now() - time < 48 * 60 * 60 * 1000;
}

function checkDuplicate(topicHash: string, history: HistoryEntry[]): boolean {
  return history.some((entry) => entry.topicHash === topicHash && isWithin48Hours(entry.loggedAt));
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface RedditListingChild {
  data?: {
    id?: string;
    title?: string;
    permalink?: string;
    url?: string;
    score?: number;
    num_comments?: number;
    selftext?: string;
    subreddit?: string;
    stickied?: boolean;
    thumbnail?: string;
    preview?: {
      images?: Array<{
        source?: { url?: string };
      }>;
    };
  };
}

function extractSafeThumbUrl(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const cleaned = raw.replace(/&amp;/g, '&').trim();
  if (!/^https:\/\//i.test(cleaned)) return undefined;
  return cleaned;
}

function extractRedditThumbnail(post: NonNullable<RedditListingChild['data']>): string | undefined {
  const previewSrc = extractSafeThumbUrl(post.preview?.images?.[0]?.source?.url);
  if (previewSrc) return previewSrc;
  const thumb = extractSafeThumbUrl(post.thumbnail);
  if (thumb) return thumb;
  if (post.url && /\.(?:png|jpe?g|webp)(?:\?.*)?$/i.test(post.url)) {
    return extractSafeThumbUrl(post.url);
  }
  return undefined;
}

async function tryFetchRedditJson(endpoint: string): Promise<RedditListingChild[] | null> {
  try {
    const response = await fetch(endpoint, {
      headers: {
        'User-Agent': 'ZeroRunStudio/1.0 (trend-scout-proxy)',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(5500),
    });

    if (!response.ok) return null;
    const contentType = response.headers.get('content-type') ?? '';
    const raw = await response.text();
    const trimmed = raw.trim();

    if (!trimmed.startsWith('{') && !contentType.includes('application/json')) {
      return null;
    }

    const json = JSON.parse(trimmed) as { data?: { children?: RedditListingChild[] } };
    return json.data?.children ?? null;
  } catch {
    return null;
  }
}

interface LemmyPostView {
  post?: {
    id?: number;
    name?: string;
    url?: string;
    ap_id?: string;
    body?: string;
    thumbnail_url?: string;
  };
  community?: {
    name?: string;
    title?: string;
  };
  counts?: {
    score?: number;
    comments?: number;
  };
}

const SUBREDDIT_TO_LEMMY: Record<string, { community?: string; query: string }> = {
  todayilearned: { community: 'til', query: 'today i learned' },
  gaming: { community: 'gaming', query: 'gaming' },
  nvidia: { query: 'nvidia OR RTX OR GPU' },
  gta6: { query: 'GTA 6 OR GTA6' },
  technology: { community: 'technology', query: 'technology' },
  movies: { community: 'movies', query: 'movies' },
  pcgaming: { community: 'pcgaming', query: 'pc gaming' },
  hardware: { community: 'hardware', query: 'computer hardware' },
};

async function fetchLemmyCandidates(
  queryOrSub: string,
  sort: 'hot' | 'rising',
  history: HistoryEntry[],
  communitySlug?: string
): Promise<TrendCandidate[]> {
  const lemmySort = sort === 'rising' ? 'New' : 'Hot';
  const fetchedAt = new Date().toISOString();

  const parseLemmyPosts = (posts: LemmyPostView[], labelFallback: string): TrendCandidate[] =>
    posts
      .filter((p) => {
        const title = p.post?.name?.trim() ?? '';
        return Boolean(title) && !/^redirect\s*-/i.test(title);
      })
      .slice(0, 8)
      .map((p) => {
        const title = p.post?.name?.trim() ?? 'Untitled discussion';
        const topicHash = computeTopicHash(title);
        const body = (p.post?.body ?? '').replace(/\s+/g, ' ').trim().slice(0, 240);
        const communityName = p.community?.name ? `Lemmy · !${p.community.name}` : labelFallback;
        return {
          id: `lemmy-${p.post?.id ?? topicHash}`,
          source: 'reddit' as const,
          community: communityName,
          title,
          url: p.post?.ap_id ?? p.post?.url ?? `https://lemmy.world/post/${p.post?.id ?? ''}`,
          score: p.counts?.score ?? 0,
          comments: p.counts?.comments ?? 0,
          snippet: body || `Community thread on ${communityName} (${p.counts?.comments ?? 0} comments).`,
          topicHash,
          isDuplicate: checkDuplicate(topicHash, history),
          fetchedAt,
          thumbnailUrl: extractSafeThumbUrl(p.post?.thumbnail_url),
        };
      });

  try {
    if (communitySlug) {
      const listUrl = `https://lemmy.world/api/v3/post/list?community_name=${encodeURIComponent(
        communitySlug
      )}&sort=${lemmySort}&limit=10`;
      const resp = await fetch(listUrl, { signal: AbortSignal.timeout(6000) });
      if (resp.ok) {
        const json = (await resp.json()) as { posts?: LemmyPostView[] };
        const parsed = parseLemmyPosts(json.posts ?? [], `Lemmy · !${communitySlug}`);
        if (parsed.length >= 3) return parsed;
      }
    }

    const searchUrl = `https://lemmy.world/api/v3/search?q=${encodeURIComponent(
      queryOrSub
    )}&type_=Posts&sort=${lemmySort}&limit=10`;
    const resp = await fetch(searchUrl, { signal: AbortSignal.timeout(6000) });
    if (!resp.ok) return [];
    const json = (await resp.json()) as { posts?: LemmyPostView[] };
    return parseLemmyPosts(json.posts ?? [], `Lemmy · ${queryOrSub}`);
  } catch {
    return [];
  }
}

async function fetchGoogleNewsCandidates(
  query: string,
  label: string,
  history: HistoryEntry[]
): Promise<TrendCandidate[]> {
  try {
    const endpoint = `https://news.google.com/rss/search?q=${encodeURIComponent(
      `${query} when:14d`
    )}&hl=en-US&gl=US&ceid=US:en`;
    const resp = await fetch(endpoint, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; ZeroRunStudio/1.0)',
        Accept: 'application/rss+xml, application/xml, text/xml',
      },
      signal: AbortSignal.timeout(6500),
    });
    if (!resp.ok) return [];
    const xml = await resp.text();
    const fetchedAt = new Date().toISOString();

    const matches = [
      ...xml.matchAll(
        /<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>[\s\S]*?(?:<pubDate>([\s\S]*?)<\/pubDate>)?[\s\S]*?(?:<source[^>]*>([\s\S]*?)<\/source>)?[\s\S]*?<\/item>/g
      ),
    ];

    return matches.slice(0, 8).map((m, idx) => {
      const rawTitle = decodeXmlEntities(m[1] ?? '');
      const url = decodeXmlEntities(m[2] ?? '');
      const pubDate = decodeXmlEntities(m[3] ?? '');
      const publisher = decodeXmlEntities(m[4] ?? '') || 'Google News';
      const cleanTitle = rawTitle.replace(/\s+-\s+[^-]+$/, '').trim() || rawTitle;
      const topicHash = computeTopicHash(cleanTitle);

      return {
        id: `gnews-${topicHash}-${idx}`,
        source: 'reddit' as const,
        community: `${label} · ${publisher}`,
        title: cleanTitle,
        url,
        score: Math.max(10, 120 - idx * 12),
        comments: 0,
        snippet: pubDate ? `Published ${pubDate} via ${publisher}.` : `Trending story via ${publisher}.`,
        topicHash,
        isDuplicate: checkDuplicate(topicHash, history),
        fetchedAt,
      };
    });
  } catch {
    return [];
  }
}

interface HnAlgoliaHit {
  objectID?: string;
  title?: string;
  url?: string;
  points?: number;
  num_comments?: number;
  story_text?: string;
}

async function fetchHnAlgoliaCandidates(
  query: string,
  sort: 'hot' | 'rising',
  label: string,
  history: HistoryEntry[]
): Promise<TrendCandidate[]> {
  try {
    const endpointName = sort === 'rising' ? 'search_by_date' : 'search';
    const url = `https://hn.algolia.com/api/v1/${endpointName}?query=${encodeURIComponent(
      query
    )}&tags=story&hitsPerPage=8`;
    const resp = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!resp.ok) return [];
    const json = (await resp.json()) as { hits?: HnAlgoliaHit[] };
    const fetchedAt = new Date().toISOString();

    return (json.hits ?? [])
      .filter((h) => Boolean(h.title))
      .slice(0, 6)
      .map((h) => {
        const title = h.title ?? 'Untitled HN story';
        const topicHash = computeTopicHash(title);
        return {
          id: `hn-algolia-${h.objectID ?? topicHash}`,
          source: 'hackernews' as const,
          community: `${label} · HN`,
          title,
          url: h.url || `https://news.ycombinator.com/item?id=${h.objectID ?? ''}`,
          score: h.points ?? 0,
          comments: h.num_comments ?? 0,
          snippet: h.story_text
            ? decodeXmlEntities(h.story_text).slice(0, 220)
            : `Hacker News search match (${h.points ?? 0} pts, ${h.num_comments ?? 0} comments).`,
          topicHash,
          isDuplicate: checkDuplicate(topicHash, history),
          fetchedAt,
        };
      });
  } catch {
    return [];
  }
}

function dedupeCandidates(candidates: TrendCandidate[], limit = 12): TrendCandidate[] {
  const seen = new Set<string>();
  const out: TrendCandidate[] = [];
  for (const item of candidates) {
    if (seen.has(item.topicHash)) continue;
    seen.add(item.topicHash);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

export async function fetchRedditTrends(
  subreddit: string,
  sort: 'hot' | 'rising',
  history: HistoryEntry[]
): Promise<TrendCandidate[]> {
  const cleanSub = subreddit.replace(/^r\//i, '').replace(/[^a-zA-Z0-9_]/g, '');
  if (!cleanSub) {
    throw new Error('Invalid subreddit name.');
  }

  // 1. Try direct Reddit JSON first (works when self-hosted outside cloud proxy IPs)
  const redditChildren = await tryFetchRedditJson(
    `https://www.reddit.com/r/${encodeURIComponent(cleanSub)}/${sort}.json?limit=15`
  );
  const fetchedAt = new Date().toISOString();

  if (redditChildren && redditChildren.length > 0) {
    return redditChildren
      .map((c) => c.data)
      .filter((d): d is NonNullable<RedditListingChild['data']> => Boolean(d && d.title && !d.stickied))
      .slice(0, 10)
      .map((post) => {
        const title = post.title ?? 'Untitled thread';
        const topicHash = computeTopicHash(title);
        const snippet = (post.selftext ?? '').replace(/\s+/g, ' ').trim().slice(0, 260);
        return {
          id: `reddit-${post.id ?? topicHash}`,
          source: 'reddit' as const,
          community: `r/${post.subreddit ?? cleanSub}`,
          title,
          url: post.permalink ? `https://www.reddit.com${post.permalink}` : (post.url ?? ''),
          score: post.score ?? 0,
          comments: post.num_comments ?? 0,
          snippet:
            snippet ||
            `Trending thread in r/${post.subreddit ?? cleanSub} with ${post.num_comments ?? 0} comments.`,
          topicHash,
          isDuplicate: checkDuplicate(topicHash, history),
          fetchedAt,
          thumbnailUrl: extractRedditThumbnail(post),
        };
      });
  }

  // 2. Live multi-source fallback (Lemmy communities + Google News RSS + HN Algolia)
  const mapped = SUBREDDIT_TO_LEMMY[cleanSub.toLowerCase()];
  const newsQuery = mapped?.query ?? cleanSub.replace(/_/g, ' ');
  const lemmySearchQuery = cleanSub.toLowerCase() === 'todayilearned' ? 'TIL' : cleanSub.replace(/_/g, ' ');

  const [lemmyItems, newsItems, hnItems] = await Promise.all([
    fetchLemmyCandidates(lemmySearchQuery, sort, history, mapped?.community),
    fetchGoogleNewsCandidates(newsQuery, `r/${cleanSub}`, history),
    fetchHnAlgoliaCandidates(cleanSub.replace(/_/g, ' '), sort, `r/${cleanSub}`, history),
  ]);

  const combined = dedupeCandidates([...lemmyItems, ...newsItems, ...hnItems], 12);
  if (combined.length === 0) {
    throw new Error(`No live upstream trends returned for r/${cleanSub}.`);
  }
  return combined;
}

interface HnItem {
  id: number;
  title?: string;
  url?: string;
  score?: number;
  descendants?: number;
  text?: string;
  type?: string;
}

export async function fetchHackerNewsTrends(
  history: HistoryEntry[]
): Promise<TrendCandidate[]> {
  const idsResp = await fetch('https://hacker-news.firebaseio.com/v0/topstories.json', {
    signal: AbortSignal.timeout(8000),
  });
  if (!idsResp.ok) {
    throw new Error(`Hacker News API returned HTTP ${idsResp.status}`);
  }

  const ids = (await idsResp.json()) as number[];
  const topIds = ids.slice(0, 12);

  const items = await Promise.all(
    topIds.map(async (id) => {
      const r = await fetch(`https://hacker-news.firebaseio.com/v0/item/${id}.json`, {
        signal: AbortSignal.timeout(6000),
      });
      if (!r.ok) return null;
      return (await r.json()) as HnItem;
    })
  );

  const fetchedAt = new Date().toISOString();
  return items
    .filter((item): item is HnItem => Boolean(item && item.title))
    .map((item) => {
      const title = item.title ?? 'Untitled HN story';
      const topicHash = computeTopicHash(title);
      return {
        id: `hn-${item.id}`,
        source: 'hackernews' as const,
        community: 'Hacker News',
        title,
        url: item.url ?? `https://news.ycombinator.com/item?id=${item.id}`,
        score: item.score ?? 0,
        comments: item.descendants ?? 0,
        snippet: item.text
          ? item.text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240)
          : `Top Hacker News discussion (${item.score ?? 0} pts, ${item.descendants ?? 0} comments).`,
        topicHash,
        isDuplicate: checkDuplicate(topicHash, history),
        fetchedAt,
      };
    });
}

export async function searchRedditTopics(
  query: string,
  sort: 'hot' | 'rising',
  history: HistoryEntry[]
): Promise<TrendCandidate[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    throw new Error('Search keyword is required.');
  }

  // 1. Try direct Reddit search JSON first
  const redditSort = sort === 'rising' ? 'new' : 'hot';
  const redditChildren = await tryFetchRedditJson(
    `https://www.reddit.com/search.json?q=${encodeURIComponent(cleanQuery)}&sort=${redditSort}&limit=15`
  );
  const fetchedAt = new Date().toISOString();

  if (redditChildren && redditChildren.length > 0) {
    return redditChildren
      .map((c) => c.data)
      .filter((d): d is NonNullable<RedditListingChild['data']> => Boolean(d && d.title && !d.stickied))
      .slice(0, 12)
      .map((post) => {
        const title = post.title ?? 'Untitled thread';
        const topicHash = computeTopicHash(title);
        const snippet = (post.selftext ?? '').replace(/\s+/g, ' ').trim().slice(0, 260);
        return {
          id: `reddit-search-${post.id ?? topicHash}`,
          source: 'reddit' as const,
          community: `r/${post.subreddit ?? 'all'}`,
          title,
          url: post.permalink ? `https://www.reddit.com${post.permalink}` : (post.url ?? ''),
          score: post.score ?? 0,
          comments: post.num_comments ?? 0,
          snippet: snippet || `Matched "${cleanQuery}" in r/${post.subreddit ?? 'all'}.`,
          topicHash,
          isDuplicate: checkDuplicate(topicHash, history),
          fetchedAt,
          thumbnailUrl: extractRedditThumbnail(post),
        };
      });
  }

  // 2. Live multi-source search fallback (Lemmy + Google News RSS + HN Algolia)
  const [lemmyItems, newsItems, hnItems] = await Promise.all([
    fetchLemmyCandidates(cleanQuery, sort, history),
    fetchGoogleNewsCandidates(cleanQuery, `Search "${cleanQuery}"`, history),
    fetchHnAlgoliaCandidates(cleanQuery, sort, 'Search', history),
  ]);

  const combined = dedupeCandidates([...lemmyItems, ...newsItems, ...hnItems], 12);
  if (combined.length === 0) {
    throw new Error(`No live search results found for "${cleanQuery}".`);
  }
  return combined;
}
