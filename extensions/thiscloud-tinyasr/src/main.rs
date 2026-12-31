//! `thiscloud-tinyasr`: native zero-dependency Telegram TinyASR bridge and media transcriber
//! for `Thiscloud Mod Herdr`.
//!
//! Subcommands:
//! - `serve-stdio`: speaks the exact `bridge.py` NDJSON dictation protocol over stdin/stdout.
//! - `transcribe-file`: speaks the exact `herdr-transcribe.py` job/status/markdown contract.

mod polish;
mod protocol;
mod transcribe;

use std::env;
use std::fs;
use std::io::{self, BufRead, Write};
use std::path::PathBuf;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use tinyasr::{Event, Models, Options, Session, Word, DEFAULT_BEAM, DEFAULT_CONTEXT_SCORE, SAMPLE_RATE};

use crate::polish::{extract_context_phrases, load_rules, polish, ReplacementRule};
use crate::protocol::{
    decode_base64, json_escape, parse_flat_json_object, JsonVal, MAX_LINE_BYTES, MAX_PCM_FRAME_BYTES,
    MAX_TAKE_SECONDS,
};
use crate::transcribe::{run_transcribe_file, TranscribeArgs};

const DEFAULT_MODEL_FILE: &str = "en-es-it-pt.tzf";
const DEFAULT_THREADS: usize = 4;

fn format_words(words: &[Word]) -> String {
    let mut out = String::new();
    for w in words {
        if !out.is_empty() && !w.join && !out.ends_with('\n') {
            out.push(' ');
        }
        out.push_str(&w.text);
    }
    out
}

fn resolve_replacement_paths(explicit: Option<&PathBuf>) -> Vec<PathBuf> {
    let mut paths: Vec<PathBuf> = Vec::new();
    let mut push = |p: PathBuf| {
        if !p.as_os_str().is_empty() && !paths.contains(&p) {
            paths.push(p);
        }
    };
    if let Some(p) = explicit {
        push(p.clone());
    }
    for key in ["THISCLOUD_VOICE_REPLACEMENTS", "PI_VOICE_REPLACEMENTS"] {
        if let Ok(val) = env::var(key) {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                push(PathBuf::from(trimmed));
            }
        }
    }
    let home = env::var_os("HOME").or_else(|| env::var_os("USERPROFILE")).map(PathBuf::from);
    if let Ok(herdr_home) = env::var("HERDR_APP_HOME") {
        let trimmed = herdr_home.trim();
        if !trimmed.is_empty() {
            push(PathBuf::from(trimmed).join("data").join("thiscloud-voice-replacements.tsv"));
        }
    } else if let Some(ref h) = home {
        push(h.join(".config").join("herdr-app").join("data").join("thiscloud-voice-replacements.tsv"));
    }
    if let Some(ref h) = home {
        push(h.join(".gentle-shell").join("voice-replacements.tsv"));
    }
    paths
}

struct ReplacementCache {
    paths: Vec<PathBuf>,
    sig: Vec<(PathBuf, Option<(u64, u64)>)>,
    rules: Vec<ReplacementRule>,
    ctx_phrases: Vec<String>,
}

impl ReplacementCache {
    fn new(paths: Vec<PathBuf>) -> Self {
        Self {
            paths,
            sig: Vec::new(),
            rules: Vec::new(),
            ctx_phrases: Vec::new(),
        }
    }

    fn reload_if_changed(&mut self) {
        let mut next_sig = Vec::with_capacity(self.paths.len());
        let mut existing = Vec::new();
        for p in &self.paths {
            match fs::metadata(p) {
                Ok(meta) if meta.is_file() => {
                    let mtime = meta
                        .modified()
                        .ok()
                        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                        .map(|d| d.as_nanos() as u64)
                        .unwrap_or(0);
                    next_sig.push((p.clone(), Some((mtime, meta.len()))));
                    existing.push(p.clone());
                }
                _ => next_sig.push((p.clone(), None)),
            }
        }
        if next_sig == self.sig {
            return;
        }
        let mut chunks = Vec::new();
        for p in &existing {
            if let Ok(content) = fs::read_to_string(p) {
                chunks.push(content);
            }
        }
        self.rules = if chunks.is_empty() {
            Vec::new()
        } else {
            load_rules(&chunks.join("\n"))
        };
        self.ctx_phrases = extract_context_phrases(&self.rules);
        self.sig = next_sig;
    }
}

fn emit_json_line(out: &mut impl Write, line: &str) {
    let _ = writeln!(out, "{line}");
    let _ = out.flush();
}

fn resolve_live_lang(models: &Models, requested: &str) -> String {
    let langs = models.langs();
    let req = requested.trim();
    if !req.is_empty() && !req.eq_ignore_ascii_case("auto") {
        if let Some(found) = langs.iter().find(|l| l.eq_ignore_ascii_case(req)) {
            return (*found).to_string();
        }
    }
    if langs.iter().any(|l| l.eq_ignore_ascii_case("es")) {
        "es".into()
    } else {
        langs.first().copied().unwrap_or("en").to_string()
    }
}

fn run_serve_stdio(
    models_dir: PathBuf,
    model_file: String,
    default_lang: String,
    threads: usize,
    beam: usize,
    explicit_repl: Option<PathBuf>,
) -> i32 {
    let mut stdout = io::stdout().lock();
    let asr_path = models_dir.join(&model_file);
    let vad_path = models_dir.join("silero_vad.onnx");
    let para_path = models_dir.join("tinypar.tpar");

    let mut models = match Models::load_file(&asr_path, &vad_path) {
        Ok(m) => m,
        Err(_) => {
            emit_json_line(&mut stdout, r#"{"kind":"error"}"#);
            return 1;
        }
    };
    if para_path.is_file() {
        let _ = models.set_para_file(Some(&para_path));
    }
    models.set_threads(threads.max(1));

    let mut repl_cache = ReplacementCache::new(resolve_replacement_paths(explicit_repl.as_ref()));
    repl_cache.reload_if_changed();

    emit_json_line(&mut stdout, r#"{"kind":"ready"}"#);

    let stdin = io::stdin().lock();
    let mut active_id: Option<String> = None;
    let mut active_session: Option<Session<'_>> = None;
    let mut active_lang = resolve_live_lang(&models, &default_lang);
    let mut active_samples: usize = 0;
    let mut next_line_id: usize = 0;
    let mut committed_lines: Vec<(usize, String)> = Vec::new();
    let mut last_partial_text = String::new();

    for line_res in stdin.lines() {
        let line = match line_res {
            Ok(l) => l,
            Err(_) => break,
        };
        if line.len() > MAX_LINE_BYTES {
            let id_field = active_id
                .as_ref()
                .map(|id| format!("\"{}\"", json_escape(id)))
                .unwrap_or_else(|| "null".into());
            emit_json_line(&mut stdout, &format!("{{\"id\":{id_field},\"kind\":\"error\"}}"));
            break;
        }
        let msg = match parse_flat_json_object(line.trim()) {
            Ok(m) => m,
            Err(_) => {
                let id_field = active_id
                    .as_ref()
                    .map(|id| format!("\"{}\"", json_escape(id)))
                    .unwrap_or_else(|| "null".into());
                emit_json_line(&mut stdout, &format!("{{\"id\":{id_field},\"kind\":\"error\"}}"));
                break;
            }
        };
        let op = msg.get("op").and_then(JsonVal::as_str).unwrap_or("");
        if op == "SHUTDOWN" {
            break;
        }
        let take = match msg.get("id").and_then(JsonVal::as_str) {
            Some(s) if !s.is_empty() && s.len() <= 64 => s.to_string(),
            _ => {
                emit_json_line(&mut stdout, r#"{"id":null,"kind":"error"}"#);
                break;
            }
        };

        match op {
            "START" => {
                drop(active_session.take());
                repl_cache.reload_if_changed();
                let req_lang = msg
                    .get("lang")
                    .and_then(JsonVal::as_str)
                    .map(|s| s.to_string())
                    .or_else(|| env::var("PI_VOICE_LANGUAGE").ok())
                    .unwrap_or_else(|| default_lang.clone());
                active_lang = resolve_live_lang(&models, &req_lang);
                let mut opt = Options::default();
                opt.beam = if beam == 0 { DEFAULT_BEAM } else { beam };
                let started = Instant::now();
                opt.clock = Some(Box::new(move || started.elapsed().as_secs_f64()));
                match Session::new(&models, &active_lang, opt) {
                    Ok(mut sess) => {
                        if !repl_cache.ctx_phrases.is_empty() {
                            let refs: Vec<&str> = repl_cache.ctx_phrases.iter().map(|s| s.as_str()).collect();
                            sess.set_context_phrases(&refs, DEFAULT_CONTEXT_SCORE);
                        }
                        active_id = Some(take.clone());
                        active_session = Some(sess);
                        active_samples = 0;
                        next_line_id = 0;
                        committed_lines.clear();
                        last_partial_text.clear();
                        emit_json_line(
                            &mut stdout,
                            &format!("{{\"id\":\"{}\",\"kind\":\"started\"}}", json_escape(&take)),
                        );
                    }
                    Err(_) => {
                        emit_json_line(
                            &mut stdout,
                            &format!("{{\"id\":\"{}\",\"kind\":\"error\"}}", json_escape(&take)),
                        );
                        break;
                    }
                }
            }
            "AUDIO" => {
                if active_id.as_deref() != Some(take.as_str()) {
                    continue;
                }
                let Some(b64) = msg.get("pcm").and_then(JsonVal::as_str) else {
                    emit_json_line(&mut stdout, &format!("{{\"id\":\"{}\",\"kind\":\"error\"}}", json_escape(&take)));
                    break;
                };
                let raw = match decode_base64(b64) {
                    Ok(r) if !r.is_empty() && r.len() <= MAX_PCM_FRAME_BYTES && r.len() % 2 == 0 => r,
                    _ => {
                        emit_json_line(&mut stdout, &format!("{{\"id\":\"{}\",\"kind\":\"error\"}}", json_escape(&take)));
                        break;
                    }
                };
                let count = raw.len() / 2;
                active_samples += count;
                if active_samples > (SAMPLE_RATE as usize) * MAX_TAKE_SECONDS {
                    emit_json_line(&mut stdout, &format!("{{\"id\":\"{}\",\"kind\":\"error\"}}", json_escape(&take)));
                    break;
                }
                let mut pcm = Vec::with_capacity(count);
                for i in 0..count {
                    pcm.push(i16::from_le_bytes([raw[i * 2], raw[i * 2 + 1]]) as f32 / 32768.0);
                }
                let enable_voseo = active_lang.starts_with("es");
                if let Some(sess) = active_session.as_mut() {
                    for ev in sess.push(&pcm) {
                        match ev {
                            Event::Commit(ws) => {
                                let raw_text = format_words(&ws).replace('\n', " ");
                                let text = polish(raw_text.trim(), &repl_cache.rules, enable_voseo);
                                if !text.is_empty() {
                                    let lid = next_line_id;
                                    next_line_id += 1;
                                    committed_lines.push((lid, text.clone()));
                                    last_partial_text.clear();
                                    emit_json_line(
                                        &mut stdout,
                                        &format!(
                                            "{{\"id\":\"{}\",\"kind\":\"final\",\"line\":\"{}\",\"text\":\"{}\"}}",
                                            json_escape(&take),
                                            lid,
                                            json_escape(&text)
                                        ),
                                    );
                                }
                            }
                            Event::Partial { open, tail } => {
                                let mut live = open;
                                live.extend(tail);
                                let raw_text = format_words(&live).replace('\n', " ");
                                let text = polish(raw_text.trim(), &repl_cache.rules, enable_voseo);
                                if !text.is_empty() && text != last_partial_text {
                                    last_partial_text = text.clone();
                                    emit_json_line(
                                        &mut stdout,
                                        &format!(
                                            "{{\"id\":\"{}\",\"kind\":\"partial\",\"line\":\"{}\",\"text\":\"{}\"}}",
                                            json_escape(&take),
                                            next_line_id,
                                            json_escape(&text)
                                        ),
                                    );
                                }
                            }
                            Event::Replace(_) | Event::Eou { .. } => {}
                        }
                    }
                }
            }
            "STOP" => {
                if active_id.as_deref() != Some(take.as_str()) {
                    continue;
                }
                let enable_voseo = active_lang.starts_with("es");
                if let Some(mut sess) = active_session.take() {
                    for ev in sess.finish() {
                        match ev {
                            Event::Commit(ws) => {
                                let raw_text = format_words(&ws).replace('\n', " ");
                                let text = polish(raw_text.trim(), &repl_cache.rules, enable_voseo);
                                if !text.is_empty() {
                                    let lid = next_line_id;
                                    next_line_id += 1;
                                    committed_lines.push((lid, text));
                                }
                            }
                            Event::Replace(ws) => {
                                let raw_text = format_words(&ws).replace('\n', " ");
                                let text = polish(raw_text.trim(), &repl_cache.rules, enable_voseo);
                                if !text.is_empty() {
                                    // Reconcile into line 0 and clear subsequent lines cleanly
                                    let prev_count = committed_lines.len();
                                    committed_lines.clear();
                                    committed_lines.push((0, text));
                                    for extra in 1..prev_count {
                                        committed_lines.push((extra, String::new()));
                                    }
                                }
                            }
                            Event::Partial { .. } | Event::Eou { .. } => {}
                        }
                    }
                }
                for (lid, text) in &committed_lines {
                    emit_json_line(
                        &mut stdout,
                        &format!(
                            "{{\"id\":\"{}\",\"kind\":\"final\",\"line\":\"{}\",\"text\":\"{}\"}}",
                            json_escape(&take),
                            lid,
                            json_escape(text)
                        ),
                    );
                }
                active_id = None;
                committed_lines.clear();
                last_partial_text.clear();
                emit_json_line(
                    &mut stdout,
                    &format!("{{\"id\":\"{}\",\"kind\":\"stopped\"}}", json_escape(&take)),
                );
            }
            "CANCEL" => {
                if active_id.as_deref() == Some(take.as_str()) {
                    active_session = None;
                    active_id = None;
                    committed_lines.clear();
                    last_partial_text.clear();
                }
                emit_json_line(
                    &mut stdout,
                    &format!("{{\"id\":\"{}\",\"kind\":\"cancelled\"}}", json_escape(&take)),
                );
            }
            _ => {
                emit_json_line(&mut stdout, &format!("{{\"id\":\"{}\",\"kind\":\"error\"}}", json_escape(&take)));
                break;
            }
        }
    }
    0
}

fn parse_env_threads() -> usize {
    env::var("PI_VOICE_TINYASR_THREADS")
        .ok()
        .and_then(|s| s.trim().parse::<usize>().ok())
        .filter(|&n| n > 0)
        .unwrap_or(DEFAULT_THREADS)
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.is_empty() || args[0] == "-h" || args[0] == "--help" {
        eprintln!(
            "Usage:\n  thiscloud-tinyasr --version\n  thiscloud-tinyasr serve-stdio --models-dir <dir> [--model en-es-it-pt.tzf] [--lang es] [--threads 4] [--beam 4] [--replacements <tsv>]\n  thiscloud-tinyasr transcribe-file --models-dir <dir> --input <media> --output <md> [--status <json>] [--job-id <id>] [--session-id <id>] [--label <lbl>] [--media-kind audio|video] [--language es|en|pt|it|auto] [--threads 4] [--beam 4] [--replacements <tsv>]"
        );
        std::process::exit(if args.is_empty() { 2 } else { 0 });
    }
    if args[0] == "--version" || args[0] == "-V" {
        println!("thiscloud-tinyasr {} (tinyasr-api v{})", env!("CARGO_PKG_VERSION"), tinyasr::version());
        return;
    }

    let sub = args[0].as_str();
    let mut models_dir: Option<PathBuf> = None;
    let mut model_file = DEFAULT_MODEL_FILE.to_string();
    let mut lang = env::var("PI_VOICE_LANGUAGE").unwrap_or_else(|_| "es".into());
    let mut threads = parse_env_threads();
    let mut beam = DEFAULT_BEAM;
    let mut replacements: Option<PathBuf> = None;
    let mut input: Option<PathBuf> = None;
    let mut output: Option<PathBuf> = None;
    let mut status: Option<PathBuf> = None;
    let mut job_id = String::new();
    let mut session_id = String::new();
    let mut label = "Media".to_string();
    let mut media_kind = "audio".to_string();

    let mut i = 1usize;
    while i < args.len() {
        let next = |idx: &mut usize, flag: &str| -> String {
            *idx += 1;
            args.get(*idx).cloned().unwrap_or_else(|| {
                eprintln!("missing value for {flag}");
                std::process::exit(2);
            })
        };
        match args[i].as_str() {
            "--models-dir" => models_dir = Some(PathBuf::from(next(&mut i, "--models-dir"))),
            "--model" => model_file = next(&mut i, "--model"),
            "--lang" | "--language" => lang = next(&mut i, "--language"),
            "--threads" => threads = next(&mut i, "--threads").parse().unwrap_or(DEFAULT_THREADS),
            "--beam" => beam = next(&mut i, "--beam").parse().unwrap_or(DEFAULT_BEAM),
            "--replacements" => replacements = Some(PathBuf::from(next(&mut i, "--replacements"))),
            "--input" => input = Some(PathBuf::from(next(&mut i, "--input"))),
            "--output" => output = Some(PathBuf::from(next(&mut i, "--output"))),
            "--status" => status = Some(PathBuf::from(next(&mut i, "--status"))),
            "--job-id" => job_id = next(&mut i, "--job-id"),
            "--session-id" => session_id = next(&mut i, "--session-id"),
            "--label" => label = next(&mut i, "--label"),
            "--media-kind" => media_kind = next(&mut i, "--media-kind"),
            other => {
                eprintln!("unknown argument: {other}");
                std::process::exit(2);
            }
        }
        i += 1;
    }

    let models_dir = models_dir.unwrap_or_else(|| {
        eprintln!("--models-dir is required");
        std::process::exit(2);
    });

    let code = match sub {
        "serve-stdio" => run_serve_stdio(models_dir, model_file, lang, threads, beam, replacements),
        "transcribe-file" => {
            let input = input.unwrap_or_else(|| {
                eprintln!("--input is required");
                std::process::exit(2);
            });
            let output = output.unwrap_or_else(|| {
                eprintln!("--output is required");
                std::process::exit(2);
            });
            let eff_job_id = if job_id.is_empty() {
                let ms = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis();
                format!("tr_{ms}")
            } else {
                job_id
            };
            let repl_paths = resolve_replacement_paths(replacements.as_ref());
            run_transcribe_file(
                TranscribeArgs {
                    models_dir,
                    model_file,
                    input,
                    output,
                    status,
                    job_id: eff_job_id,
                    session_id,
                    label,
                    media_kind,
                    language: lang,
                    threads,
                    beam,
                },
                &repl_paths,
            )
        }
        other => {
            eprintln!("unknown subcommand: {other}");
            2
        }
    };
    std::process::exit(code);
}
