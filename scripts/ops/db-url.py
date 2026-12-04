#!/usr/bin/env python3
"""Helpers for SUPABASE_DB_URL that never print the secret.

Reads the URL from the SUPABASE_DB_URL environment variable (never argv).
  normalize  print the URL with user and password percent-encoded (once).
  secrets    print the raw and the encoded password, one per line (for masking).
  redact     read text on stdin, print it with secrets and anything@host removed.
  diagnose   read psql stderr on stdin; print ONLY fixed words: the error
             category and the string's shape (host kind, port, user form,
             placeholder). Never any text from the URL or from stdin.
On a parse failure it prints only a fixed message and exits 1; on the
untouched [YOUR-PASSWORD] template placeholder it prints a fixed message and
exits 3.
"""
import os
import re
import sys
from urllib.parse import quote, unquote

FAIL = "SUPABASE_DB_URL could not be parsed (value not shown)"
PLACEHOLDER = ("SUPABASE_DB_URL still holds the [YOUR-PASSWORD] placeholder"
               " from the Supabase template (value not shown)")


class Placeholder(ValueError):
    pass


def is_placeholder(raw):
    return "YOUR-PASSWORD" in raw.upper()


def is_wrapped(raw):
    return len(raw) >= 2 and raw.startswith("[") and raw.endswith("]")


def password_of(pw):
    """The real password: percent-decoded once, then one enclosing [ ] pair
    removed. Supabase's dashboard string is ":[YOUR-PASSWORD]@"; pasting the
    password inside the brackets leaves them in the secret and Postgres
    rejects "[pw]" (incident #386). The pair is the template's, never part of
    a Supabase password."""
    raw = unquote(pw)
    if is_placeholder(raw):
        raise Placeholder
    return raw[1:-1] if is_wrapped(raw) else raw


def parse(url):
    m = re.match(r"^(postgres(?:ql)?)://(.*)$", url or "", re.S)
    if not m:
        raise ValueError
    scheme, rest = m.group(1), m.group(2)
    # authority ends at the first / ? or # AFTER the last @ of the userinfo.
    at = rest.rfind("@")
    if at < 0:
        raise ValueError
    userinfo, tail = rest[:at], rest[at + 1:]
    if not userinfo or not tail:
        raise ValueError
    user, sep, pw = userinfo.partition(":")
    if not sep:
        raise ValueError
    return scheme, user, pw, tail


def encode(url):
    scheme, user, pw, tail = parse(url)
    u = quote(unquote(user), safe="")
    real = password_of(pw)
    p = quote(real, safe="")
    return f"{scheme}://{u}:{p}@{tail}", pw, p, real


CATEGORIES = [
    ("password_rejected", r"password authentication failed"),
    ("pooler_user_not_found", r"tenant or user not found"),
    ("host_not_found", r"could not translate host name|name or service not known"),
    ("network_unreachable", r"network is unreachable|cannot assign requested address"),
    ("timed_out", r"timeout expired|timed out"),
    ("connection_refused", r"connection refused"),
    ("ssl_required", r"ssl|sslmode"),
    ("too_many_connections", r"too many connections|max client"),
]


def diagnose(url, err):
    lines = []
    low = (err or "").lower()
    cat = next((name for name, pat in CATEGORIES if re.search(pat, low)), "other")
    lines.append(f"error category: {cat}")
    try:
        _, user, pw, tail = parse(url)
    except Exception:
        lines.append("string shape: unparseable")
        return lines
    host = re.split(r"[:/?]", tail, maxsplit=1)[0].lower()
    port_m = re.match(r"^[^:/?]*:(\d+)", tail)
    port = port_m.group(1) if port_m else "default"
    if host.endswith(".pooler.supabase.com"):
        kind = "session/transaction pooler"
    elif host.startswith("db.") and host.endswith(".supabase.co"):
        kind = "direct (IPv6 only, unreachable from GitHub)"
    else:
        kind = "not a supabase host"
    lines.append(f"host kind: {kind}")
    lines.append(f"port: {port if port in ('5432', '6543', 'default') else 'unusual'}")
    lines.append("user form: " + ("postgres.<project-ref>" if re.match(r"^postgres\.[a-z0-9]+$", unquote(user)) else ("postgres" if unquote(user) == "postgres" else "other")))
    raw = unquote(pw)
    lines.append("password placeholder text left in: " + ("yes" if is_placeholder(raw) else "no"))
    lines.append("password wrapped in template brackets: " + ("yes (removed before connecting)" if is_wrapped(raw) else "no"))
    lines.append("password empty: " + ("yes" if not raw else "no"))
    # normalize() percent-decodes once; a literal % followed by two hex
    # digits in a raw password would be mangled by that step.
    lines.append("password has a %xx sequence: " + ("yes" if re.search(r"%[0-9a-fA-F]{2}", pw) else "no"))
    return lines


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    url = os.environ.get("SUPABASE_DB_URL", "")
    if mode == "diagnose":
        for line in diagnose(url, sys.stdin.read()):
            print(line)
        return 0
    try:
        norm, raw, enc, real = encode(url)
    except Placeholder:
        if mode != "redact":
            print(PLACEHOLDER)
            return 3
        print(sys.stdin.read(), end="")
        return 0
    except Exception:
        if mode == "redact":
            text = sys.stdin.read()
            print(re.sub(r'[^ "]*@[^ "]*', "<redacted>", text), end="")
            return 0
        print(FAIL)
        return 1
    if mode == "normalize":
        print(norm)
    elif mode == "secrets":
        for s in {raw, unquote(raw), enc, real}:
            if s and "\n" not in s:
                print(s)
    elif mode == "redact":
        text = sys.stdin.read()
        for s in sorted({raw, unquote(raw), enc, real}, key=len, reverse=True):
            if s:
                text = text.replace(s, "<redacted>")
        print(re.sub(r'[^ "]*@[^ "]*', "<redacted>", text), end="")
    else:
        print("usage: db-url.py normalize|secrets|redact|diagnose")
        return 2
    return 0


sys.exit(main())
