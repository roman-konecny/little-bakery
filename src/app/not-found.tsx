import Link from "next/link";

export default function NotFound() {
  return <main className="shell error-page" id="obsah"><h1>Stránku jsme nenašli</h1><Link className="button" href="/">Zpět na nabídku</Link></main>;
}
