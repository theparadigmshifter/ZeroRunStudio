import asyncio
import json
import os
import subprocess
import edge_tts

CONFIG_PATH = "config/engine_config.json"


def format_srt_ts(ticks_100ns: int) -> str:
    ms_total = max(0, int(ticks_100ns / 10_000))
    hours, rem = divmod(ms_total, 3_600_000)
    minutes, rem = divmod(rem, 60_000)
    seconds, ms = divmod(rem, 1_000)
    return f"{hours:02d}:{minutes:02d}:{seconds:02d},{ms:03d}"


async def synthesize(script: str, voice: str, rate: str, mp3_path: str, srt_path: str):
    communicate = edge_tts.Communicate(script, voice, rate=rate)
    srt_lines = []
    idx = 1
    with open(mp3_path, "wb") as f:
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                f.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                start = format_srt_ts(chunk.get("offset", 0))
                end = format_srt_ts(chunk.get("offset", 0) + chunk.get("duration", 3500000))
                text = (chunk.get("text") or "").strip()
                if text:
                    srt_lines.append(f"{idx}\n{start} --> {end}\n{text}\n")
                    idx += 1

    with open(srt_path, "w", encoding="utf-8") as f:
        f.write("\n".join(srt_lines))


def render_vertical_mp4(mp3_path: str, srt_path: str, out_mp4: str):
    vf = f"subtitles={srt_path}:force_style='Fontsize=18,PrimaryColour=&H00FFFFFF,Alignment=10'" if os.path.getsize(srt_path) > 0 else "null"
    cmd = [
        "ffmpeg", "-y",
        "-f", "lavfi", "-i", "color=c=0x0A0E17:s=1080x1920:r=30",
        "-i", mp3_path,
        "-vf", vf,
        "-shortest", "-c:v", "libx264", "-c:a", "aac", out_mp4,
    ]
    subprocess.run(cmd, check=True)


async def main():
    queue_path = "output/ready_to_render.json"
    if not os.path.exists(queue_path):
        print("Nothing to render.")
        return

    with open(queue_path, "r", encoding="utf-8") as f:
        items = json.load(f)

    voice = "en-US-ChristopherNeural"
    rate = "+8%"
    if os.path.exists(CONFIG_PATH):
        with open(CONFIG_PATH, "r", encoding="utf-8") as f:
            cfg = json.load(f)
            voice = cfg.get("voiceName", voice)
            rate = cfg.get("voiceRate", rate)

    for idx, item in enumerate(items):
        script = item.get("script")
        if not script:
            continue
        mp3 = f"output/clip_{idx}.mp3"
        srt = f"output/clip_{idx}.srt"
        mp4 = f"output/clip_{idx}.mp4"
        await synthesize(script, voice, rate, mp3, srt)
        render_vertical_mp4(mp3, srt, mp4)
        item["videoPath"] = mp4
        print(f"Rendered {mp4}")

    with open(queue_path, "w", encoding="utf-8") as f:
        json.dump(items, f, indent=2)


if __name__ == "__main__":
    asyncio.run(main())
