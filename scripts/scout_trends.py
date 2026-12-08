import argparse
import hashlib
import json
import os
import re
from datetime import datetime, timedelta, timezone
import requests

CONFIG_PATH = "config/engine_config.json"
HISTORY_PATH = "data/history.json"
QUEUE_PATH = "data/pending_topics.json"

STOP_WORDS = {
    "the", "a", "an", "and", "or", "but", "in", "on", "at", "to", "for", "of",
    "with", "by", "is", "are", "was", "were", "be", "been", "this", "that",
    "it", "as", "from", "new", "about", "after", "over", "into", "just", "why",
}


def compute_topic_hash(title: str) -> str:
    tokens = [
        t for t in re.sub(r"[^a-z0-9\s]", " ", title.lower()).split()
        if len(t) > 2 and t not in STOP_WORDS
    ][:6]
    sig = "-".join(sorted(tokens)) or title.lower().strip()
    return hashlib.sha1(sig.encode("utf-8")).hexdigest()[:12]


def is_recent_duplicate(topic_hash: str, history: list) -> bool:
    cutoff = datetime.now(timezone.utc) - timedelta(hours=48)
    for item in history:
        if item.get("topicHash") == topic_hash:
            try:
                logged = datetime.fromisoformat(item["loggedAt"].replace("Z", "+00:00"))
                if logged > cutoff:
                    return True
            except Exception:
                return True
    return False


def fetch_reddit(subreddit: str) -> list:
    url = f"https://www.reddit.com/r/{subreddit}/hot.json?limit=12"
    resp = requests.get(
        url,
        headers={"User-Agent": "ZeroRunStudioBot/1.0 (+https://github.com)"},
        timeout=12,
    )
    resp.raise_for_status()
    children = resp.json().get("data", {}).get("children", [])
    posts = []
    for child in children:
        d = child.get("data", {})
        if d.get("stickied") or not d.get("title"):
            continue
        posts.append({
            "source": "reddit",
            "community": f"r/{subreddit}",
            "title": d["title"],
            "snippet": (d.get("selftext") or "")[:300],
            "score": d.get("score", 0),
            "url": f"https://www.reddit.com{d.get('permalink', '')}",
        })
    return posts


def fetch_hacker_news(limit: int = 12) -> list:
    ids_resp = requests.get(
        "https://hacker-news.firebaseio.com/v0/topstories.json", timeout=10
    )
    ids_resp.raise_for_status()
    posts = []
    for item_id in ids_resp.json()[:limit]:
        item_resp = requests.get(
            f"https://hacker-news.firebaseio.com/v0/item/{item_id}.json", timeout=8
        )
        if not item_resp.ok:
            continue
        item = item_resp.json() or {}
        if not item.get("title"):
            continue
        posts.append({
            "source": "hackernews",
            "community": "Hacker News",
            "title": item["title"],
            "snippet": re.sub(r"<[^>]+>", " ", item.get("text") or "")[:280].strip(),
            "score": item.get("score", 0),
            "url": item.get("url") or f"https://news.ycombinator.com/item?id={item_id}",
        })
    return posts


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--max-topics", type=int, default=3)
    args = parser.parse_args()

    with open(CONFIG_PATH, "r", encoding="utf-8") as f:
        config = json.load(f)

    if config.get("killSwitchActive"):
        print("Kill switch active in config/engine_config.json. Exiting cleanly.")
        return

    with open(HISTORY_PATH, "r", encoding="utf-8") as f:
        history = json.load(f)

    candidates = []
    for sub in config.get("subreddits", ["GTA6", "gaming", "nvidia"]):
        try:
            candidates.extend(fetch_reddit(sub))
        except Exception as exc:
            print(f"Warning: failed r/{sub}: {exc}")

    # Always pull Hacker News if Reddit rate-limits runner IPs or as extra signal
    if len(candidates) < 3:
        try:
            candidates.extend(fetch_hacker_news(limit=12))
        except Exception as exc:
            print(f"Warning: failed Hacker News fallback: {exc}")

    fresh = []
    seen_hashes = set()
    for item in sorted(candidates, key=lambda x: x["score"], reverse=True):
        thash = compute_topic_hash(item["title"])
        if thash in seen_hashes:
            continue
        seen_hashes.add(thash)
        if not is_recent_duplicate(thash, history):
            item["topicHash"] = thash
            fresh.append(item)

    cap = min(args.max_topics, int(config.get("dailyPostCap", 3)))
    selected = fresh[:cap]
    os.makedirs("data", exist_ok=True)
    with open(QUEUE_PATH, "w", encoding="utf-8") as f:
        json.dump(selected, f, indent=2)
    print(f"Queued {len(selected)} deduplicated topics.")


if __name__ == "__main__":
    main()
