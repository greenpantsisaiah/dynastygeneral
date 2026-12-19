/**
 * Shared pieces of a Library analyst post: the byline (with the honest
 * disclosure), a plain table, and the source list. Used by the article
 * page, the index and the analyst pages.
 */

import Link from "next/link";
import { authorDisclosure, LIBRARY_AUTHORS } from "@/lib/library/authors";
import type { AnalystId, LibrarySource, LibraryTable } from "@/lib/library/types";

export function AuthorName({ id }: { id: AnalystId }) {
  const a = LIBRARY_AUTHORS[id];
  return (
    <Link href={`/library/analysts/${id}`} className={`inline-flex items-center gap-1.5 ${a.text} hover:underline`}>
      <span aria-hidden className={`inline-block h-2 w-2 rounded-full ${a.dot}`} />
      {a.name}
    </Link>
  );
}

export function AuthorByline({ id }: { id: AnalystId }) {
  return (
    <div className="mt-4 text-[12px] leading-relaxed text-muted">
      <div className="font-medium">
        <AuthorName id={id} />
      </div>
      <p className="mt-1 text-muted-2">{authorDisclosure(id)}</p>
    </div>
  );
}

export function TableView({ table, className = "mt-6" }: { table: LibraryTable; className?: string }) {
  return (
    <figure className={`${className} rounded-lg border border-border-soft bg-surface`}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[320px] border-collapse text-left text-[12px] leading-snug">
          <thead>
            <tr>
              {table.head.map((h) => (
                <th
                  key={h}
                  scope="col"
                  className="border-b border-border-soft px-3 py-2 font-mono text-[9px] font-normal uppercase tracking-[0.14em] text-muted-2"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, i) => (
              <tr key={i} className="border-b border-border-soft/60 last:border-b-0">
                {row.map((cell, j) =>
                  j === 0 ? (
                    <th key={j} scope="row" className="px-3 py-2 font-medium text-foreground">
                      {cell}
                    </th>
                  ) : (
                    <td key={j} className="px-3 py-2 font-mono text-foreground">
                      {cell}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.caption && (
        <figcaption className="border-t border-border-soft px-3 py-2 text-[11px] leading-relaxed text-muted">
          {table.caption}
        </figcaption>
      )}
    </figure>
  );
}

export function SourceList({ sources }: { sources: LibrarySource[] }) {
  return (
    <section className="mt-8">
      <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-2">Sources</div>
      <ul className="mt-2 space-y-1 text-[12px] leading-relaxed">
        {sources.map((s) => (
          <li key={s.url}>
            <a href={s.url} className="text-accent hover:underline" rel="noopener" target="_blank">
              {s.label}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
