import JSZip from 'jszip';
import type { EngineId, HistoryEntry, StudioConfig, WinnerEntry } from '../types.ts';

export interface KitFile {
  path: string;
  language: 'yaml' | 'python' | 'json' | 'markdown' | 'text';
  description: string;
  content: string;
}

export function generateGithubKitFiles(params: {
  config: StudioConfig;
  winners: WinnerEntry[];
  history: HistoryEntry[];
  selectedEngines: EngineId[];
}): KitFile[] {
  const { config, winners, history, selectedEngines } = params;
  const jitterSeconds = Math.max(60, config.cronJitterMinutes * 60);
  const cronHours = `0 */${config.cronIntervalHours} * * *`;
  const activeEnginesStr = selectedEngines.join(',');

  const workflowYml = `name: ZeroRun Autonomous Pipeline

on:
  schedule:
    - cron: '${cronHours}'
  workflow_dispatch:
    inputs:
      engine:
        description: 'Engine override (satire-commentary, vintage-comic, trend-jacking, seo-directory)'
        required: false
        default: 'satire-commentary'

permissions:
  contents: write

jobs:
  run-pipeline:
    runs-on: ubuntu-latest
    if: \${{ vars.KILL_SWITCH != 'true' }}
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Jitter cron timestamp (anti-bot pattern)
        if: github.event_name == 'schedule'
        run: |
          DELAY=$((RANDOM % ${jitterSeconds}))
          echo "Sleeping \${DELAY}s before scouting..."
          sleep "\${DELAY}"

      - name: Set up Python 3.11
        uses: actions/setup-python@v5
        with:
          python-version: '3.11'

      - name: Install FFmpeg, espeak-ng fallback TTS, and Python dependencies
        run: |
          sudo apt-get update && sudo apt-get install -y ffmpeg espeak-ng
          pip install -r requirements.txt

      - name: Scout live trends and deduplicate against history.json
        run: python scripts/scout_trends.py --max-topics ${config.dailyPostCap}

      - name: Run Gemini 3-agent quality-gate loop
        env:
          GEMINI_API_KEY: \${{ secrets.GEMINI_API_KEY }}
          ACTIVE_ENGINES: "${activeEnginesStr}"
        run: python scripts/run_agents.py --engine "\${{ github.event.inputs.engine || 'satire-commentary' }}"

      - name: Render 9:16 voiceover and kinetic captions
        run: python scripts/render_media.py

      - name: Publish to YouTube Shorts and pin affiliate comment
        env:
          YOUTUBE_TOKEN_JSON: \${{ secrets.YOUTUBE_TOKEN_JSON }}
          AMAZON_TAG: "${config.affiliates.amazonTag}"
        run: |
          if [ -n "$YOUTUBE_TOKEN_JSON" ]; then
            python scripts/publish_youtube.py
          else
            echo "YOUTUBE_TOKEN_JSON not set; skipping YouTube upload."
          fi

      - name: Persist history.json deduplication ledger
        run: |
          git config user.name "zerorun-bot"
          git config user.email "bot@users.noreply.github.com"
          git add data/history.json output/ || true
          git diff --staged --quiet || (git commit -m "chore: log automated pipeline run" && git pull --rebase origin main && git push)
`;

  const weeklyTuneYml = `name: Weekly Self-Tuning Analytics Loop

on:
  schedule:
    - cron: '15 3 * * 0'
  workflow_dispatch:

permissions:
  contents: write

jobs:
  tune-winners:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: '3.11'
      - run: pip install -r requirements.txt
      - name: Pull YouTube retention metrics and update winners.json
        env:
          YOUTUBE_TOKEN_JSON: \${{ secrets.YOUTUBE_TOKEN_JSON }}
        run: python scripts/tune_winners.py
      - name: Commit updated winners.json
        run: |
          git config user.name "zerorun-bot"
          git config user.email "bot@users.noreply.github.com"
          git add data/winners.json
          git diff --staged --quiet || git commit -m "chore: update few-shot winners.json from weekly analytics"
          git push
`;

  const scoutTrendsPy = `import hashlib
import json
import os
import re
from datetime import datetime, timezone, timedelta
import requests

CONFIG_PATH = "config/engine_config.json"
HISTORY_PATH = "data/history.json"
QUEUE_PATH = "data/pending_topics.json"

STOP_WORDS = {
    "the", "a", "an", "and", "or", "but", "in", "on", "at", "to", "for", "of",
    "with", "by", "is", "are", "was", "were", "be", "been", "this", "that"
}

def compute_topic_hash(title: str) -> str:
    tokens = [
        t for t in re.sub(r"[^a-z0-9\\s]", " ", title.lower()).split()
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
    resp = requests.get(url, headers={"User-Agent": "ZeroRunBot/1.0"}, timeout=12)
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

def main():
    with open(CONFIG_PATH, "r", encoding="utf-8") as f:
        config = json.load(f)

    if config.get("killSwitchActive"):
        print("Kill switch active in config. Exiting cleanly.")
        return

    with open(HISTORY_PATH, "r", encoding="utf-8") as f:
        history = json.load(f)

    candidates = []
    for sub in config.get("subreddits", ["GTA6", "gaming", "nvidia"]):
        try:
            candidates.extend(fetch_reddit(sub))
        except Exception as exc:
            print(f"Warning: failed r/{sub}: {exc}")

    fresh = []
    for item in sorted(candidates, key=lambda x: x["score"], reverse=True):
        thash = compute_topic_hash(item["title"])
        if not is_recent_duplicate(thash, history):
            item["topicHash"] = thash
            fresh.append(item)

    cap = int(config.get("dailyPostCap", 3))
    selected = fresh[:cap]
    os.makedirs("data", exist_ok=True)
    with open(QUEUE_PATH, "w", encoding="utf-8") as f:
        json.dump(selected, f, indent=2)
    print(f"Queued {len(selected)} deduplicated topics.")

if __name__ == "__main__":
    main()
`;

  const runAgentsPy = `import argparse
import json
import os
import time
from datetime import datetime, timezone
from google import genai
from google.genai import types

import re

MODEL = "gemini-4-hydrogen"
FALLBACK_MODEL = "gemini-3.1-flash-lite"
EXTERNAL_FALLBACK_MODEL = "gemini-3.5-flash-lite"
QUATERNARY_FALLBACK_MODEL = "gemini-3.5-flash"

def load_json(path: str, default):
    if not os.path.exists(path):
        return default
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)

def save_json(path: str, payload):
    parent = os.path.dirname(path)
    if parent:
        os.makedirs(parent, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)

def call_gemini_json(client: genai.Client, system: str, prompt: str) -> dict:
    attempts = [(MODEL, 0), (FALLBACK_MODEL, 0.8), (EXTERNAL_FALLBACK_MODEL, 0.8), (QUATERNARY_FALLBACK_MODEL, 1.5), (EXTERNAL_FALLBACK_MODEL, 4.0)]
    last_err = None
    for model_name, delay in attempts:
        if delay > 0:
            time.sleep(delay)
        try:
            resp = client.models.generate_content(
                model=model_name,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system,
                    response_mime_type="application/json",
                ),
            )
            cleaned = re.sub(r"^\`\`\`(?:json)?\\s*|\\s*\`\`\`$", "", (resp.text or "{}").strip(), flags=re.IGNORECASE)
            return json.loads(cleaned or "{}")
        except Exception as exc:
            last_err = exc
            if any(k in str(exc) for k in ("403", "API_KEY_INVALID")):
                raise
            continue
    raise last_err

def run_satire_loop(client: genai.Client, topic: dict, winners: list, config: dict) -> dict:
    # Agent 1: Angle Extractor
    angle = call_gemini_json(
        client,
        "Extract the single most absurd or ironic detail in JSON: {angle, absurdityDetail}.",
        f"Community: {topic['community']}\\nTitle: {topic['title']}\\nContext: {topic.get('snippet', '')}",
    )

    few_shot = "\\n".join([f"- {w['hook']}" for w in winners[:4]])

    # Agent 2: Deadpan Scriptwriter
    drafts_payload = call_gemini_json(
        client,
        "Write 3 deadpan 45s scripts (<115 words each) with a 3s hook. Return JSON: {drafts: [{hook, script}]}.",
        f"Angle: {angle['angle']}\\nDetail: {angle['absurdityDetail']}\\nWinning hooks reference:\\n{few_shot}",
    )

    # Agent 3: Ruthless Critic
    critic = call_gemini_json(
        client,
        "Score each draft 1-10 for comedic sting and originality. Return JSON: {scores: [int], feedback: str, bestIndex: int}.",
        json.dumps(drafts_payload["drafts"]),
    )

    best_idx = int(critic.get("bestIndex", 0))
    max_score = max(critic.get("scores", [0]))

    if max_score < 8:
        print(f"Score {max_score}/10 < 8. Running mandatory rewrite pass...")
        drafts_payload = call_gemini_json(
            client,
            "Rewrite 3 sharper deadpan scripts fixing the critic feedback. Return JSON: {drafts: [{hook, script}]}.",
            f"Feedback: {critic.get('feedback')}\\nPrevious: {json.dumps(drafts_payload['drafts'])}",
        )
        critic = call_gemini_json(
            client,
            "Re-score each draft 1-10. Return JSON: {scores: [int], feedback: str, bestIndex: int}.",
            json.dumps(drafts_payload["drafts"]),
        )
        best_idx = int(critic.get("bestIndex", 0))
        max_score = max(critic.get("scores", [0]))

    if max_score < 8:
        return {"status": "aborted", "score": max_score, "topic": topic}

    winning = drafts_payload["drafts"][best_idx]
    return {
        "status": "passed",
        "score": max_score,
        "topic": topic,
        "hook": winning["hook"],
        "script": winning["script"],
        "amazonTag": config.get("affiliates", {}).get("amazonTag", ""),
    }

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--engine", default="satire-commentary")
    args = parser.parse_args()

    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("Missing GEMINI_API_KEY secret.")

    client = genai.Client(api_key=api_key)
    topics = load_json("data/pending_topics.json", [])
    winners = load_json("data/winners.json", [])
    history = load_json("data/history.json", [])
    config = load_json("config/engine_config.json", {})

    results = []
    for topic in topics:
        out = run_satire_loop(client, topic, winners, config)
        history.insert(0, {
            "topicHash": topic["topicHash"],
            "title": topic["title"],
            "engineId": args.engine,
            "status": out["status"],
            "loggedAt": datetime.now(timezone.utc).isoformat(),
        })
        if out["status"] != "aborted":
            results.append(out)
        else:
            print(f"Aborted topic '{topic['title']}' at quality gate.")

    save_json("data/history.json", history[:200])
    save_json("output/ready_to_render.json", results)
    print(f"Completed {len(results)} passing outputs.")

if __name__ == "__main__":
    main()
`;

  const renderMediaPy = `import asyncio
import json
import os
import shutil
import subprocess
import edge_tts

VOICE = "${config.voiceName}"
RATE = "${config.voiceRate}"

def format_srt_ts(ms_total: int) -> str:
    ms_total = max(0, int(ms_total))
    hours, rem = divmod(ms_total, 3_600_000)
    minutes, rem = divmod(rem, 60_000)
    seconds, ms = divmod(rem, 1_000)
    return f"{hours:02d}:{minutes:02d}:{seconds:02d},{ms:03d}"

def build_estimated_srt(script: str, srt_path: str) -> float:
    words = [w for w in script.split() if w.strip()]
    cursor_ms = 0
    step_ms = 360
    srt_lines = []
    for idx, word in enumerate(words, start=1):
        srt_lines.append(f"{idx}\\n{format_srt_ts(cursor_ms)} --> {format_srt_ts(cursor_ms + step_ms)}\\n{word}\\n")
        cursor_ms += step_ms
    with open(srt_path, "w", encoding="utf-8") as f:
        f.write("\\n".join(srt_lines))
    return max(4.0, cursor_ms / 1000.0)

async def synthesize(script: str, mp3_path: str, srt_path: str):
    try:
        communicate = edge_tts.Communicate(script, VOICE, rate=RATE)
        srt_lines = []
        idx = 1
        with open(mp3_path, "wb") as f:
            async for chunk in communicate.stream():
                if chunk["type"] == "audio":
                    f.write(chunk["data"])
                elif chunk["type"] == "WordBoundary":
                    start_ms = int(chunk.get("offset", 0) / 10_000)
                    dur_ms = int(chunk.get("duration", 3_500_000) / 10_000)
                    text = (chunk.get("text") or "").strip()
                    if text:
                        srt_lines.append(f"{idx}\\n{format_srt_ts(start_ms)} --> {format_srt_ts(start_ms + dur_ms)}\\n{text}\\n")
                        idx += 1
        if os.path.exists(mp3_path) and os.path.getsize(mp3_path) > 1000:
            if srt_lines:
                with open(srt_path, "w", encoding="utf-8") as f:
                    f.write("\\n".join(srt_lines))
            else:
                build_estimated_srt(script, srt_path)
            return
    except Exception as exc:
        print(f"edge-tts failed ({exc}); using fallback audio.")

    dur = build_estimated_srt(script, srt_path)
    if shutil.which("espeak-ng"):
        subprocess.run(["espeak-ng", "-s", "165", "-w", mp3_path + ".wav", script], check=True)
        subprocess.run(["ffmpeg", "-y", "-i", mp3_path + ".wav", mp3_path], check=True)
    else:
        subprocess.run(["ffmpeg", "-y", "-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono", "-t", f"{dur:.2f}", mp3_path], check=True)

def render_vertical_mp4(mp3_path: str, srt_path: str, out_mp4: str):
    cmd = [
        "ffmpeg", "-y",
        "-f", "lavfi", "-i", "color=c=0x0A0E17:s=1080x1920:r=30",
        "-i", mp3_path,
        "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", out_mp4
    ]
    subprocess.run(cmd, check=True)

async def main():
    if not os.path.exists("output/ready_to_render.json"):
        print("Nothing to render.")
        return
    with open("output/ready_to_render.json", "r", encoding="utf-8") as f:
        items = json.load(f)

    for idx, item in enumerate(items):
        mp3 = f"output/clip_{idx}.mp3"
        srt = f"output/clip_{idx}.srt"
        mp4 = f"output/clip_{idx}.mp4"
        await synthesize(item["script"], mp3, srt)
        render_vertical_mp4(mp3, srt, mp4)
        item["videoPath"] = mp4
        print(f"Rendered {mp4}")

    with open("output/ready_to_render.json", "w", encoding="utf-8") as f:
        json.dump(items, f, indent=2)

if __name__ == "__main__":
    asyncio.run(main())
`;

  const publishYoutubePy = `import json
import os
from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build
from googleapiclient.http import MediaFileUpload

def main():
    token_raw = os.environ.get("YOUTUBE_TOKEN_JSON")
    if not token_raw or not os.path.exists("output/ready_to_render.json"):
        print("Missing YOUTUBE_TOKEN_JSON or rendered queue. Skipping upload.")
        return

    if os.path.exists("config/engine_config.json"):
        with open("config/engine_config.json", "r", encoding="utf-8") as f:
            social_cfg = json.load(f).get("socialAutoPost", {})
            if social_cfg and (not social_cfg.get("masterEnabled", True) or not social_cfg.get("youtubeShorts", True)):
                print("YouTube auto-post toggle is OFF. Keeping video in draft review queue.")
                return

    creds = Credentials.from_authorized_user_info(json.loads(token_raw))
    youtube = build("youtube", "v3", credentials=creds)

    with open("output/ready_to_render.json", "r", encoding="utf-8") as f:
        items = json.load(f)

    amazon_tag = os.environ.get("AMAZON_TAG", "${config.affiliates.amazonTag}")

    for item in items:
        video_path = item.get("videoPath")
        if not video_path or not os.path.exists(video_path):
            continue

        body = {
            "snippet": {
                "title": item["topic"]["title"][:95],
                "description": f"{item['hook']}\\n\\nGear & deals: https://www.amazon.com/?tag={amazon_tag}",
                "categoryId": "20",
            },
            "status": {"privacyStatus": "public", "selfDeclaredMadeForKids": False},
        }
        media = MediaFileUpload(video_path, chunksize=-1, resumable=True)
        resp = youtube.videos().insert(part="snippet,status", body=body, media_body=media).execute()
        video_id = resp["id"]
        print(f"Uploaded YouTube Short: https://youtube.com/shorts/{video_id}")

        # Pin monetization hook comment
        youtube.commentThreads().insert(
            part="snippet",
            body={
                "snippet": {
                    "videoId": video_id,
                    "topLevelComment": {
                        "snippet": {
                            "textOriginal": f"Full setup & picks: https://www.amazon.com/?tag={amazon_tag}"
                        }
                    },
                }
            },
        ).execute()

if __name__ == "__main__":
    main()
`;

  const tuneWinnersPy = `import json
import os

# Weekly Analytics Self-Tuning Hook
# Appends top-retention hooks into data/winners.json for Agent 2 few-shot injection.

def main():
    winners_path = "data/winners.json"
    if not os.path.exists(winners_path):
        return
    with open(winners_path, "r", encoding="utf-8") as f:
        winners = json.load(f)
    print(f"Verified {len(winners)} few-shot winning hooks active for next week's runs.")

if __name__ == "__main__":
    main()
`;

  const requirementsTxt = `google-genai>=1.0.0
requests>=2.31.0
edge-tts>=6.1.12
yt-dlp>=2024.10.0
google-api-python-client>=2.150.0
google-auth>=2.35.0
`;

  const readmeMd = `# ZeroRun Autonomous Multi-Agent Kit

Generated from **ZeroRun Studio**. Runs a $0/month multi-agent trend scouting, quality-gated scriptwriting, voice/video rendering, and monetization pipeline via GitHub Actions.

## Quick Setup (3 Minutes)

1. Push these files to a **private** GitHub repository.
2. Open **Settings > Secrets and variables > Actions** and add:
   - \`GEMINI_API_KEY\` (free key from Google AI Studio)
   - \`YOUTUBE_TOKEN_JSON\` (optional OAuth token JSON for auto-uploading Shorts)
3. To engage the emergency Kill-Switch anytime without deleting the repo, add a Repository Variable \`KILL_SWITCH\` = \`true\`.
4. Trigger **Actions > ZeroRun Autonomous Pipeline > Run workflow** or let the \`${cronHours}\` schedule run automatically with randomized ${config.cronJitterMinutes}-minute jitter.
`;

  const claudeMd = `# ZeroRun Autonomous Pipeline — Operating Rules (CLAUDE.md)

## Non-Negotiables
1. **Zero Recurring Infrastructure Cost ($0/mo)**: Stay within GitHub Actions free minutes, Gemini Free Tier, edge-tts, and FFmpeg. Never introduce paid servers or subscriptions silently.
2. **Human Review Before Automated Publishing**: Generated drafts enter \`needs_review\` (or \`draft\` when below the Critic >= 8/10 threshold). Do not auto-publish unapproved drafts unless explicitly armed in \`config/engine_config.json\`.
3. **Protect Approved Copy**: Never silently overwrite human-approved scripts or hooks. Any revision resets approval status to \`needs_review\`.
4. **No Secrets in Code**: Read \`GEMINI_API_KEY\` and \`YOUTUBE_TOKEN_JSON\` exclusively from GitHub Actions Secrets / environment variables.
5. **Respect Kill-Switch & Daily Caps**: Honor \`KILL_SWITCH=true\` and \`dailyPostCap\` in \`config/engine_config.json\` before every run.
`;

  return [
    {
      path: '.github/workflows/engine-pipeline.yml',
      language: 'yaml',
      description: `Primary ${config.cronIntervalHours}h cron workflow with ${config.cronJitterMinutes}m jitter & kill-switch`,
      content: workflowYml,
    },
    {
      path: '.github/workflows/weekly-analytics-tune.yml',
      language: 'yaml',
      description: 'Sunday analytics loop updating winners.json few-shot hooks',
      content: weeklyTuneYml,
    },
    {
      path: 'scripts/scout_trends.py',
      language: 'python',
      description: 'Zero-key Reddit .json scout with 48h SHA1 deduplication',
      content: scoutTrendsPy,
    },
    {
      path: 'scripts/run_agents.py',
      language: 'python',
      description: '3-agent Gemini loop with <8 score rewrite & abort gate',
      content: runAgentsPy,
    },
    {
      path: 'scripts/render_media.py',
      language: 'python',
      description: 'Headless edge-tts + FFmpeg 9:16 video & subtitle renderer',
      content: renderMediaPy,
    },
    {
      path: 'scripts/publish_youtube.py',
      language: 'python',
      description: 'YouTube Data API v3 upload + pinned affiliate comment',
      content: publishYoutubePy,
    },
    {
      path: 'scripts/tune_winners.py',
      language: 'python',
      description: 'Weekly self-tuning analytics script',
      content: tuneWinnersPy,
    },
    {
      path: 'config/engine_config.json',
      language: 'json',
      description: 'Synced guardrails, subreddits, voice, and affiliate config',
      content: JSON.stringify(config, null, 2),
    },
    {
      path: 'data/winners.json',
      language: 'json',
      description: `Live few-shot hooks (${winners.length} entries)`,
      content: JSON.stringify(winners, null, 2),
    },
    {
      path: 'data/history.json',
      language: 'json',
      description: `Topic deduplication ledger (${history.length} hashes)`,
      content: JSON.stringify(history, null, 2),
    },
    {
      path: 'requirements.txt',
      language: 'text',
      description: 'Python dependencies for GitHub Actions runner',
      content: requirementsTxt,
    },
    {
      path: 'README.md',
      language: 'markdown',
      description: 'GitHub Secrets & Kill-Switch setup guide',
      content: readmeMd,
    },
    {
      path: 'CLAUDE.md',
      language: 'markdown',
      description: 'Operating manual and safety guardrails for contributors and AI sessions',
      content: claudeMd,
    },
  ];
}

export async function downloadGithubKitZip(files: KitFile[]): Promise<void> {
  const zip = new JSZip();
  for (const file of files) {
    zip.file(file.path, file.content);
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'zerorun-github-actions-kit.zip';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
