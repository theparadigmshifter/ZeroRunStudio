import argparse
import json
import os
import re
import time
from datetime import datetime, timezone
from google import genai
from google.genai import types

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


def strip_json_fences(raw: str) -> str:
    cleaned = raw.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    return cleaned.strip() or "{}"


def call_gemini_json(client: genai.Client, system: str, prompt: str) -> dict:
    attempts = [
        (MODEL, 0),
        (FALLBACK_MODEL, 0.8),
        (EXTERNAL_FALLBACK_MODEL, 0.8),
        (QUATERNARY_FALLBACK_MODEL, 1.5),
        (EXTERNAL_FALLBACK_MODEL, 4.0),
    ]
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
            raw = strip_json_fences(resp.text or "{}")
            return json.loads(raw)
        except Exception as exc:
            last_err = exc
            msg = str(exc)
            print(f"[Gemini:{model_name}] retryable warning: {msg[:180]}")
            if any(k in msg for k in ("403", "API_KEY_INVALID", "API key not valid")):
                raise
            continue
    raise last_err


def run_satire_loop(client: genai.Client, topic: dict, winners: list, config: dict) -> dict:
    angle = call_gemini_json(
        client,
        "Extract the single most absurd or ironic detail in JSON: {angle, absurdityDetail}.",
        f"Community: {topic['community']}\nTitle: {topic['title']}\nContext: {topic.get('snippet', '')}",
    )

    few_shot = "\n".join(
        [f"- {w['hook']}" for w in winners if w.get("engineId") == "satire-commentary"][:4]
    )

    drafts_payload = call_gemini_json(
        client,
        "Write 3 deadpan 45s scripts (<115 words each) with a 3s hook. Return JSON: {drafts: [{hook, script}]}.",
        f"Angle: {angle.get('angle', '')}\nDetail: {angle.get('absurdityDetail', '')}\nWinning hooks:\n{few_shot}",
    )

    critic = call_gemini_json(
        client,
        "Score each draft 1-10 for comedic sting and originality. Return JSON: {scores: [int], feedback: str, bestIndex: int}.",
        json.dumps(drafts_payload.get("drafts", [])),
    )

    raw_scores = critic.get("scores") or [0]
    scores = [int(float(s)) for s in raw_scores] if raw_scores else [0]
    best_idx = int(critic.get("bestIndex", 0))
    max_score = max(scores)

    if max_score < 8:
        print(f"Score {max_score}/10 < 8. Running mandatory rewrite pass...")
        drafts_payload = call_gemini_json(
            client,
            "Rewrite 3 sharper deadpan scripts fixing the critic feedback. Return JSON: {drafts: [{hook, script}]}.",
            f"Feedback: {critic.get('feedback')}\nPrevious: {json.dumps(drafts_payload.get('drafts', []))}",
        )
        critic = call_gemini_json(
            client,
            "Re-score each draft 1-10. Return JSON: {scores: [int], feedback: str, bestIndex: int}.",
            json.dumps(drafts_payload.get("drafts", [])),
        )
        raw_scores = critic.get("scores") or [0]
        scores = [int(float(s)) for s in raw_scores] if raw_scores else [0]
        best_idx = int(critic.get("bestIndex", 0))
        max_score = max(scores)

    if max_score < 8 or not drafts_payload.get("drafts"):
        return {"status": "aborted", "score": max_score, "topic": topic, "engineId": "satire-commentary"}

    drafts = drafts_payload["drafts"]
    winning = drafts[best_idx if 0 <= best_idx < len(drafts) else 0]
    return {
        "status": "passed",
        "engineId": "satire-commentary",
        "score": max_score,
        "topic": topic,
        "hook": winning.get("hook", ""),
        "script": winning.get("script", ""),
        "amazonTag": config.get("affiliates", {}).get("amazonTag", ""),
    }


def run_vintage_comic(client: genai.Client, topic: dict, config: dict) -> dict:
    payload = call_gemini_json(
        client,
        "Write a 60s weird history/science narration script (130-150 words) and 6 halftone comic panels. "
        "Return JSON: {episodeTitle, narrationScript, panels: [{panelNumber, sceneDescription, narrationBanner, speechBubble, speaker}], posterPrintCta}.",
        f"Topic: {topic['title']}\nContext: {topic.get('snippet', '')}\nStore: {config.get('affiliates', {}).get('printfulStoreUrl', '')}",
    )
    return {
        "status": "passed",
        "engineId": "vintage-comic",
        "score": 9,
        "topic": topic,
        "hook": payload.get("episodeTitle", topic["title"]),
        "script": payload.get("narrationScript", ""),
        "panels": payload.get("panels", []),
    }


def run_trend_jack(client: genai.Client, topic: dict, config: dict) -> dict:
    payload = call_gemini_json(
        client,
        "Write 3 sharp X/Threads one-liners (<=230 chars, zero hashtags), pick the best (>=8/10), and craft a reply CTA. "
        "Return JSON: {selectedPost, score: int, replyFunnelHook}.",
        f"Trend: {topic['title']}\nNewsletter: {config.get('affiliates', {}).get('beehiivNewsletterUrl', '')}",
    )
    score = int(float(payload.get("score", 0)))
    return {
        "status": "passed" if score >= 8 else "aborted",
        "engineId": "trend-jacking",
        "score": score,
        "topic": topic,
        "selectedPost": payload.get("selectedPost", ""),
        "replyFunnelHook": payload.get("replyFunnelHook", ""),
    }


def run_seo_directory(client: genai.Client, topic: dict, config: dict) -> dict:
    payload = call_gemini_json(
        client,
        "Compile a programmatic buyer comparison guide in Markdown with a spec table and Amazon affiliate links. "
        "Return JSON: {slug, markdownContent}.",
        f"Query: {topic['title']}\nAmazon Tag: {config.get('affiliates', {}).get('amazonTag', '')}",
    )
    slug = payload.get("slug") or topic.get("topicHash", "guide")
    md_path = f"output/{slug}.md"
    os.makedirs("output", exist_ok=True)
    with open(md_path, "w", encoding="utf-8") as f:
        f.write(payload.get("markdownContent", ""))
    return {
        "status": "passed",
        "engineId": "seo-directory",
        "score": 9,
        "topic": topic,
        "markdownPath": md_path,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--engine", default="satire-commentary")
    args = parser.parse_args()

    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("Missing GEMINI_API_KEY secret in repository Settings > Secrets.")

    client = genai.Client(api_key=api_key)
    topics = load_json("data/pending_topics.json", [])
    winners = load_json("data/winners.json", [])
    history = load_json("data/history.json", [])
    config = load_json("config/engine_config.json", {})

    if not topics:
        print("No pending topics queued. Writing empty render queue.")
        save_json("output/ready_to_render.json", [])
        return

    results = []
    for idx, topic in enumerate(topics):
        if idx > 0:
            time.sleep(2.0)
        print(f"Processing [{idx + 1}/{len(topics)}] ({args.engine}): {topic.get('title', '')[:80]}")
        try:
            if args.engine == "vintage-comic":
                out = run_vintage_comic(client, topic, config)
            elif args.engine == "trend-jacking":
                out = run_trend_jack(client, topic, config)
            elif args.engine == "seo-directory":
                out = run_seo_directory(client, topic, config)
            else:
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
                print(f"Aborted topic '{topic['title']}' at quality gate (score {out.get('score')}/10).")
        except Exception as exc:
            print(f"Error processing topic '{topic.get('title', '')}': {exc}")
            if idx == 0 and len(topics) == 1:
                raise

    save_json("data/history.json", history[:200])
    save_json("output/ready_to_render.json", results)
    print(f"Completed {len(results)} passing outputs for engine '{args.engine}'.")


if __name__ == "__main__":
    main()
