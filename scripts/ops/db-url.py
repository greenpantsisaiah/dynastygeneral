#!/usr/bin/env python3
"""Helpers for SUPABASE_DB_URL that never print the secret.

Reads the URL from the SUPABASE_DB_URL environment variable (never argv).
  normalize  print the URL with user and password percent-encoded (once).
  secrets    print the raw and the encoded password, one per line (for masking).
  redact     read text on stdin, print it with secrets and anything@host removed.
On a parse failure it prints only a fixed message and exits 1.
"""
import os
import re
import sys
from urllib.parse import quote, unquote

FAIL = "SUPABASE_DB_URL could not be parsed (value not shown)"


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
    p = quote(unquote(pw), safe="")
    return f"{scheme}://{u}:{p}@{tail}", pw, p


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    url = os.environ.get("SUPABASE_DB_URL", "")
    try:
        norm, raw, enc = encode(url)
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
        for s in {raw, unquote(raw), enc}:
            if s and "\n" not in s:
                print(s)
    elif mode == "redact":
        text = sys.stdin.read()
        for s in sorted({raw, unquote(raw), enc}, key=len, reverse=True):
            if s:
                text = text.replace(s, "<redacted>")
        print(re.sub(r'[^ "]*@[^ "]*', "<redacted>", text), end="")
    else:
        print("usage: db-url.py normalize|secrets|redact")
        return 2
    return 0


sys.exit(main())
