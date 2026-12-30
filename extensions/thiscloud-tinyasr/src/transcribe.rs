//! Native audio/video file transcription compatible with `thiscloud.transcribe-job/v1`.
//! Streams PCM via `ffmpeg` (or reads 16kHz mono WAV directly) so audio RAM stays ~2-3 MiB.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use tinyasr::{lid, Models, Transcription, Word, DEFAULT_BEAM, DEFAULT_CONTEXT_SCORE, SAMPLE_RATE};

use crate::polish::{extract_context_phrases, load_rules, polish, ReplacementRule};
use crate::protocol::{json_escape, parse_flat_json_object, JsonVal};

const SCHEMA: &str = "thiscloud.transcribe-job/v1";

const PRESERVED_CONTROL_KEYS: &[&str] = &[
    "pid",
    "pgid",
    "startTimeJiffies",
    "unitName",
    "slice",
    "language",
    "paused",
    "pausedAt",
];

pub struct TranscribeArgs {
    pub models_dir: PathBuf,
    pub model_file: String,
    pub input: PathBuf,
    pub output: PathBuf,
    pub status: Option<PathBuf>,
    pub job_id: String,
    pub session_id: String,
    pub label: String,
    pub media_kind: String,
    pub language: String,
    pub threads: usize,
    pub beam: usize,
}

fn utc_now_iso() -> String {
    let dur = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
    let secs = dur.as_secs() as i64;
    let millis = dur.subsec_millis();
    // Civil date from Unix days (Howard Hinnant algorithm)
    let z = secs.div_euclid(86_400) + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    let rem = secs.rem_euclid(86_400);
    let hh = rem / 3600;
    let mm = (rem % 3600) / 60;
    let ss = rem % 60;
    format!("{year:04}-{m:02}-{d:02}T{hh:02}:{mm:02}:{ss:02}.{millis:03}Z")
}

#[cfg(target_os = "linux")]
fn read_linux_proc_self_meta() -> (Option<i64>, Option<String>) {
    let raw = match fs::read_to_string(format!("/proc/{}/stat", std::process::id())) {
        Ok(s) => s,
        Err(_) => return (None, None),
    };
    let Some(close_idx) = raw.rfind(')') else {
        return (None, None);
    };
    let rest: Vec<&str> = raw[close_idx + 1..].trim().split_whitespace().collect();
    let pgrp = rest.get(2).and_then(|s| s.parse::<i64>().ok());
    let jiffies = rest.get(19).filter(|s| s.chars().all(|c| c.is_ascii_digit())).map(|s| s.to_string());
    (pgrp, jiffies)
}

#[cfg(not(target_os = "linux"))]
fn read_linux_proc_self_meta() -> (Option<i64>, Option<String>) {
    (None, None)
}

fn format_ts(seconds: f64) -> String {
    let sec = seconds.max(0.0).round() as u64;
    let hrs = sec / 3600;
    let mins = (sec % 3600) / 60;
    let rem = sec % 60;
    if hrs > 0 {
        format!("{hrs:02}:{mins:02}:{rem:02}")
    } else {
        format!("{mins:02}:{rem:02}")
    }
}

fn probe_duration_seconds(media_path: &Path) -> f64 {
    if let Ok(out) = Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
        ])
        .arg(media_path)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .output()
    {
        if out.status.success() {
            if let Ok(s) = std::str::from_utf8(&out.stdout) {
                if let Ok(val) = s.trim().parse::<f64>() {
                    if val.is_finite() && val > 0.0 {
                        return val;
                    }
                }
            }
        }
    }
    // Fallback for plain 16kHz mono s16le WAV files when ffprobe is unavailable
    if let Ok(pcm) = read_simple_wav_16k(media_path) {
        return pcm.len() as f64 / SAMPLE_RATE as f64;
    }
    0.0
}

fn read_simple_wav_16k(path: &Path) -> Result<Vec<f32>, String> {
    let data = fs::read(path).map_err(|e| format!("cannot read wav: {e}"))?;
    if data.len() < 44 || &data[0..4] != b"RIFF" || &data[8..12] != b"WAVE" {
        return Err("not a WAV file".into());
    }
    let mut pos = 12usize;
    let mut audio_format = 1u16;
    let mut channels = 1u16;
    let mut sr = 16000u32;
    let mut bits = 16u16;
    let mut data_range = None;
    while pos + 8 <= data.len() {
        let id = &data[pos..pos + 4];
        let sz = u32::from_le_bytes(data[pos + 4..pos + 8].try_into().unwrap()) as usize;
        let bs = pos + 8;
        let be = (bs + sz).min(data.len());
        if id == b"fmt " && be - bs >= 16 {
            audio_format = u16::from_le_bytes(data[bs..bs + 2].try_into().unwrap());
            channels = u16::from_le_bytes(data[bs + 2..bs + 4].try_into().unwrap());
            sr = u32::from_le_bytes(data[bs + 4..bs + 8].try_into().unwrap());
            bits = u16::from_le_bytes(data[bs + 14..bs + 16].try_into().unwrap());
        } else if id == b"data" {
            data_range = Some((bs, be));
            break;
        }
        pos = bs + sz + (sz & 1);
    }
    let (s, e) = data_range.ok_or("missing data chunk")?;
    if sr != SAMPLE_RATE || audio_format != 1 || bits != 16 || channels == 0 {
        return Err("unsupported wav format for direct read".into());
    }
    let step = 2 * channels as usize;
    let raw = &data[s..e];
    let mut mono = Vec::with_capacity(raw.len() / step);
    for frame in raw.chunks_exact(step) {
        let mut acc = 0.0f32;
        for c in 0..channels as usize {
            acc += i16::from_le_bytes([frame[c * 2], frame[c * 2 + 1]]) as f32 / 32768.0;
        }
        mono.push(acc / channels as f32);
    }
    Ok(mono)
}

fn format_words_plain(words: &[Word]) -> String {
    let mut out = String::new();
    for w in words {
        if !out.is_empty() && !w.join && !out.ends_with('\n') {
            out.push(' ');
        }
        out.push_str(&w.text);
    }
    out
}

fn words_to_segments(words: &[Word], rules: &[ReplacementRule], voseo: bool) -> Vec<(f64, f64, String)> {
    let mut segments: Vec<(f64, f64, String)> = Vec::new();
    let mut cur_start = 0.0f64;
    let mut cur_end = 0.0f64;
    let mut cur_words: Vec<Word> = Vec::new();

    let flush = |segs: &mut Vec<(f64, f64, String)>, cw: &mut Vec<Word>, st: f64, en: f64| {
        if cw.is_empty() {
            return;
        }
        let raw = format_words_plain(cw).replace('\n', " ");
        let cleaned = polish(raw.trim(), rules, voseo);
        if !cleaned.is_empty() {
            segs.push((st, en, cleaned));
        }
        cw.clear();
    };

    for w in words {
        if w.text.contains('\n') {
            flush(&mut segments, &mut cur_words, cur_start, cur_end);
            continue;
        }
        if cur_words.is_empty() {
            cur_start = w.start as f64;
        }
        cur_end = w.end as f64;
        let ends_sentence = w.text.ends_with('.') || w.text.ends_with('?') || w.text.ends_with('!');
        cur_words.push(w.clone());
        if ends_sentence || (cur_end - cur_start) >= 12.0 || cur_words.len() >= 24 {
            flush(&mut segments, &mut cur_words, cur_start, cur_end);
        }
    }
    flush(&mut segments, &mut cur_words, cur_start, cur_end);
    segments
}

fn serialize_json_val(v: &JsonVal) -> String {
    match v {
        JsonVal::Str(s) => format!("\"{}\"", json_escape(s)),
        JsonVal::Num(n) => n.clone(),
        JsonVal::Bool(b) => if *b { "true".into() } else { "false".into() },
        JsonVal::Null => "null".into(),
        JsonVal::Raw(r) => r.clone(),
    }
}

fn atomic_write_status(status_path: Option<&Path>, fields: &[(String, JsonVal)]) {
    let Some(target) = status_path else { return };
    if let Some(parent) = target.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let existing: HashMap<String, JsonVal> = fs::read_to_string(target)
        .ok()
        .and_then(|raw| parse_flat_json_object(&raw).ok())
        .unwrap_or_default();

    let mut merged: Vec<(String, JsonVal)> = Vec::new();
    let has_key = |k: &str, list: &[(String, JsonVal)]| list.iter().any(|(ek, _)| ek == k);

    for (k, v) in fields {
        merged.push((k.clone(), v.clone()));
    }
    for &key in PRESERVED_CONTROL_KEYS {
        if !has_key(key, &merged) {
            if let Some(val) = existing.get(key) {
                merged.push((key.to_string(), val.clone()));
            }
        }
    }
    let own_pid = std::process::id().to_string();
    if !has_key("pid", &merged) {
        merged.push(("pid".into(), JsonVal::Num(own_pid.clone())));
    }
    merged.push(("workerPid".into(), JsonVal::Num(own_pid)));
    let (pgrp, jiffies) = read_linux_proc_self_meta();
    if let Some(pg) = pgrp {
        merged.push(("workerPgid".into(), JsonVal::Num(pg.to_string())));
    }
    if let Some(jf) = jiffies {
        merged.push(("workerStartTimeJiffies".into(), JsonVal::Str(jf)));
    }
    merged.push(("schema".into(), JsonVal::Str(SCHEMA.into())));
    merged.push(("updatedAt".into(), JsonVal::Str(utc_now_iso())));

    let mut body = String::from("{\n");
    for (idx, (k, v)) in merged.iter().enumerate() {
        let comma = if idx + 1 < merged.len() { "," } else { "" };
        body.push_str(&format!("  \"{}\": {}{}\n", json_escape(k), serialize_json_val(v), comma));
    }
    body.push_str("}\n");

    let tmp = target.with_file_name(format!(
        "{}.tmp.{}",
        target.file_name().and_then(|n| n.to_str()).unwrap_or("status"),
        std::process::id()
    ));
    if fs::write(&tmp, body).is_ok() {
        let _ = fs::rename(&tmp, target);
    }
}

fn build_status_fields(
    args: &TranscribeArgs,
    resolved_lang: Option<&str>,
    started_iso: &str,
    status: &str,
    total_sec: f64,
    processed_sec: f64,
    percent: u32,
    eta_sec: Option<f64>,
    speed_factor: Option<f64>,
    finished_at: &str,
    preview_text: &str,
    error: Option<&str>,
) -> Vec<(String, JsonVal)> {
    let mut fields = vec![
        ("jobId".into(), JsonVal::Str(args.job_id.clone())),
        ("sessionId".into(), JsonVal::Str(args.session_id.clone())),
        ("label".into(), JsonVal::Str(args.label.clone())),
        (
            "fileName".into(),
            JsonVal::Str(
                args.input
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("media")
                    .to_string(),
            ),
        ),
        ("mediaKind".into(), JsonVal::Str(args.media_kind.clone())),
        ("sourcePath".into(), JsonVal::Str(args.input.display().to_string())),
        ("outputPath".into(), JsonVal::Str(args.output.display().to_string())),
        ("status".into(), JsonVal::Str(status.into())),
        ("device".into(), JsonVal::Str("cpu".into())),
        ("model".into(), JsonVal::Str("tinyasr".into())),
        ("totalSec".into(), JsonVal::Num(format!("{total_sec:.2}"))),
        ("processedSec".into(), JsonVal::Num(format!("{processed_sec:.2}"))),
        ("percent".into(), JsonVal::Num(percent.to_string())),
        (
            "etaSec".into(),
            match eta_sec {
                Some(v) => JsonVal::Num(format!("{v:.1}")),
                None => JsonVal::Null,
            },
        ),
        (
            "speedFactor".into(),
            match speed_factor {
                Some(v) => JsonVal::Num(format!("{v:.2}")),
                None => JsonVal::Null,
            },
        ),
        ("startedAt".into(), JsonVal::Str(started_iso.into())),
        ("finishedAt".into(), JsonVal::Str(finished_at.into())),
        ("previewText".into(), JsonVal::Str(preview_text.into())),
        (
            "error".into(),
            match error {
                Some(e) => JsonVal::Str(e.into()),
                None => JsonVal::Null,
            },
        ),
    ];
    if let Some(lang) = resolved_lang {
        fields.push(("language".into(), JsonVal::Str(lang.into())));
    }
    fields
}

fn load_rules_from_paths(paths: &[PathBuf]) -> Vec<ReplacementRule> {
    let mut chunks = Vec::new();
    for p in paths {
        if let Ok(content) = fs::read_to_string(p) {
            chunks.push(content);
        }
    }
    if chunks.is_empty() {
        Vec::new()
    } else {
        load_rules(&chunks.join("\n"))
    }
}

fn spawn_pcm_reader(
    input: &Path,
) -> Result<(Option<(std::process::Child, std::thread::JoinHandle<String>)>, Box<dyn Read>), String> {
    if let Ok(mut child) = Command::new("ffmpeg")
        .args(["-v", "error", "-i"])
        .arg(input)
        .args(["-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
    {
        if let Some(stdout) = child.stdout.take() {
            let stderr_pipe = child.stderr.take();
            let err_handle = std::thread::spawn(move || {
                let mut buf = String::new();
                if let Some(mut se) = stderr_pipe {
                    let _ = se.read_to_string(&mut buf);
                }
                buf
            });
            return Ok((Some((child, err_handle)), Box::new(stdout)));
        }
    }
    // Direct 16kHz mono WAV fallback when ffmpeg is absent
    let pcm = read_simple_wav_16k(input)
        .map_err(|_| format!("ffmpeg no está disponible y no se pudo leer directamente {}", input.display()))?;
    let mut bytes = Vec::with_capacity(pcm.len() * 2);
    for s in pcm {
        let v = (s.clamp(-1.0, 1.0) * 32767.0).round() as i16;
        bytes.extend_from_slice(&v.to_le_bytes());
    }
    Ok((None, Box::new(io::Cursor::new(bytes))))
}

fn detect_language_with_tinylid(
    models_dir: &Path,
    vad_path: &Path,
    candidates: &[&str],
    pcm_head: &[f32],
    threads: usize,
) -> Option<String> {
    let lid_path = models_dir.join("tinylid.bin");
    let lid_bytes = fs::read(&lid_path).ok()?;
    let mut model = lid::Model::from_bytes(&lid_bytes).ok()?;
    if let Ok(vad_bytes) = fs::read(vad_path) {
        let _ = model.set_vad(&vad_bytes);
    }
    model.set_threads(threads);
    model.detect(pcm_head, candidates).map(|(lang, _p)| lang)
}

pub fn run_transcribe_file(args: TranscribeArgs, replacement_paths: &[PathBuf]) -> i32 {
    let started_iso = utc_now_iso();
    if !args.input.is_file() {
        let err = format!("No se encontró el archivo multimedia: {}", args.input.display());
        let fields = build_status_fields(&args, None, &started_iso, "error", 0.0, 0.0, 0, None, None, &utc_now_iso(), "", Some(&err));
        atomic_write_status(args.status.as_deref(), &fields);
        println!("{{\"ok\":false,\"jobId\":\"{}\",\"error\":\"{}\"}}", json_escape(&args.job_id), json_escape(&err));
        return 1;
    }

    let total_sec = probe_duration_seconds(&args.input);
    let initial_eta = if total_sec > 0.0 {
        Some((total_sec / 40.0).max(1.0))
    } else {
        None
    };
    let loading_fields = build_status_fields(&args, None, &started_iso, "loading_model", total_sec, 0.0, 0, initial_eta, None, "", "", None);
    atomic_write_status(args.status.as_deref(), &loading_fields);

    let asr_path = args.models_dir.join(&args.model_file);
    let vad_path = args.models_dir.join("silero_vad.onnx");
    let para_path = args.models_dir.join("tinypar.tpar");

    let mut models = match Models::load_file(&asr_path, &vad_path) {
        Ok(m) => m,
        Err(err) => {
            let msg = format!("Error cargando modelo TinyASR: {err}");
            let fields = build_status_fields(&args, None, &started_iso, "error", total_sec, 0.0, 0, None, None, &utc_now_iso(), "", Some(&msg));
            atomic_write_status(args.status.as_deref(), &fields);
            println!("{{\"ok\":false,\"jobId\":\"{}\",\"error\":\"{}\"}}", json_escape(&args.job_id), json_escape(&msg));
            return 1;
        }
    };
    if para_path.is_file() {
        let _ = models.set_para_file(Some(&para_path));
    }
    models.set_threads(args.threads.max(1));

    let rules = load_rules_from_paths(replacement_paths);
    let ctx_phrases = extract_context_phrases(&rules);
    let ctx_refs: Vec<&str> = ctx_phrases.iter().map(|s| s.as_str()).collect();

    let (ff_child, mut reader) = match spawn_pcm_reader(&args.input) {
        Ok(pair) => pair,
        Err(msg) => {
            let fields = build_status_fields(&args, None, &started_iso, "error", total_sec, 0.0, 0, None, None, &utc_now_iso(), "", Some(&msg));
            atomic_write_status(args.status.as_deref(), &fields);
            println!("{{\"ok\":false,\"jobId\":\"{}\",\"error\":\"{}\"}}", json_escape(&args.job_id), json_escape(&msg));
            return 1;
        }
    };

    // Read an initial chunk (up to ~15s) to support automatic language detection via tinylid
    let chunk_bytes = SAMPLE_RATE as usize * 2 * 5; // 5 seconds per chunk
    let mut head_pcm: Vec<f32> = Vec::new();
    let mut buf = vec![0u8; chunk_bytes];
    let mut eof = false;

    let need_lid = args.language.eq_ignore_ascii_case("auto");
    let head_target_samples = if need_lid { SAMPLE_RATE as usize * 15 } else { 0 };
    while head_pcm.len() < head_target_samples {
        match read_chunk_pcm(&mut *reader, &mut buf) {
            Ok(pcm) if pcm.is_empty() => {
                eof = true;
                break;
            }
            Ok(pcm) => head_pcm.extend_from_slice(&pcm),
            Err(_) => {
                eof = true;
                break;
            }
        }
    }

    let langs = models.langs();
    let resolved_lang = if need_lid {
        detect_language_with_tinylid(&args.models_dir, &vad_path, &langs, &head_pcm, args.threads.max(1))
            .unwrap_or_else(|| if langs.contains(&"es") { "es".into() } else { langs.first().copied().unwrap_or("en").into() })
    } else if langs.iter().any(|l| l.eq_ignore_ascii_case(&args.language)) {
        args.language.to_lowercase()
    } else {
        langs.first().copied().unwrap_or("es").to_string()
    };

    let beam = if args.beam == 0 { DEFAULT_BEAM } else { args.beam };
    let mut tr = match Transcription::new(&models, &resolved_lang, beam) {
        Ok(t) => t,
        Err(err) => {
            if let Some((mut c, h)) = ff_child { let _ = c.kill(); let _ = c.wait(); let _ = h.join(); }
            let fields = build_status_fields(&args, Some(&resolved_lang), &started_iso, "error", total_sec, 0.0, 0, None, None, &utc_now_iso(), "", Some(&err));
            atomic_write_status(args.status.as_deref(), &fields);
            println!("{{\"ok\":false,\"jobId\":\"{}\",\"error\":\"{}\"}}", json_escape(&args.job_id), json_escape(&err));
            return 1;
        }
    };
    if !ctx_refs.is_empty() {
        tr.set_context_phrases(&ctx_refs, DEFAULT_CONTEXT_SCORE);
    }

    let t_start = Instant::now();
    let tr_fields = build_status_fields(&args, Some(&resolved_lang), &started_iso, "transcribing", total_sec, 0.0, 0, initial_eta, None, "", "", None);
    atomic_write_status(args.status.as_deref(), &tr_fields);

    let mut all_words: Vec<Word> = Vec::new();
    let mut total_samples: usize = 0;
    let mut last_emit = Instant::now();
    let mut last_preview = String::new();

    let mut feed_and_drain = |tr: &mut Transcription<'_>, pcm: &[f32]| {
        total_samples += pcm.len();
        tr.push(pcm);
        for piece in tr.by_ref() {
            let chunk_text = format_words_plain(&piece).replace('\n', " ");
            if !chunk_text.trim().is_empty() {
                last_preview = chunk_text.trim().chars().rev().take(120).collect::<String>().chars().rev().collect();
            }
            all_words.extend(piece);
        }
        let now = Instant::now();
        if now.duration_since(last_emit).as_secs_f64() >= 0.35 {
            last_emit = now;
            let processed = (Transcription::position(tr) as f64).max(all_words.last().map(|w| w.end as f64).unwrap_or(0.0));
            let elapsed = now.duration_since(t_start).as_secs_f64().max(0.05);
            let speed = if processed > 0.0 { processed / elapsed } else { 40.0 };
            let eff_total = if total_sec > 0.0 { total_sec } else { total_samples as f64 / SAMPLE_RATE as f64 };
            let rem = (eff_total - processed).max(0.0);
            let eta = if eff_total > 0.0 && speed > 0.05 { Some(rem / speed) } else { None };
            let pct = if eff_total > 0.0 { ((processed / eff_total) * 100.0).round().clamp(0.0, 99.0) as u32 } else { 0 };
            let fields = build_status_fields(&args, Some(&resolved_lang), &started_iso, "transcribing", eff_total, processed, pct, eta, Some(speed), "", &last_preview, None);
            atomic_write_status(args.status.as_deref(), &fields);
        }
    };

    if !head_pcm.is_empty() {
        for sub in head_pcm.chunks(SAMPLE_RATE as usize * 5) {
            feed_and_drain(&mut tr, sub);
        }
    }
    if !eof {
        loop {
            match read_chunk_pcm(&mut *reader, &mut buf) {
                Ok(pcm) if pcm.is_empty() => break,
                Ok(pcm) => feed_and_drain(&mut tr, &pcm),
                Err(_) => break,
            }
        }
    }
    drop(reader);
    if let Some((mut c, err_handle)) = ff_child {
        let ff_status = c.wait();
        let ff_stderr = err_handle.join().unwrap_or_default();
        let failed = match ff_status {
            Ok(st) => !st.success(),
            Err(_) => true,
        };
        if failed {
            let detail = ff_stderr.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("ffmpeg falló al decodificar el archivo multimedia").trim();
            let msg = format!("Error decodificando audio ({}): {detail}", args.input.file_name().and_then(|n| n.to_str()).unwrap_or("media"));
            let fields = build_status_fields(&args, Some(&resolved_lang), &started_iso, "error", total_sec, 0.0, 0, None, None, &utc_now_iso(), "", Some(&msg));
            atomic_write_status(args.status.as_deref(), &fields);
            println!("{{\"ok\":false,\"jobId\":\"{}\",\"error\":\"{}\"}}", json_escape(&args.job_id), json_escape(&msg));
            return 1;
        }
    }
    tr.finish();
    for piece in &mut tr {
        all_words.extend(piece);
    }

    let elapsed_sec = t_start.elapsed().as_secs_f64().max(0.05);
    let final_duration = if total_sec > 0.0 {
        total_sec
    } else {
        (total_samples as f64 / SAMPLE_RATE as f64).max(all_words.last().map(|w| w.end as f64).unwrap_or(0.0))
    };

    let enable_voseo = resolved_lang.starts_with("es");
    let raw_full = format_words_plain(&all_words);
    let full_text = polish(raw_full.trim(), &rules, enable_voseo);
    let segments = words_to_segments(&all_words, &rules, enable_voseo);

    let file_name = args.input.file_name().and_then(|n| n.to_str()).unwrap_or("media");
    let mut md = format!(
        "# Transcripción — {} ({})\n\n- **Archivo:** `{}`\n- **Modelo:** `tinyasr` (`{}`, `cpu`)\n- **Idioma:** `{}`\n- **Duración:** `{}` ({:.1}s)\n- **Tiempo de cómputo:** `{:.1}s`\n\n## Texto completo\n\n{}\n\n## Segmentos con marca de tiempo\n\n",
        args.label,
        file_name,
        args.input.display(),
        args.model_file,
        resolved_lang,
        format_ts(final_duration),
        final_duration,
        elapsed_sec,
        if full_text.is_empty() { "_(Sin voz detectada en el archivo.)_" } else { &full_text }
    );
    if segments.is_empty() {
        md.push_str("- _(Sin segmentos)_\n");
    } else {
        for (st, en, txt) in &segments {
            md.push_str(&format!("- `[{} - {}]` {}\n", format_ts(*st), format_ts(*en), txt));
        }
    }

    if let Some(parent) = args.output.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let out_tmp = args.output.with_file_name(format!(
        "{}.tmp.{}",
        args.output.file_name().and_then(|n| n.to_str()).unwrap_or("out"),
        std::process::id()
    ));
    if let Err(err) = fs::write(&out_tmp, &md).and_then(|_| fs::rename(&out_tmp, &args.output)) {
        let msg = format!("Error escribiendo transcripción: {err}");
        let fields = build_status_fields(&args, Some(&resolved_lang), &started_iso, "error", final_duration, final_duration, 99, None, None, &utc_now_iso(), "", Some(&msg));
        atomic_write_status(args.status.as_deref(), &fields);
        println!("{{\"ok\":false,\"jobId\":\"{}\",\"error\":\"{}\"}}", json_escape(&args.job_id), json_escape(&msg));
        return 1;
    }

    let speed_final = if final_duration > 0.0 { Some(final_duration / elapsed_sec) } else { None };
    let preview_200: String = full_text.chars().take(200).collect();
    let done_fields = build_status_fields(
        &args,
        Some(&resolved_lang),
        &started_iso,
        "done",
        final_duration,
        final_duration,
        100,
        Some(0.0),
        speed_final,
        &utc_now_iso(),
        &preview_200,
        None,
    );
    atomic_write_status(args.status.as_deref(), &done_fields);

    let status_str = args
        .status
        .as_ref()
        .map(|p| format!("\"{}\"", json_escape(&p.display().to_string())))
        .unwrap_or_else(|| "null".into());
    println!(
        "{{\"ok\":true,\"jobId\":\"{}\",\"label\":\"{}\",\"sourcePath\":\"{}\",\"outputPath\":\"{}\",\"statusPath\":{},\"device\":\"cpu\",\"model\":\"tinyasr\",\"language\":\"{}\",\"durationSec\":{:.2},\"elapsedSec\":{:.2},\"segmentCount\":{},\"text\":\"{}\"}}",
        json_escape(&args.job_id),
        json_escape(&args.label),
        json_escape(&args.input.display().to_string()),
        json_escape(&args.output.display().to_string()),
        status_str,
        json_escape(&resolved_lang),
        final_duration,
        elapsed_sec,
        segments.len(),
        json_escape(&full_text)
    );
    let _ = File::open(&args.output);
    0
}

fn read_chunk_pcm(reader: &mut dyn Read, buf: &mut [u8]) -> io::Result<Vec<f32>> {
    let mut filled = 0usize;
    while filled < buf.len() {
        match reader.read(&mut buf[filled..]) {
            Ok(0) => break,
            Ok(n) => filled += n,
            Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
            Err(e) => return Err(e),
        }
    }
    let samples = filled / 2;
    let mut out = Vec::with_capacity(samples);
    for i in 0..samples {
        let s = i16::from_le_bytes([buf[i * 2], buf[i * 2 + 1]]) as f32 / 32768.0;
        out.push(s);
    }
    Ok(out)
}
