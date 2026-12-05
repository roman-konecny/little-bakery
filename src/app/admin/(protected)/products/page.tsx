import type { Product } from "@prisma/client";
import { AdminNotice, type AdminQuery } from "@/components/admin";
import { Button } from "@/components/ui/button";
import { requireAdminPage } from "@/lib/auth";
import { db } from "@/lib/db";
import { money } from "@/lib/format";
import { updateProduct } from "../../actions";

export const metadata = { title: "Sortiment" };

function ProductForm({ product }: { product?: Product }) {
  return <form className="field-grid" action={updateProduct}>
    <input type="hidden" name="id" value={product?.id ?? ""} />
    <div className="form-columns">
      <label>Název<input name="name" defaultValue={product?.name} minLength={2} maxLength={100} required /></label>
      <label>Adresa produktu<input name="slug" defaultValue={product?.slug} readOnly={!!product} maxLength={80}
        pattern="[a-z0-9]+(?:-[a-z0-9]+)*" placeholder="napr-kvaskovy-chleb" required /></label>
      <label>Kategorie<input name="category" defaultValue={product?.category} minLength={2} maxLength={40} required /></label>
      <label>Cena v Kč<input name="price" type="number" min="0" step="0.01" defaultValue={product ? product.price / 100 : ""} required /></label>
      <label>Výchozí denní kapacita rezervací<input name="dailyCapacity" type="number" min="0" max="5000" defaultValue={product?.dailyCapacity ?? 0} required /></label>
      <label>Fotografie<input name="photo" defaultValue={product?.photo ?? ""} placeholder="/products/pecivo.webp" maxLength={120} /></label>
      <label>Popis fotografie<input name="photoAlt" defaultValue={product?.photoAlt ?? ""} maxLength={150} /></label>
    </div>
    <label>Popis<textarea name="description" rows={3} minLength={8} maxLength={600} defaultValue={product?.description} required /></label>
    <label className="check"><input type="checkbox" name="active" defaultChecked={product?.active ?? true} /> Zobrazit v nabídce</label>
    <Button type="submit">{product ? "Uložit změny" : "Přidat pečivo"}</Button>
  </form>;
}

export default async function ProductsPage({ searchParams }: { searchParams: Promise<AdminQuery> }) {
  await requireAdminPage();
  const [query, products] = await Promise.all([searchParams, db.product.findMany({ orderBy: [{ position: "asc" }, { name: "asc" }] })]);
  return <>
    <div className="admin-heading"><div><h1>Sortiment</h1><p>Ceny, dostupnost a kapacita pro jednotlivé druhy pečiva.</p></div></div>
    <AdminNotice query={query} />
    <details className="admin-detail"><summary>Nový produkt</summary><ProductForm /></details>
    {products.map(product => <details className="admin-detail" key={product.id}>
      <summary>{product.name} <span>{money(product.price)} · {product.active ? "V nabídce" : "Skryto"}</span></summary>
      <ProductForm product={product} />
    </details>)}
  </>;
}
