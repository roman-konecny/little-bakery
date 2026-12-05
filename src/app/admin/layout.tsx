import { privateMetadata } from "@/lib/seo";
import "./ops.css";

export const metadata = privateMetadata;
export const dynamic = "force-dynamic";
export default function Layout({ children }: { children: React.ReactNode }) {
  return <div className="admin-area">{children}</div>;
}
