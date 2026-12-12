import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { CookieBanner } from "@/components/cookie-banner";
import { SignupTracker } from "@/components/signup-tracker";
import { Footer } from "@/components/landing/footer";
import { getOptionalUser } from "@/lib/auth/session";
import { GoogleTagManager } from "@next/third-parties/google";
import { siteOrigin } from "@/lib/site-url";
import { MetaPixel } from "@/components/meta-pixel";
import { flagOn } from "@/lib/flags/server";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Dynasty General: Win the decision in front of you.",
    template: "%s · Dynasty General",
  },
  description:
    "Decision engine for serious dynasty fantasy football managers on Sleeper. Pick recommendations with named-player reasoning, trade evaluation against KTC market values, and live strategy coaching.",
  metadataBase: new URL(siteOrigin()),
  icons: {
    icon: [
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: "/apple-icon.png",
  },
  manifest: "/manifest.json",
  openGraph: {
    title: "Dynasty General",
    description:
      "Win the decision in front of you. Decision engine for Sleeper dynasty leagues with named-player reasoning, KTC-anchored trade evaluation, and strategy coaching.",
    type: "website",
    siteName: "Dynasty General",
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
    title: "Dynasty General",
    description:
      "Decision engine for Sleeper dynasty leagues. Pick recommendations, trade evaluation, and strategy coaching with evidence cited per call.",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Reads the session on every page, which also counts the signed-in
  // user as active this week (recordActiveUser in session.ts). The
  // Feedback control that once read the email here now lives in SiteNav,
  // which passes it through (#260).
  await getOptionalUser();
  // Env-gated cookie banner. Off by default; flip
  // NEXT_PUBLIC_COOKIE_BANNER_ENABLED to "true" in Vercel when EU
  // traffic appears. Build-time replaced; safe to leave the import.
  const cookieBannerOn =
    process.env.NEXT_PUBLIC_COOKIE_BANNER_ENABLED === "true";
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      {/* What's new and Feedback live in the top bar (SiteNav), never floating over the page (#260). */}
      <body className="min-h-full flex flex-col">
        {children}
        <Footer />
        {cookieBannerOn && <CookieBanner />}
        <SignupTracker />
        {/* Public pages only; opt-out and GPC honored (src/lib/ads/meta-pixel.ts). */}
        <MetaPixel enabled={flagOn("meta_pixel", "site")} />
      </body>
      <GoogleTagManager gtmId="GTM-5G2SWSNS" />
    </html>
  );
}
