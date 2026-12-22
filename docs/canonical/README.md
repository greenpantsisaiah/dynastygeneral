# Canonical sources: how to add an entry

Each file in this folder holds the full entries for one group of domains. `CANONICAL_SOURCES.md` at the repo root is the generated index; regenerate it with `npx tsx scripts/canonical/render-index.ts` after any change here. `evals/canonical-index.test.ts` fails if the index is stale, an entry has no Canonical line, or a name repeats.

Put a new entry in the file whose domain fits. If none fits, start a new file with a `# Canonical sources: <group>` title. Template:

```
### <Domain name>

- **Canonical**: `funcName(args)` in `src/path/to/file.ts`
- **Returns**: <type + meaning>
- **Inputs**: <what it needs>
- **Bootstrap exceptions**: <files allowed to compute this differently because they produce the canonical shape>
- **Anti-pattern**: <the duplicate signature to ban>
- **Bug class avoided**: <the incident that motivated consolidation, with date>
```

If the anti-pattern is mechanically detectable (regex-able), add a rule to `evals/anti-patterns.test.ts`. The lint rule is what makes the canonical load-bearing; the entry is what makes a fresh session discover it.

A lesson edits the entry that owns it. Never append a dated rule.
