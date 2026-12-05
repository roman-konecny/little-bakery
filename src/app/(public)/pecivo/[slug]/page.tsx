import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ProductDetail } from "@/components/storefront";
import { db } from "@/lib/db";
import { catalog, getSettings } from "@/lib/bakery";
import { dateSchema, localDate, selectableDates } from "@/lib/domain";
import { publicMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ date?: string }> };
export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const product = await db.product.findFirst({ where: { slug, active: true } });
  if (!product) notFound();
  return publicMetadata(product.name, product.description, "/pecivo/" + product.slug, product.photo ?? undefined);
}

export default async function ProductPage({ params, searchParams }: Props) {
  const [{ slug }, query, settings] = await Promise.all([params, searchParams, getSettings()]);
  const dates = selectableDates(settings);
  const date = dateSchema.safeParse(query.date).data ?? dates[0] ?? localDate();
  const products = await catalog(date);
  const product = products.find(candidate => candidate.slug === slug);
  if (!product) notFound();
  return <main className="shell public-main" id="obsah">
    <Link className="back-link" href={"/?date=" + date}><ArrowLeft size={17} aria-hidden /> Zpět na nabídku</Link>
    <ProductDetail product={product} products={products} date={date} dates={dates} />
  </main>;
}
