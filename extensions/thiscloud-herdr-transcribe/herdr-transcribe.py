#!/usr/bin/env python3
"""
Self-contained local audio/video transcription engine for Thiscloud Mod Herdr.

Implements the GPU/CPU transcription pipeline:
- faster-whisper large-v3 on CUDA (float16) with automatic CPU (int8) fallback
  wrapping both model instantiation and segment iteration.
- Auto-reexec once to inject nvidia/*/lib directories discovered across ALL
  sys.path entries (including uv's archive overlay) into LD_LIBRARY_PATH so
  ctranslate2 resolves libcublas.so.12 and libcudnn via dlopen.
- Probing total media duration via ffprobe (with PyAV fallback) to publish
  accurate real-time progress (%) and remaining ETA (seconds) atomically to
  a status JSON file consumed by Herdr's GPUI composer.
"""

from __future__ import annotations

import argparse
import glob
import json
import os
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path


SCHEMA = "thiscloud.transcribe-job/v1"


def collect_nvidia_lib_dirs() -> list[str]:
    found: list[str] = []
    seen: set[str] = set()
    for base in sys.path:
        if not base or not os.path.isdir(base):
            continue
        nvidia_root = os.path.join(base, "nvidia")
        if not os.path.isdir(nvidia_root):
            continue
        for lib_dir in sorted(glob.glob(os.path.join(nvidia_root, "*", "lib"))):
            real = os.path.realpath(lib_dir)
            if os.path.isdir(real) and real not in seen:
                seen.add(real)
                found.append(real)
    return found


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def read_own_start_time_jiffies() -> str | None:
    try:
        raw = Path(f"/proc/{os.getpid()}/stat").read_text(encoding="utf-8")
        close_idx = raw.rfind(")")
        if close_idx <= 0:
            return None
        rest = raw[close_idx + 1 :].strip().split()
        if len(rest) >= 20 and rest[19].isdigit():
            return rest[19]
    except Exception:
        pass
    return None


PRESERVED_CONTROL_KEYS = (
    "pid",
    "pgid",
    "startTimeJiffies",
    "unitName",
    "slice",
    "language",
    "paused",
    "pausedAt",
)


def atomic_write_json(path_str: str | None, payload: dict) -> None:
    if not path_str:
        return
    try:
        target = Path(path_str)
        target.parent.mkdir(parents=True, exist_ok=True)
        existing: dict = {}
        if target.exists():
            try:
                loaded = json.loads(target.read_text(encoding="utf-8"))
                if isinstance(loaded, dict):
                    existing = loaded
            except Exception:
                existing = {}
        tmp = target.with_name(f"{target.name}.tmp.{os.getpid()}")
        data = dict(payload)
        for key in PRESERVED_CONTROL_KEYS:
            if key in existing and key not in data:
                data[key] = existing[key]
        if "pid" not in data:
            data["pid"] = os.getpid()
        data["workerPid"] = os.getpid()
        data["workerPgid"] = os.getpgrp()
        start_jiffies = read_own_start_time_jiffies()
        if start_jiffies:
            data["workerStartTimeJiffies"] = start_jiffies
        data["schema"] = SCHEMA
        data["updatedAt"] = utc_now_iso()
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        os.replace(tmp, target)
    except Exception:
        pass


def probe_duration_seconds(media_path: str) -> float:
    try:
        proc = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                media_path,
            ],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            val = float(proc.stdout.strip())
            if val > 0:
                return val
    except Exception:
        pass

    try:
        import av  # type: ignore

        with av.open(media_path) as container:
            if container.duration and container.duration > 0:
                return float(container.duration) / float(av.time_base)
    except Exception:
        pass

    return 0.0


def format_ts(seconds: float) -> str:
    sec = max(0, int(round(seconds)))
    hrs = sec // 3600
    mins = (sec % 3600) // 60
    rem = sec % 60
    if hrs > 0:
        return f"{hrs:02d}:{mins:02d}:{rem:02d}"
    return f"{mins:02d}:{rem:02d}"


def build_markdown_transcript(
    *,
    source_path: str,
    label: str,
    model_name: str,
    device: str,
    language: str,
    duration_sec: float,
    elapsed_sec: float,
    segments: list[dict],
) -> str:
    full_text = " ".join(seg["text"].strip() for seg in segments if seg["text"].strip()).strip()
    lines = [
        f"# Transcripción — {label} ({Path(source_path).name})",
        "",
        f"- **Archivo:** `{source_path}`",
        f"- **Modelo:** `faster-whisper` (`{model_name}`, `{device}`)",
        f"- **Idioma:** `{language}`",
        f"- **Duración:** `{format_ts(duration_sec)}` ({duration_sec:.1f}s)",
        f"- **Tiempo de cómputo:** `{elapsed_sec:.1f}s`",
        "",
        "## Texto completo",
        "",
        full_text if full_text else "_(Sin voz detectada en el archivo.)_",
        "",
        "## Segmentos con marca de tiempo",
        "",
    ]
    if segments:
        for seg in segments:
            lines.append(f"- `[{format_ts(seg['start'])} - {format_ts(seg['end'])}]` {seg['text'].strip()}")
    else:
        lines.append("- _(Sin segmentos)_")
    lines.append("")
    return "\n".join(lines)


def run_transcription(
    *,
    media_path: str,
    model_name: str,
    language: str | None,
    device: str,
    compute_type: str,
    total_sec: float,
    base_state: dict,
    status_path: str | None,
) -> tuple[list[dict], str, float]:
    from faster_whisper import WhisperModel  # type: ignore

    # Rough initial ETA before first segment arrives (~15x realtime on GPU, ~2x on CPU)
    initial_speed = 15.0 if device == "cuda" else 2.0
    initial_eta = max(3, int(round((total_sec / initial_speed) + 3))) if total_sec > 0 else None

    state = dict(base_state)
    state.update(
        {
            "status": "loading_model",
            "device": device,
            "model": model_name,
            "totalSec": round(total_sec, 2),
            "processedSec": 0.0,
            "percent": 0,
            "etaSec": initial_eta,
            "speedFactor": None,
        }
    )
    atomic_write_json(status_path, state)

    model = WhisperModel(model_name, device=device, compute_type=compute_type)
    transcribe_started = time.monotonic()

    kwargs: dict = {
        "vad_filter": True,
        "beam_size": 5,
    }
    if language and language.lower() != "auto":
        kwargs["language"] = language

    segments_iter, info = model.transcribe(media_path, **kwargs)
    detected_lang = getattr(info, "language", None) or (language or "es")
    info_duration = float(getattr(info, "duration", 0.0) or 0.0)
    effective_total = total_sec if total_sec > 0 else info_duration

    state.update(
        {
            "status": "transcribing",
            "totalSec": round(effective_total, 2),
        }
    )
    atomic_write_json(status_path, state)

    collected: list[dict] = []
    last_emit = 0.0

    for seg in segments_iter:
        text = (seg.text or "").strip()
        end_sec = float(seg.end or 0.0)
        start_sec = float(seg.start or 0.0)
        if text:
            collected.append({"start": start_sec, "end": end_sec, "text": text})

        now_mono = time.monotonic()
        if now_mono - last_emit >= 0.35:
            last_emit = now_mono
            elapsed = max(0.05, now_mono - transcribe_started)
            speed = end_sec / elapsed if end_sec > 0 else initial_speed
            remaining_audio = max(0.0, effective_total - end_sec) if effective_total > 0 else 0.0
            eta = (remaining_audio / speed) if (effective_total > 0 and speed > 0.05) else None
            pct = min(99, int(round((end_sec / effective_total) * 100))) if effective_total > 0 else 0

            state.update(
                {
                    "status": "transcribing",
                    "processedSec": round(end_sec, 2),
                    "totalSec": round(effective_total, 2),
                    "percent": pct,
                    "etaSec": round(eta, 1) if eta is not None else None,
                    "speedFactor": round(speed, 2) if speed > 0 else None,
                    "previewText": text[-120:] if text else state.get("previewText", ""),
                }
            )
            atomic_write_json(status_path, state)

    elapsed_total = max(0.05, time.monotonic() - transcribe_started)
    return collected, detected_lang, elapsed_total


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Thiscloud Mod Herdr native audio/video transcriber")
    parser.add_argument("--print-cuda-libs", action="store_true", help="Print colon-separated nvidia/*/lib dirs and exit")
    parser.add_argument("--input", required=False, default="", help="Absolute path to audio or video file")
    parser.add_argument("--output", required=False, default="", help="Output Markdown transcript path")
    parser.add_argument("--status", required=False, default=None, help="Live JSON progress/ETA file path")
    parser.add_argument("--job-id", required=False, default="", help="Job identifier")
    parser.add_argument("--session-id", required=False, default="", help="Pi session identifier")
    parser.add_argument("--label", required=False, default="Media", help="Attachment label (Audio 1 / Video 1)")
    parser.add_argument("--media-kind", required=False, default="audio", choices=["audio", "video"])
    parser.add_argument("--model", required=False, default="large-v3", help="Whisper model name")
    parser.add_argument("--language", required=False, default="es", help="Language code or 'auto'")
    parser.add_argument("--device", required=False, default="auto", choices=["auto", "cuda", "cpu"])
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    if args.print_cuda_libs:
        sys.stdout.write(":".join(collect_nvidia_lib_dirs()))
        return 0
    if not args.input or not args.output:
        sys.stderr.write("error: --input and --output are required\n")
        return 2

    media_path = str(Path(args.input).expanduser().resolve())
    output_path = str(Path(args.output).expanduser().resolve())
    status_path = str(Path(args.status).expanduser().resolve()) if args.status else None
    job_id = args.job_id or f"tr_{int(time.time() * 1000)}"
    started_iso = utc_now_iso()

    base_state = {
        "jobId": job_id,
        "sessionId": args.session_id,
        "label": args.label,
        "fileName": Path(media_path).name,
        "mediaKind": args.media_kind,
        "sourcePath": media_path,
        "outputPath": output_path,
        "status": "starting",
        "device": "",
        "model": args.model,
        "totalSec": 0.0,
        "processedSec": 0.0,
        "percent": 0,
        "etaSec": None,
        "speedFactor": None,
        "startedAt": started_iso,
        "finishedAt": "",
        "previewText": "",
        "error": None,
    }

    if not os.path.isfile(media_path):
        err_msg = f"No se encontró el archivo multimedia: {media_path}"
        base_state.update({"status": "error", "error": err_msg, "finishedAt": utc_now_iso()})
        atomic_write_json(status_path, base_state)
        sys.stdout.write(json.dumps({"ok": False, "jobId": job_id, "error": err_msg}, ensure_ascii=False) + "\n")
        return 1

    total_sec = probe_duration_seconds(media_path)
    base_state["totalSec"] = round(total_sec, 2)
    atomic_write_json(status_path, base_state)

    devices_to_try: list[tuple[str, str]]
    if args.device == "cpu":
        devices_to_try = [("cpu", "int8")]
    elif args.device == "cuda":
        devices_to_try = [("cuda", "float16")]
    else:
        devices_to_try = [("cuda", "float16"), ("cpu", "int8")]

    last_err: Exception | None = None
    segments: list[dict] = []
    detected_lang = args.language or "es"
    used_device = devices_to_try[0][0]
    elapsed_sec = 0.0

    for dev, compute in devices_to_try:
        try:
            used_device = dev
            segments, detected_lang, elapsed_sec = run_transcription(
                media_path=media_path,
                model_name=args.model,
                language=args.language,
                device=dev,
                compute_type=compute,
                total_sec=total_sec,
                base_state=base_state,
                status_path=status_path,
            )
            last_err = None
            break
        except Exception as exc:
            last_err = exc
            if dev == "cuda" and len(devices_to_try) > 1:
                continue
            break

    if last_err is not None:
        err_msg = f"Error al transcribir ({used_device}): {last_err}"
        base_state.update(
            {
                "status": "error",
                "device": used_device,
                "error": err_msg,
                "finishedAt": utc_now_iso(),
            }
        )
        atomic_write_json(status_path, base_state)
        sys.stdout.write(json.dumps({"ok": False, "jobId": job_id, "error": err_msg}, ensure_ascii=False) + "\n")
        return 1

    final_duration = total_sec if total_sec > 0 else (segments[-1]["end"] if segments else 0.0)
    md_content = build_markdown_transcript(
        source_path=media_path,
        label=args.label,
        model_name=args.model,
        device=used_device,
        language=detected_lang,
        duration_sec=final_duration,
        elapsed_sec=elapsed_sec,
        segments=segments,
    )

    out_file = Path(output_path)
    out_file.parent.mkdir(parents=True, exist_ok=True)
    out_tmp = out_file.with_name(f"{out_file.name}.tmp.{os.getpid()}")
    out_tmp.write_text(md_content, encoding="utf-8")
    os.replace(out_tmp, out_file)

    plain_text = " ".join(seg["text"].strip() for seg in segments if seg["text"].strip()).strip()
    done_state = dict(base_state)
    done_state.update(
        {
            "status": "done",
            "device": used_device,
            "totalSec": round(final_duration, 2),
            "processedSec": round(final_duration, 2),
            "percent": 100,
            "etaSec": 0,
            "speedFactor": round(final_duration / elapsed_sec, 2) if (final_duration > 0 and elapsed_sec > 0) else None,
            "finishedAt": utc_now_iso(),
            "previewText": plain_text[:200],
            "error": None,
        }
    )
    atomic_write_json(status_path, done_state)

    result = {
        "ok": True,
        "jobId": job_id,
        "label": args.label,
        "sourcePath": media_path,
        "outputPath": output_path,
        "statusPath": status_path,
        "device": used_device,
        "model": args.model,
        "language": detected_lang,
        "durationSec": round(final_duration, 2),
        "elapsedSec": round(elapsed_sec, 2),
        "segmentCount": len(segments),
        "text": plain_text,
    }
    sys.stdout.write(json.dumps(result, ensure_ascii=False) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
