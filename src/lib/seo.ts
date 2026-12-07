import type { Metadata } from "next";
import { brandName } from "./brand";

export const siteUrl = new URL(process.env.SITE_URL || "http://localhost:3000");
export const indexable = process.env.SEO_INDEXABLE === "true";
export const privateMetadata: Metadata = {
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export function publicMetadata(title: string, description: string, pathname: string, image?: string): Metadata {
  return {
    title, description, alternates: { canonical: pathname },
    robots: { index: indexable, follow: indexable },
    openGraph: {
      type: "website", locale: "cs_CZ", siteName: brandName, title,
      description, url: pathname, images: [image || "/opengraph-image"],
    },
  };
}

export function serializeJsonLd(data: object) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
