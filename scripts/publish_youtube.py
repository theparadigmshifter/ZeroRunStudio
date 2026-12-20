import json
import os
from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build
from googleapiclient.http import MediaFileUpload

PLACEHOLDER_AMAZON_TAGS = {"", "zerorun-20", "yourtag-20", "example-20"}
FTC_AMAZON_DISCLOSURE = "As an Amazon Associate I earn from qualifying purchases."


def build_video_description(hook: str, amazon_tag: str) -> str:
    """Builds a compliant Shorts description without placeholder affiliate links."""
    base = (hook or "").strip()
    cleaned_tag = (amazon_tag or "").strip()
    if cleaned_tag.lower() in PLACEHOLDER_AMAZON_TAGS:
        return base
    affiliate_block = (
        f"Gear & picks: https://www.amazon.com/?tag={cleaned_tag}\n"
        f"{FTC_AMAZON_DISCLOSURE}"
    )
    return f"{base}\n\n{affiliate_block}" if base else affiliate_block


def main():
    token_raw = os.environ.get("YOUTUBE_TOKEN_JSON")
    queue_path = "output/ready_to_render.json"
    if not token_raw or not os.path.exists(queue_path):
        print("Missing YOUTUBE_TOKEN_JSON or rendered queue. Skipping upload.")
        return

    creds = Credentials.from_authorized_user_info(json.loads(token_raw))
    youtube = build("youtube", "v3", credentials=creds)

    with open(queue_path, "r", encoding="utf-8") as f:
        items = json.load(f)

    if os.environ.get("KILL_SWITCH", "").lower() == "true":
        print("KILL_SWITCH env active. Aborting YouTube upload.")
        return

    amazon_tag = ""
    if os.path.exists("config/engine_config.json"):
        with open("config/engine_config.json", "r", encoding="utf-8") as f:
            cfg = json.load(f)
            if cfg.get("killSwitchActive"):
                print("Kill-Switch active in config/engine_config.json. Aborting YouTube upload.")
                return
            amazon_tag = cfg.get("affiliates", {}).get("amazonTag", "")
            social_cfg = cfg.get("socialAutoPost", {})
            if social_cfg and (
                not social_cfg.get("masterEnabled", True)
                or not social_cfg.get("youtubeShorts", True)
            ):
                print("YouTube auto-post toggle is OFF in engine_config.json. Keeping rendered video in draft review queue.")
                return

    requested_privacy = os.environ.get("YOUTUBE_PRIVACY_STATUS", "unlisted").lower()
    if requested_privacy not in ("private", "unlisted", "public"):
        requested_privacy = "unlisted"

    for item in items:
        if item.get("quarantined") or item.get("audioMissing"):
            print(f"Skipping quarantined run {item.get('runId')} (missing audio / failed QC).")
            continue

        video_path = item.get("videoPath")
        if not video_path or not os.path.exists(video_path):
            continue

        # Human-in-the-loop guardrail: unattended runs stage as unlisted/private unless explicitly approved/locked
        review_status = item.get("reviewStatus", "needs_review")
        item_privacy = item.get("privacyStatus", requested_privacy)
        privacy = item_privacy if item_privacy in ("private", "unlisted") else "unlisted"
        if requested_privacy == "public" and review_status in ("approved", "locked"):
            privacy = "public"

        description = build_video_description(item.get("hook", ""), amazon_tag)
        body = {
            "snippet": {
                "title": (item.get("title") or item["topic"]["title"])[:95],
                "description": description,
                "categoryId": "20",
            },
            "status": {
                "privacyStatus": privacy,
                "selfDeclaredMadeForKids": False,
                "containsSyntheticMedia": True,
            },
        }
        media = MediaFileUpload(video_path, chunksize=-1, resumable=True)
        resp = youtube.videos().insert(
            part="snippet,status", body=body, media_body=media
        ).execute()
        video_id = resp["id"]
        print(f"Uploaded YouTube Short ({privacy}, synthetic-disclosed): https://youtube.com/shorts/{video_id}")


if __name__ == "__main__":
    main()
