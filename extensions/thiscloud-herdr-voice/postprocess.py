"""Deterministic text polish applied to every recognized line: voseo accents and user replacements.

Only voseo forms whose unaccented spelling is not a Spanish word are restored (tenes -> tenés), so
ambiguous forms such as ejecuta/ejecutá are never touched. User rules come from a UTF-8 TSV file:
one ``from<TAB>to`` pair per line, blank lines and lines starting with ``#`` ignored.
"""
import re

VOSEO = {
    # Present indicative (voseo) of stem-changing verbs: the tuteo form differs, so no clash.
    'tenes': 'tenés', 'queres': 'querés', 'podes': 'podés', 'venis': 'venís', 'decis': 'decís',
    'sentis': 'sentís', 'pedis': 'pedís', 'seguis': 'seguís', 'preferis': 'preferís', 'dormis': 'dormís',
    'volves': 'volvés', 'entendes': 'entendés', 'pensas': 'pensás', 'empezas': 'empezás',
    'encontras': 'encontrás', 'contas': 'contás', 'mostras': 'mostrás', 'recordas': 'recordás',
    'jugas': 'jugás', 'probas': 'probás', 'perdes': 'perdés', 'cerras': 'cerrás', 'moves': 'movés',
    # Imperatives (voseo) whose unaccented spelling is not a word.
    'proba': 'probá', 'deci': 'decí', 'veni': 'vení',
}
_VOSEO = re.compile(r'\b(' + '|'.join(VOSEO) + r')\b', re.I)


def _keep_case(original, replacement):
    if original.isupper():
        return replacement.upper()
    if original[0].isupper():
        return replacement[0].upper() + replacement[1:]
    return replacement


def restore_voseo(text):
    return _VOSEO.sub(lambda m: _keep_case(m.group(0), VOSEO[m.group(0).lower()]), text)


def load_rules(content):
    """Parse TSV replacement rules sorted longest-phrase-first; malformed lines are skipped, never fatal."""
    raw_entries = []
    seen = set()
    for idx, line in enumerate(content.splitlines()):
        if not line.strip() or line.lstrip().startswith('#') or '\t' not in line:
            continue
        source, target = (part.strip() for part in line.split('\t', 1))
        if not source or not target:
            continue
        norm_key = ' '.join(source.split()).lower()
        if norm_key in seen:
            continue
        seen.add(norm_key)
        words = source.split()
        raw_entries.append((len(words), len(source), idx, words, target))
    raw_entries.sort(key=lambda item: (-item[0], -item[1], item[2]))
    rules = []
    for _wc, _clen, _idx, words, target in raw_entries:
        pattern = r'\s+'.join(re.escape(word) for word in words)
        rules.append((re.compile(r'(?<!\w)' + pattern + r'(?!\w)', re.I), target))
    return tuple(rules)


def polish(text, rules):
    if not text:
        return text
    text = restore_voseo(text)
    for pattern, target in rules:
        text = pattern.sub(lambda _: target, text)
    return text
