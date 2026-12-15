import Link from "next/link";
import { getOptionalUser } from "@/lib/auth/session";
import { UserMenu } from "@/components/nav/user-menu";
import { HeaderExtras } from "@/components/nav/header-extras";
import { DynastyGeneralLogo } from "@/components/dynasty-general-logo";

export async function SiteNav() {
  const user = await getOptionalUser();

  return (
    <header className="sticky top-0 z-40 border-b border-border-soft bg-background/80 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-4 sm:px-6">
        {/* Signed in, the logo goes home (every league's decisions), not
            back to the marketing page. */}
        <Link
          href={user ? "/home" : "/"}
          className="flex shrink-0 items-center gap-1.5 sm:gap-2"
        >
          <DynastyGeneralLogo
            size={28}
            className="h-6 w-6 text-accent sm:h-7 sm:w-7"
            aria-label="Dynasty General"
          />
          {/* Phone: a tighter wordmark so the bar keeps What's new and
              Feedback on one line at 390px; under 380px the mark stands alone (#260). */}
          <span className="whitespace-nowrap font-mono text-[10px] uppercase tracking-[0.06em] text-foreground max-[379px]:sr-only sm:text-xs sm:tracking-[0.18em]">
            Dynasty General
          </span>
        </Link>
        <nav className="flex items-center gap-1 text-sm sm:gap-6">
          {/* Signed in, the bar leads with the in-season jobs: Home (every
              league's decisions) and My leagues. Methodology and Scout move
              into the account menu; nothing is removed. */}
          {user ? (
            <>
              {/* Phone width: the logo already opens /home, and "Home" beside
                  the small wordmark read as part of the logo (design-qa on #579). */}
              <Link href="/home" className="hidden text-muted transition hover:text-foreground sm:inline">
                Home
              </Link>
              {/* Phone width: My leagues lives in the account menu so the
                  bar fits on one line at 390px. */}
              <Link href="/leagues" className="hidden text-muted transition hover:text-foreground sm:inline">
                My leagues
              </Link>
              <Link href="/rankings" className="hidden text-muted transition hover:text-foreground sm:inline">
                Rankings
              </Link>
              <Link href="/library" className="hidden text-muted transition hover:text-foreground sm:inline">
                Library
              </Link>
            </>
          ) : (
            <>
              <Link href="/rankings" className="hidden text-muted transition hover:text-foreground sm:inline">
                Rankings
              </Link>
              <Link href="/methodology" className="hidden text-muted transition hover:text-foreground sm:inline">
                Methodology
              </Link>
              <Link href="/library" className="hidden text-muted transition hover:text-foreground sm:inline">
                Library
              </Link>
              <Link href="/scout" className="hidden text-muted transition hover:text-foreground sm:inline">
                Scout
              </Link>
            </>
          )}
          {/* What's new + Feedback live in the bar, never floating over the page (#260). */}
          <HeaderExtras signedInEmail={user?.email ?? null} />
          {user ? (
            <UserMenu
              name={user.name}
              email={user.email}
              avatarUrl={user.avatar_url}
              tier={user.tier}
            />
          ) : (
            <>
              <Link
                href="/login"
                className="hidden text-muted transition hover:text-foreground sm:inline"
              >
                Sign in
              </Link>
              <Link
                href="/connect"
                className="inline-flex h-9 items-center whitespace-nowrap rounded-md border border-border-strong bg-surface px-2.5 text-xs sm:px-3 font-medium text-foreground transition hover:border-accent/60 hover:text-accent"
              >
                Open app →
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
