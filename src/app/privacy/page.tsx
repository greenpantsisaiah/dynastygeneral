import { SiteNav } from "@/components/site-nav";
import { AdShareOptOut } from "@/components/ad-share-opt-out";
import { GAME_DAY_WEEKDAY } from "@/lib/email/brief-schedule";

export const metadata = {
  title: "Privacy Policy",
  description:
    "Dynasty General privacy policy. What we collect, how we use it, and your rights.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <>
      <SiteNav />
      <main className="flex-1 bg-background">
        <article className="mx-auto max-w-3xl px-6 py-16">
          <h1 className="text-4xl font-semibold tracking-tight text-foreground">
            Privacy Policy
          </h1>
          <p className="mt-2 font-mono text-xs uppercase tracking-[0.18em] text-muted-2">
            Last updated 2026-12-21
          </p>

          <div className="mt-8 space-y-6 text-sm leading-relaxed text-muted sm:text-base">
            <p>
              Dynasty General ("we," "our," "us") provides a dynasty fantasy
              football analytics product for users of the Sleeper platform.
              This policy explains what we collect, how we use it, and the
              choices you have.
            </p>

            <Section title="What we collect">
              <p className="mt-2">
                <strong>When you visit our site without signing in:</strong>
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>
                  Usage measurement through Google Tag Manager: which pages
                  you visit and whether you complete a signup. Tags in it
                  may set first-party analytics cookies.
                </li>
                <li>
                  The Meta pixel, on public pages only (the homepage,
                  /my-league, pricing, how it works, methodology, the
                  changelog and similar pages, never your teams, league
                  pages or Coach). We use it to see which of our ads lead to
                  signups and to show our ads again to people who visited.
                  Meta receives the page you visited, your browser details,
                  and whether you created an account. We never send Meta
                  your email address, your leagues or your Sleeper
                  username. Turn it off with{" "}
                  <a href="#dont-share" className="text-accent hover:underline">
                    Don&apos;t share my data
                  </a>{" "}
                  or your browser&apos;s Global Privacy Control setting.
                </li>
                <li>
                  Our own anonymous signup counts: a random visit id that
                  lives only in your browser tab, the campaign tag or
                  referring site that sent you, and whether the signup form
                  was started, submitted and accepted. No email address,
                  IP address or Sleeper username is stored with these
                  counts.
                </li>
                <li>
                  Standard server logs (IP address, request path, user
                  agent) retained by our hosting provider Vercel for
                  operational and security purposes.
                </li>
              </ul>
              <p className="mt-4">
                <strong>When you create an account:</strong>
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>
                  If you sign in with Google: your name, email address, and
                  profile picture as provided by Google. We do not receive
                  or store your Google password.
                </li>
                <li>
                  If you sign in with email and password: your email
                  address and a securely hashed password managed by our
                  auth provider (Supabase Auth). We never store your
                  password in plain text.
                </li>
                <li>
                  If you sign up from the homepage with your email and
                  Sleeper username: we create your account right away
                  with no password and no confirmation link, and store
                  your email, Sleeper username, and Sleeper user ID. We
                  also store where the signup came from: the campaign tags
                  on the link you followed (utm tags) and the referring
                  website&apos;s domain, never the full page address. You
                  sign in later with Google on the same address or with a
                  one-time sign-in link we email you.
                </li>
                <li>
                  Which parts of the app you use while signed in, or signed
                  out in a browser that opened a link from your welcome email
                  in the last 14 days: when you
                  open your home page or a league page, ask Coach a
                  question, or arrive from one of our emails, we store the
                  event, the time, your account id, the league id and which
                  email the link came from. Not your chat text, email
                  address, IP address or Sleeper username. We use it only
                  to count how many new accounts find a first useful read
                  and come back a week later. These usage records are
                  kept for 400 days, then deleted.
                </li>
              </ul>
              <p className="mt-4">
                <strong>When you get our emails:</strong>
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>
                  Every account receives a welcome email, a weekly brief on
                  Tuesdays and a game-day email on {GAME_DAY_WEEKDAY}s during the NFL
                  season, built from your Sleeper leagues. We store which
                  email went out for which league, when, whether it failed,
                  and which emails you turned off. Every email carries an
                  unsubscribe link that needs no login; it stops that email
                  (the welcome email&apos;s link stops all of them), and the
                  page it opens also offers to stop every email. You
                  can turn each email on or off on your Account page.
                  Sign-in links are not marketing and always arrive.
                </li>
                <li>
                  The calls an email makes: each trade, waiver claim and
                  lineup call, with the league, the players and the other
                  managers it names, its deadline, and when it was sent. We
                  keep them so the app shows the same call until its
                  deadline and the next brief can check how it played out.
                </li>
                <li>
                  Whether you opened an email and which of its links you
                  clicked. Our email provider (Resend) records this with a
                  small image in the email and by routing links through
                  its servers, and keeps that record per email on its
                  systems. We use it only to count how each kind of email
                  performs; our reports show totals per kind of email and
                  name no one.
                </li>
              </ul>
              <p className="mt-4">
                <strong>When you join the waitlist:</strong>
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>
                  Name, email address, Sleeper username (optional), number
                  of dynasty leagues, area of focus, creator flag, and your
                  free-text submission.
                </li>
              </ul>
              <p className="mt-4">
                <strong>When you use the analytics product:</strong>
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>
                  Your Sleeper username, which we send to Sleeper's public
                  API to look up your leagues, rosters, and draft state.
                </li>
                <li>
                  League data including other league members' rosters,
                  owner names, and team activity, for the sole purpose of
                  analyzing the league for you. Most of it is read from
                  Sleeper for each request and not kept. We do keep the
                  records below, each tied to your account and a league.
                </li>
                <li>
                  Calls the app logs to follow up on later: a pick you
                  made over the engine&apos;s call, or this week&apos;s
                  matchup, with the players and values involved, so it can
                  tell you how they played out.
                </li>
                <li>
                  Plays and draft paths you commit to or dismiss, and how
                  they changed as the draft went on.
                </li>
                <li>
                  Notes you write about another manager&apos;s plans.
                </li>
                <li>
                  Your Rankings Lab dial settings, per-league overrides
                  and the notes you leave on them, plus any dial feedback
                  or suggestion you send.
                </li>
                <li>
                  Trade verdicts you choose to share: the trade, the
                  verdict and your team name. Anyone with the link can see
                  one until it expires.
                </li>
                <li>
                  Feedback you send: your message, rating, the page you
                  sent it from and, if you give one, a contact email.
                </li>
                <li>
                  Your chat messages with Coach and its replies. When you
                  are signed in, they are stored server-side so your
                  conversations follow you across devices, and we read
                  them to improve Coach&apos;s answers. Each chat turn is sent
                  to our AI provider as described below.
                </li>
                <li>
                  Trade screenshots you upload to the trade evaluator. Your
                  browser shrinks the image first, then we send it once to
                  our AI provider to read the players and picks. We do not
                  store the image or write it to our logs; it is discarded
                  when the request ends. Only the trade it describes is
                  shown back to you.
                </li>
                <li>
                  Pinned briefings (Pro tier) are stored server-side so
                  they persist across devices.
                </li>
              </ul>
              <p className="mt-4">
                <strong>When you subscribe (Pro tier):</strong>
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>
                  Payment is processed by Stripe. We receive your Stripe
                  customer ID, subscription status, and plan details. We
                  never see or store your full card number.
                </li>
              </ul>
            </Section>

            <Section title="How we use your data">
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>
                  Waitlist data is used solely to invite you to the beta
                  and to understand who is interested in the product.
                </li>
                <li>
                  League and chat data is used to generate the analysis we
                  show you, including the weekly brief email.
                </li>
                <li>
                  Your email address is used for the weekly brief, sign-in
                  links, and account notices. Each email's unsubscribe link
                  stops that email, and the page it opens also offers to
                  stop every email; sign-in links still arrive when you ask
                  for one.
                </li>
                <li>
                  The calls our emails and the app made, and how they
                  played out, are used in aggregate to measure how often
                  the engine was right and to improve it. Published results
                  are totals across users, never one person&apos;s league.
                </li>
                <li>We do not sell your data. Apart from the Meta pixel described above, we do not share it with advertisers.</li>
              </ul>
            </Section>

            <Section title="Sub-processors and third parties">
              <p className="mt-2">We rely on the following service providers:</p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>
                  <strong>Anthropic (Claude API)</strong> processes your
                  chat messages, league context, and any trade screenshot
                  you upload to generate AI responses. Anthropic does not train its models on your
                  inputs or outputs per their{" "}
                  <a
                    href="https://www.anthropic.com/legal/commercial-terms"
                    className="text-accent hover:underline"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    commercial terms
                  </a>
                  . Anthropic may also perform live web searches when
                  answering, which can transmit query content to
                  third-party search providers.
                </li>
                <li>
                  <strong>Sleeper</strong> is the source of your league
                  data; reading your data via their public API is
                  governed by your agreement with Sleeper.
                </li>
                <li>
                  <strong>Supabase</strong> hosts our database and manages
                  authentication (including Google OAuth and email/password
                  sign-in).
                </li>
                <li>
                  <strong>Stripe</strong> processes payments for Pro
                  subscriptions. Subject to{" "}
                  <a
                    href="https://stripe.com/privacy"
                    className="text-accent hover:underline"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Stripe's Privacy Policy
                  </a>
                  .
                </li>
                <li>
                  <strong>Google</strong> provides OAuth sign-in. Subject
                  to{" "}
                  <a
                    href="https://policies.google.com/privacy"
                    className="text-accent hover:underline"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Google's Privacy Policy
                  </a>
                  .
                </li>
                <li>
                  <strong>Meta (Facebook)</strong> runs our ads and the
                  Meta pixel on our public pages, as described under
                  &quot;What we collect&quot;. Meta uses what it receives
                  under its own{" "}
                  <a
                    href="https://www.facebook.com/privacy/policy/"
                    className="text-accent hover:underline"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    privacy policy
                  </a>
                  .
                </li>
                <li>
                  <strong>Resend</strong> delivers the weekly brief and
                  other product email. It receives your email address and
                  the content of each email, and records whether each
                  email was opened and which links were clicked.
                </li>
                <li>
                  <strong>Google Tag Manager</strong> measures site usage
                  (page views and signups). Subject to{" "}
                  <a
                    href="https://policies.google.com/privacy"
                    className="text-accent hover:underline"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Google's Privacy Policy
                  </a>
                  .
                </li>
                <li>
                  <strong>Vercel</strong> hosts the application and serves
                  static logs.
                </li>
                <li>
                  <strong>Upstash</strong> stores rate-limit and spend
                  counters (no PII).
                </li>
              </ul>
            </Section>

            <Section title="International transfers">
              <p className="mt-2">
                Dynasty General is operated in the United States. If you
                access the Service from outside the U.S., your data
                will be transferred to and processed in the U.S. by us
                and our sub-processors. We rely on the EU-U.S. Data
                Privacy Framework, the UK Extension, and Standard
                Contractual Clauses where applicable for transfers from
                the EU and UK. Stripe, Google, Anthropic, Vercel,
                Supabase, and Upstash are all certified or
                contractually compliant with these frameworks.
              </p>
            </Section>

            <Section title="Data retention">
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>
                  Waitlist entries: retained until 12 months after public
                  launch, then deleted.
                </li>
                <li>
                  Emailed calls and logged calls: kept while your account
                  exists and deleted with it. Emailed calls stay after their
                  deadline so later briefs can check how they played out.
                </li>
                <li>
                  Plays and paths, notes and dial settings: kept until you
                  use &quot;Wipe my server data&quot; or delete your account.
                </li>
                <li>
                  Shared trade verdicts: expire 365 days after sharing, or
                  sooner if you use &quot;Wipe my server data&quot;.
                </li>
                <li>
                  Feedback: kept until you use &quot;Wipe my server data&quot;
                  (feedback sent while signed in) or ask us to delete it.
                </li>
                <li>Trade screenshots: not retained server-side.</li>
                <li>
                  Chat history (signed in), pinned briefings and everything
                  else you typed or set: stored server-side until you
                  delete them via Account settings or use the "Wipe my
                  server data" button.
                </li>
                <li>
                  Account data (email, Sleeper username and ID, email
                  preferences): kept while your account exists, deleted
                  on request.
                </li>
                <li>
                  Server logs: retained per Vercel's defaults (typically
                  30 days).
                </li>
              </ul>
            </Section>

            <Section title="Data export and deletion">
              <p className="mt-2">
                To export or delete the data we hold about you, email{" "}
                <a
                  href="mailto:isaiah@nextupleader.com"
                  className="text-accent hover:underline"
                >
                  isaiah@nextupleader.com
                </a>
                . We respond within 30 days. On the Account page,
                &quot;Export my data&quot; downloads your profile,
                subscription, saved leagues, chat history and pinned
                briefings, and
                &quot;Wipe my server data&quot; deletes right away everything you
                typed or set: chat history, pinned briefings, notes on other
                managers, dial settings, plays and paths, shared trade links
                and feedback, and clears the notes you typed on logged calls.
                It keeps your account, data that came from
                Sleeper and the calls the engine made. For anything else,
                email us.
              </p>
            </Section>

            <Section title="Your rights">
              <p className="mt-2">
                If you are in the EU/UK (GDPR) or California (CCPA/CPRA),
                you have the right to:
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>Access the personal data we hold about you.</li>
                <li>Request correction or deletion of your data.</li>
                <li>Object to processing.</li>
                <li>Withdraw consent.</li>
                <li>
                  California (CCPA/CPRA): opt out of the sale or
                  sharing of personal information for cross-context
                  behavioral advertising. We do not sell personal
                  information. The Meta pixel on our public pages counts
                  as sharing for advertising; use Don&apos;t share my data
                  below, or turn on Global Privacy Control in your browser,
                  and we stop. Limit the use of sensitive personal
                  information. We do not discriminate against users
                  who exercise their rights.
                </li>
              </ul>
              <p className="mt-4">
                Email{" "}
                <a
                  href="mailto:isaiah@nextupleader.com"
                  className="text-accent hover:underline"
                >
                  isaiah@nextupleader.com
                </a>{" "}
                to exercise any of these rights. We will respond within
                30 days.
              </p>
              <p className="mt-3">
                You may also clear browser-stored data (chat history,
                declared windows) at any time without contacting us, by
                clearing site data in your browser.
              </p>
            </Section>

            <Section title="Cookies">
              <p className="mt-2">
                We use sign-in cookies set by Supabase to keep you signed
                in, and Google Tag Manager, whose tags may set
                first-party analytics cookies to count page views and
                signups. On public pages the Meta pixel sets an advertising
                cookie so our ads can reach visitors again and count signups.
                It does not run on your teams, league pages or Coach.
              </p>
              <p className="mt-3">
                When you sign up from our homepage with your email and
                Sleeper username, we set a preview cookie so that browser
                can show your read of your public Sleeper leagues for 24
                hours without a sign-in, and a second cookie holding your
                email address so the page can send you a sign-in link.
                Links in your welcome email set a similar preview cookie
                that lasts up to 14 days after the email was sent. These
                cookies grant no sign-in and open nothing in your account.
                While the welcome-email cookie lasts, visits to your home
                and league pages and taps on the email&apos;s Coach links
                from that browser are counted to your account, as described
                under &quot;What we collect&quot;, so we can tell whether
                our emails are useful. That includes visits by anyone you
                forward the email to.
              </p>
              <div id="dont-share" className="mt-4 scroll-mt-24">
                <p>
                  <strong>Don&apos;t share my data.</strong> Stop this browser
                  from sharing visits with Meta. We also honor Global Privacy
                  Control, a browser setting that does the same.
                </p>
                <AdShareOptOut />
              </div>
              <p className="mt-3">
                You can clear cookies at any time by clearing site data
                in your browser. Clearing sign-in cookies signs you out.
              </p>
            </Section>

            <Section title="Eligibility and children">
              <p className="mt-2">
                Dynasty General is intended for users 18 and older. We
                do not knowingly collect data from anyone under 18. If
                you believe a minor has provided data, email us and we
                will delete it.
              </p>
            </Section>

            <Section title="Changes">
              <p className="mt-2">
                We may update this policy. Material changes will be
                announced on the site or by email to account holders.
              </p>
            </Section>

            <Section title="Contact">
              <p className="mt-2">
                Questions:{" "}
                <a
                  href="mailto:isaiah@nextupleader.com"
                  className="text-accent hover:underline"
                >
                  isaiah@nextupleader.com
                </a>
              </p>
              <p className="mt-2">
                Dynasty General is operated by an independent founder.
              </p>
            </Section>
          </div>
        </article>
      </main>
    </>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="border-t border-border-soft pt-6 first:border-0 first:pt-0">
      <h2 className="text-xl font-semibold text-foreground">{title}</h2>
      <div className="mt-2">{children}</div>
    </section>
  );
}
