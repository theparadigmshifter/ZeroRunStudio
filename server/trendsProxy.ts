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
  };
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

  const endpoint = `https://www.reddit.com/r/${encodeURIComponent(cleanSub)}/${sort}.json?limit=15`;
  const response = await fetch(endpoint, {
    headers: {
      'User-Agent': 'ZeroRunStudio/1.0 (trend-scout-proxy)',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`Reddit returned HTTP ${response.status} for r/${cleanSub}`);
  }

  const json = (await response.json()) as {
    data?: { children?: RedditListingChild[] };
  };

  const children = json.data?.children ?? [];
  const fetchedAt = new Date().toISOString();

  return children
    .map((c) => c.data)
    .filter((d): d is NonNullable<RedditListingChild['data']> => Boolean(d && d.title && !d.stickied))
    .slice(0, 10)
    .map((post) => {
      const title = post.title ?? 'Untitled thread';
      const topicHash = computeTopicHash(title);
      const snippet = (post.selftext ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 260);
      return {
        id: `reddit-${post.id ?? topicHash}`,
        source: 'reddit' as const,
        community: `r/${post.subreddit ?? cleanSub}`,
        title,
        url: post.permalink ? `https://www.reddit.com${post.permalink}` : (post.url ?? ''),
        score: post.score ?? 0,
        comments: post.num_comments ?? 0,
        snippet: snippet || `Trending thread in r/${post.subreddit ?? cleanSub} with ${post.num_comments ?? 0} comments.`,
        topicHash,
        isDuplicate: checkDuplicate(topicHash, history),
        fetchedAt,
      };
    });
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
