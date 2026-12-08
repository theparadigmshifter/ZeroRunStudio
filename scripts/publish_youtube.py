import json
import os
from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build
from googleapiclient.http import MediaFileUpload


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

    amazon_tag = "zerorun-20"
    if os.path.exists("config/engine_config.json"):
        with open("config/engine_config.json", "r", encoding="utf-8") as f:
            cfg = json.load(f)
            amazon_tag = cfg.get("affiliates", {}).get("amazonTag", amazon_tag)
            social_cfg = cfg.get("socialAutoPost", {})
            if social_cfg and (
                not social_cfg.get("masterEnabled", True)
                or not social_cfg.get("youtubeShorts", True)
            ):
                print("YouTube auto-post toggle is OFF in engine_config.json. Keeping rendered video in draft review queue.")
                return

    for item in items:
        video_path = item.get("videoPath")
        if not video_path or not os.path.exists(video_path):
            continue

        body = {
            "snippet": {
                "title": item["topic"]["title"][:95],
                "description": f"{item.get('hook', '')}\n\nGear & deals: https://www.amazon.com/?tag={amazon_tag}",
                "categoryId": "20",
            },
            "status": {"privacyStatus": "public", "selfDeclaredMadeForKids": False},
        }
        media = MediaFileUpload(video_path, chunksize=-1, resumable=True)
        resp = youtube.videos().insert(
            part="snippet,status", body=body, media_body=media
        ).execute()
        video_id = resp["id"]
        print(f"Uploaded YouTube Short: https://youtube.com/shorts/{video_id}")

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
