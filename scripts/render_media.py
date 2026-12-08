import asyncio
import json
import os
import shutil
import subprocess
import edge_tts

CONFIG_PATH = "config/engine_config.json"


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
        start = format_srt_ts(cursor_ms)
        end = format_srt_ts(cursor_ms + step_ms)
        srt_lines.append(f"{idx}\n{start} --> {end}\n{word}\n")
        cursor_ms += step_ms
    with open(srt_path, "w", encoding="utf-8") as f:
        f.write("\n".join(srt_lines))
    return max(4.0, cursor_ms / 1000.0)


async def synthesize(script: str, voice: str, rate: str, audio_path: str, srt_path: str):
    os.makedirs(os.path.dirname(audio_path), exist_ok=True)
    try:
        communicate = edge_tts.Communicate(script, voice, rate=rate)
        srt_lines = []
        idx = 1
        with open(audio_path, "wb") as f:
            async for chunk in communicate.stream():
                if chunk["type"] == "audio":
                    f.write(chunk["data"])
                elif chunk["type"] == "WordBoundary":
                    start_ms = int(chunk.get("offset", 0) / 10_000)
                    dur_ms = int(chunk.get("duration", 3_500_000) / 10_000)
                    text = (chunk.get("text") or "").strip()
                    if text:
                        srt_lines.append(
                            f"{idx}\n{format_srt_ts(start_ms)} --> {format_srt_ts(start_ms + dur_ms)}\n{text}\n"
                        )
                        idx += 1

        if os.path.exists(audio_path) and os.path.getsize(audio_path) > 1000:
            if srt_lines:
                with open(srt_path, "w", encoding="utf-8") as f:
                    f.write("\n".join(srt_lines))
            else:
                build_estimated_srt(script, srt_path)
            return
    except Exception as exc:
        print(f"edge-tts failed ({exc}); switching to local fallback TTS...")

    duration_sec = build_estimated_srt(script, srt_path)
    wav_tmp = audio_path + ".wav"
    if shutil.which("espeak-ng"):
        subprocess.run(["espeak-ng", "-s", "165", "-w", wav_tmp, script], check=True)
        subprocess.run(["ffmpeg", "-y", "-i", wav_tmp, audio_path], check=True)
        if os.path.exists(wav_tmp):
            os.remove(wav_tmp)
        print("Rendered fallback audio using espeak-ng.")
    else:
        subprocess.run(
            [
                "ffmpeg", "-y",
                "-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono",
                "-t", f"{duration_sec:.2f}",
                audio_path,
            ],
            check=True,
        )
        print("Rendered timed silent audio fallback (no TTS binary available).")


def render_vertical_mp4(audio_path: str, srt_path: str, out_mp4: str):
    has_srt = os.path.exists(srt_path) and os.path.getsize(srt_path) > 0
    if has_srt:
        vf_cmd = [
            "ffmpeg", "-y",
            "-f", "lavfi", "-i", "color=c=0x0A0E17:s=1080x1920:r=30",
            "-i", audio_path,
            "-vf", f"subtitles={srt_path}:force_style='Fontsize=18,PrimaryColour=&H00FFFFFF,Alignment=10'",
            "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", out_mp4,
        ]
        res = subprocess.run(vf_cmd, capture_output=True, text=True)
        if res.returncode == 0:
            return
        print(f"Subtitle burn-in warning; retrying clean canvas encode: {res.stderr[-200:]}")

    fallback_cmd = [
        "ffmpeg", "-y",
        "-f", "lavfi", "-i", "color=c=0x0A0E17:s=1080x1920:r=30",
        "-i", audio_path,
        "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", out_mp4,
    ]
    subprocess.run(fallback_cmd, check=True)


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
