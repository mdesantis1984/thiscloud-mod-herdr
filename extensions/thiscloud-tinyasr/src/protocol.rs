//! Zero-dependency JSON helpers and Base64 decoder for the `bridge.py` NDJSON wire contract.

use std::collections::HashMap;

pub const MAX_LINE_BYTES: usize = 65_536;
pub const MAX_PCM_FRAME_BYTES: usize = 1024;
pub const MAX_TAKE_SECONDS: usize = 900; // 15 minutes

pub fn json_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 8);
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                out.push_str(&format!("\\u{:04x}", c as u32));
            }
            c => out.push(c),
        }
    }
    out
}

/// Minimal flat JSON object parser supporting string, number, bool, and null top-level fields.
/// Sufficient for `bridge.py` commands (`op`, `id`, `pcm`, `lang`) and preserving control fields.
pub fn parse_flat_json_object(input: &str) -> Result<HashMap<String, JsonVal>, String> {
    let bytes = input.as_bytes();
    let mut i = skip_ws(bytes, 0);
    if bytes.get(i) != Some(&b'{') {
        return Err("Expected JSON object".into());
    }
    i += 1;
    let mut map = HashMap::new();
    loop {
        i = skip_ws(bytes, i);
        if bytes.get(i) == Some(&b'}') {
            i = skip_ws(bytes, i + 1);
            if i != bytes.len() {
                return Err("Trailing characters after JSON object".into());
            }
            return Ok(map);
        }
        let (key, next_i) = parse_json_string(input, i)?;
        i = skip_ws(bytes, next_i);
        if bytes.get(i) != Some(&b':') {
            return Err("Expected ':' in JSON object".into());
        }
        i = skip_ws(bytes, i + 1);
        let (val, next_i) = parse_json_value(input, i)?;
        map.insert(key, val);
        i = skip_ws(bytes, next_i);
        match bytes.get(i) {
            Some(&b',') => i += 1,
            Some(&b'}') => {}
            _ => return Err("Expected ',' or '}' in JSON object".into()),
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum JsonVal {
    Str(String),
    Num(String),
    Bool(bool),
    Null,
    Raw(String),
}

impl JsonVal {
    pub fn as_str(&self) -> Option<&str> {
        match self {
            JsonVal::Str(s) => Some(s.as_str()),
            _ => None,
        }
    }
}

fn skip_ws(b: &[u8], mut i: usize) -> usize {
    while i < b.len() && matches!(b[i], b' ' | b'\t' | b'\r' | b'\n') {
        i += 1;
    }
    i
}

fn parse_json_string(s: &str, start: usize) -> Result<(String, usize), String> {
    let bytes = s.as_bytes();
    if bytes.get(start) != Some(&b'"') {
        return Err("Expected string".into());
    }
    let mut out = String::new();
    let mut i = start + 1;
    while i < bytes.len() {
        let b = bytes[i];
        if b == b'"' {
            return Ok((out, i + 1));
        }
        if b == b'\\' {
            i += 1;
            let esc = *bytes.get(i).ok_or("Unterminated escape")?;
            match esc {
                b'"' => { out.push('"'); i += 1; }
                b'\\' => { out.push('\\'); i += 1; }
                b'/' => { out.push('/'); i += 1; }
                b'b' => { out.push('\u{0008}'); i += 1; }
                b'f' => { out.push('\u{000C}'); i += 1; }
                b'n' => { out.push('\n'); i += 1; }
                b'r' => { out.push('\r'); i += 1; }
                b't' => { out.push('\t'); i += 1; }
                b'u' => {
                    let hex = s.get(i + 1..i + 5).ok_or("Short \\u escape")?;
                    let code = u32::from_str_radix(hex, 16).map_err(|_| "Bad \\u escape")?;
                    let ch = char::from_u32(code).ok_or("Invalid unicode scalar")?;
                    out.push(ch);
                    i += 5;
                }
                _ => return Err("Invalid escape".into()),
            }
        } else {
            let ch = s[i..].chars().next().ok_or("Invalid UTF-8")?;
            out.push(ch);
            i += ch.len_utf8();
        }
    }
    Err("Unterminated JSON string".into())
}

fn parse_json_value(s: &str, start: usize) -> Result<(JsonVal, usize), String> {
    let bytes = s.as_bytes();
    let first = *bytes.get(start).ok_or("Unexpected EOF")?;
    if first == b'"' {
        let (st, next) = parse_json_string(s, start)?;
        return Ok((JsonVal::Str(st), next));
    }
    if s[start..].starts_with("true") {
        return Ok((JsonVal::Bool(true), start + 4));
    }
    if s[start..].starts_with("false") {
        return Ok((JsonVal::Bool(false), start + 5));
    }
    if s[start..].starts_with("null") {
        return Ok((JsonVal::Null, start + 4));
    }
    if first == b'{' || first == b'[' {
        let close = if first == b'{' { b'}' } else { b']' };
        let mut depth = 0usize;
        let mut i = start;
        let mut in_str = false;
        while i < bytes.len() {
            let b = bytes[i];
            if in_str {
                if b == b'\\' {
                    i += 2;
                    continue;
                }
                if b == b'"' {
                    in_str = false;
                }
            } else if b == b'"' {
                in_str = true;
            } else if b == first {
                depth += 1;
            } else if b == close {
                depth -= 1;
                if depth == 0 {
                    return Ok((JsonVal::Raw(s[start..=i].to_string()), i + 1));
                }
            }
            i += 1;
        }
        return Err("Unterminated nested container".into());
    }
    let mut i = start;
    while i < bytes.len() && !matches!(bytes[i], b',' | b'}' | b']' | b' ' | b'\t' | b'\r' | b'\n') {
        i += 1;
    }
    if i == start {
        return Err("Empty JSON value".into());
    }
    Ok((JsonVal::Num(s[start..i].to_string()), i))
}

pub fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let bytes = input.as_bytes();
    if bytes.len() % 4 != 0 {
        return Err("Invalid base64 length".into());
    }
    let mut out = Vec::with_capacity((bytes.len() / 4) * 3);
    for chunk in bytes.chunks_exact(4) {
        let mut vals = [0u8; 4];
        let mut pad = 0usize;
        for (idx, &b) in chunk.iter().enumerate() {
            vals[idx] = match b {
                b'A'..=b'Z' => b - b'A',
                b'a'..=b'z' => b - b'a' + 26,
                b'0'..=b'9' => b - b'0' + 52,
                b'+' => 62,
                b'/' => 63,
                b'=' if idx >= 2 => {
                    pad += 1;
                    0
                }
                _ => return Err("Invalid base64 char".into()),
            };
        }
        if pad == 2 && chunk[2] != b'=' {
            return Err("Malformed base64 padding".into());
        }
        out.push((vals[0] << 2) | (vals[1] >> 4));
        if pad < 2 {
            out.push((vals[1] << 4) | (vals[2] >> 2));
        }
        if pad == 0 {
            out.push((vals[2] << 6) | vals[3]);
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_bridge_commands_and_base64() {
        let obj = parse_flat_json_object(r#"{"op":"AUDIO","id":"take_1","pcm":"AAD//w=="}"#).unwrap();
        assert_eq!(obj.get("op").and_then(JsonVal::as_str), Some("AUDIO"));
        assert_eq!(obj.get("id").and_then(JsonVal::as_str), Some("take_1"));
        let pcm = decode_base64(obj.get("pcm").and_then(JsonVal::as_str).unwrap()).unwrap();
        assert_eq!(pcm, vec![0, 0, 255, 255]);
    }

    #[test]
    fn rejects_non_object_or_bad_base64() {
        assert!(parse_flat_json_object("[1,2,3]").is_err());
        assert!(decode_base64("not_base64!").is_err());
    }
}
