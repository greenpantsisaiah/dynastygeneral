#!/usr/bin/env python3
"""List the tables each migration file creates, so the migrate job can check
them against the live database.

Usage: migration-tables.py FILE [FILE ...]
Prints one line per created table: "<basename>\t<table>" (schema prefix and
quotes removed, lower case). A file that creates no table prints nothing.
SQL comments are ignored, so a commented-out CREATE TABLE never counts.

Why (incident #401 / #402, 2026-12-04): baseline recorded every file as
applied on the assumption it had been run by hand. 0017_play_commitments.sql
never was, so play_commitments and play_dismissals were missing in
production for a week while the ledger would have said "applied".
"""
import os
import re
import sys

CREATE = re.compile(
    r"\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?"
    r"(?:\"?([A-Za-z_][A-Za-z0-9_]*)\"?\s*\.\s*)?\"?([A-Za-z_][A-Za-z0-9_]*)\"?",
    re.IGNORECASE,
)


def strip_comments(sql):
    sql = re.sub(r"/\*.*?\*/", " ", sql, flags=re.DOTALL)
    return re.sub(r"--[^\n]*", " ", sql)


def tables_of(sql):
    seen = []
    for m in CREATE.finditer(strip_comments(sql)):
        schema, t = (m.group(1) or "public").lower(), m.group(2).lower()
        if schema != "public":
            continue  # the live check reads the public schema only
        if t not in seen:
            seen.append(t)
    return seen


def main():
    for path in sys.argv[1:]:
        with open(path, encoding="utf8") as fh:
            sql = fh.read()
        for t in tables_of(sql):
            print(f"{os.path.basename(path)}\t{t}")
    return 0


sys.exit(main())
