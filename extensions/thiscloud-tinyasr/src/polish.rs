//! Deterministic Rioplatense voseo polish and user TSV replacement rules.
//! Mirrors `extensions/thiscloud-herdr-voice/postprocess.py` plus BPE context-biasing extraction.

use std::collections::HashSet;

const VOSEO_PAIRS: &[(&str, &str)] = &[
    ("tenes", "tenés"),
    ("queres", "querés"),
    ("podes", "podés"),
    ("venis", "venís"),
    ("decis", "decís"),
    ("sentis", "sentís"),
    ("pedis", "pedís"),
    ("seguis", "seguís"),
    ("preferis", "preferís"),
    ("dormis", "dormís"),
    ("volves", "volvés"),
    ("entendes", "entendés"),
    ("pensas", "pensás"),
    ("empezas", "empezás"),
    ("encontras", "encontrás"),
    ("contas", "contás"),
    ("mostras", "mostrás"),
    ("recordas", "recordás"),
    ("jugas", "jugás"),
    ("probas", "probás"),
    ("perdes", "perdés"),
    ("cerras", "cerrás"),
    ("moves", "movés"),
    ("proba", "probá"),
    ("deci", "decí"),
    ("veni", "vení"),
];

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ReplacementRule {
    pub source_words: Vec<String>,
    pub target: String,
}

fn is_word_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

fn keep_case(original: &str, replacement: &str) -> String {
    let mut orig_chars = original.chars();
    let Some(first) = orig_chars.next() else {
        return replacement.to_string();
    };
    if original.chars().all(|c| !c.is_alphabetic() || c.is_uppercase())
        && original.chars().any(|c| c.is_alphabetic())
    {
        return replacement.to_uppercase();
    }
    if first.is_uppercase() {
        let mut repl_chars = replacement.chars();
        if let Some(rf) = repl_chars.next() {
            let mut out: String = rf.to_uppercase().collect();
            out.push_str(repl_chars.as_str());
            return out;
        }
    }
    replacement.to_string()
}

pub fn restore_voseo(text: &str) -> String {
    if text.is_empty() {
        return String::new();
    }
    let mut out = String::with_capacity(text.len() + 8);
    let mut iter = text.char_indices().peekable();
    while let Some((start, ch)) = iter.next() {
        if !is_word_char(ch) {
            out.push(ch);
            continue;
        }
        let mut end = start + ch.len_utf8();
        while let Some(&(idx, next_ch)) = iter.peek() {
            if is_word_char(next_ch) {
                end = idx + next_ch.len_utf8();
                iter.next();
            } else {
                break;
            }
        }
        let word = &text[start..end];
        let lower = word.to_lowercase();
        if let Some((_, repl)) = VOSEO_PAIRS.iter().find(|&&(k, _)| k == lower) {
            out.push_str(&keep_case(word, repl));
        } else {
            out.push_str(word);
        }
    }
    out
}

pub fn load_rules(content: &str) -> Vec<ReplacementRule> {
    let mut entries: Vec<(usize, usize, usize, Vec<String>, String)> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    for (idx, line) in content.lines().enumerate() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let Some((src_raw, tgt_raw)) = line.split_once('\t') else {
            continue;
        };
        let source = src_raw.trim();
        let target = tgt_raw.trim();
        if source.is_empty() || target.is_empty() {
            continue;
        }
        let words: Vec<String> = source.split_whitespace().map(|w| w.to_lowercase()).collect();
        if words.is_empty() {
            continue;
        }
        let norm_key = words.join(" ");
        if !seen.insert(norm_key) {
            continue;
        }
        entries.push((words.len(), source.chars().count(), idx, words, target.to_string()));
    }
    entries.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)).then_with(|| a.2.cmp(&b.2)));
    entries
        .into_iter()
        .map(|(_, _, _, source_words, target)| ReplacementRule { source_words, target })
        .collect()
}

pub fn extract_context_phrases(rules: &[ReplacementRule]) -> Vec<String> {
    let mut seen: HashSet<String> = HashSet::new();
    let mut phrases = Vec::new();
    for r in rules {
        let key = r.target.to_lowercase();
        if seen.insert(key) {
            phrases.push(r.target.clone());
        }
    }
    phrases
}

fn match_phrase_at(text: &str, start_byte: usize, words: &[String]) -> Option<usize> {
    if words.is_empty() {
        return None;
    }
    if start_byte > 0 {
        if let Some(prev) = text[..start_byte].chars().next_back() {
            if is_word_char(prev) {
                return None;
            }
        }
    }
    let mut pos = start_byte;
    for (wi, want) in words.iter().enumerate() {
        if wi > 0 {
            let mut ws_len = 0usize;
            for ch in text[pos..].chars() {
                if ch.is_whitespace() {
                    ws_len += ch.len_utf8();
                } else {
                    break;
                }
            }
            if ws_len == 0 {
                return None;
            }
            pos += ws_len;
        }
        // Match `want` case-insensitively char by char
        let mut matched_bytes = 0usize;
        let mut src_iter = text[pos..].chars();
        for want_ch in want.chars() {
            let Some(actual_ch) = src_iter.next() else {
                return None;
            };
            if actual_ch.to_lowercase().to_string() != want_ch.to_string() {
                return None;
            }
            matched_bytes += actual_ch.len_utf8();
        }
        pos += matched_bytes;
    }
    if let Some(next) = text[pos..].chars().next() {
        if is_word_char(next) {
            return None;
        }
    }
    Some(pos)
}

pub fn apply_rules(text: &str, rules: &[ReplacementRule]) -> String {
    let mut current = text.to_string();
    for rule in rules {
        let mut out = String::with_capacity(current.len());
        let mut idx = 0usize;
        while idx < current.len() {
            if let Some(end) = match_phrase_at(&current, idx, &rule.source_words) {
                out.push_str(&rule.target);
                idx = end;
            } else {
                let ch = current[idx..].chars().next().unwrap();
                out.push(ch);
                idx += ch.len_utf8();
            }
        }
        current = out;
    }
    current
}

pub fn polish(text: &str, rules: &[ReplacementRule], enable_voseo: bool) -> String {
    if text.is_empty() {
        return String::new();
    }
    let base = if enable_voseo {
        restore_voseo(text)
    } else {
        text.to_string()
    };
    if rules.is_empty() {
        return base;
    }
    apply_rules(&base, rules)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restores_rioplatense_voseo_preserving_case() {
        assert_eq!(
            restore_voseo("tenes que ver si PODES y Proba esto"),
            "tenés que ver si PODÉS y Probá esto"
        );
        // Does not touch words where stem is part of a longer word
        assert_eq!(restore_voseo("probable decidir"), "probable decidir");
    }

    #[test]
    fn applies_longest_phrase_first_and_extracts_context() {
        let rules = load_rules("# comment\n\nDisclose\tThiscloud\nDisclose Center\tThiscloud Center\nGeminai\tGemini\nmalformed\n");
        let out = polish("tenes que armar Disclose Center con Disclose y Geminai", &rules, true);
        assert_eq!(out, "tenés que armar Thiscloud Center con Thiscloud y Gemini");
        let ctx = extract_context_phrases(&rules);
        assert_eq!(ctx, vec!["Thiscloud Center", "Thiscloud", "Gemini"]);
    }
}
