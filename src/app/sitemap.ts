import type { MetadataRoute } from "next";
import { db } from "@/lib/db";
import { siteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const products = await db.product.findMany({ where: { active: true }, select: { slug: true } });
  return ["/", ...products.map(product => "/pecivo/" + product.slug)].map(path => ({ url: new URL(path, siteUrl).href }));
}
