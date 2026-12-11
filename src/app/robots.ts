import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/site-url";

const BASE = siteOrigin();

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/api/", "/admin", "/admin/", "/leagues/", "/leagues", "/account", "/connect", "/soundboard"],
      },
    ],
    sitemap: `${BASE}/sitemap.xml`,
  };
}
