import { requireAdminPage } from "@/lib/auth";
import { AdminNav } from "@/components/admin-client";

export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireAdminPage();
  return <><AdminNav /><main className="admin-shell admin-main" id="obsah">{children}</main></>;
}
