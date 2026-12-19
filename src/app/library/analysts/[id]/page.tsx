/**
 * One analyst's page: who he is (a rule in the engine, said plainly),
 * what he weighs, and his posts.
 */

import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { SiteNav } from "@/components/site-nav";
import { getArticlesByAuthor } from "@/lib/library/articles";
import { AUTHOR_ROTATION, authorDisclosure, LIBRARY_AUTHORS } from "@/lib/library/authors";
import type { AnalystId } from "@/lib/library/types";

export const revalidate = 3600;

function asId(id: string): AnalystId | null {
  return (AUTHOR_ROTATION as string[]).includes(id) ? (id as AnalystId) : null;
}

export function generateStaticParams() {
  return AUTHOR_ROTATION.map((id) => ({ id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const id = asId((await params).id);
  if (!id) return { title: "Library · Dynasty General" };
  const a = LIBRARY_AUTHORS[id];
  return { title: `${a.name} · Dynasty General Library`, description: a.weighs };
}

export default async function AnalystPage({ params }: { params: Promise<{ id: string }> }) {
  const id = asId((await params).id);
  if (!id) notFound();
  const a = LIBRARY_AUTHORS[id];
  const posts = getArticlesByAuthor(id);
  return (
    <>
      <SiteNav />
      <main className="mx-auto max-w-2xl px-5 py-10">
        <nav className="mb-8 font-mono text-[10px] uppercase tracking-[0.18em] text-muted-2">
          <Link href="/library" className="hover:text-accent">
            Library
          </Link>
          <span className="mx-2">/</span>
          <span className="text-foreground">{a.name}</span>
        </nav>
        <header className="border-b border-border-soft pb-6">
          <h1 className={`flex items-center gap-2 text-3xl font-semibold ${a.text}`}>
            <span aria-hidden className={`inline-block h-3 w-3 rounded-full ${a.dot}`} />
            {a.name}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-foreground">{a.weighs}</p>
          <p className="mt-2 text-sm leading-relaxed text-muted">Writes about: {a.beat}</p>
          <p className="mt-3 text-[12px] leading-relaxed text-muted-2">{authorDisclosure(id)}</p>
        </header>
        <ul className="mt-8 space-y-6">
          {posts.length === 0 && <li className="text-sm text-muted">First post coming this week.</li>}
          {posts.map((p) => (
            <li key={p.slug}>
              <Link href={`/library/${p.slug}`} className="group block">
                <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-2">{p.published_at}</div>
                <h2 className="mt-1 text-lg font-semibold text-foreground group-hover:text-accent">{p.title}</h2>
                <p className="mt-2 text-sm leading-relaxed text-muted">{p.thesis}</p>
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
