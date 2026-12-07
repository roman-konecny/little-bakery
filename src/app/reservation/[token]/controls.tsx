"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export function CopyLink() {
  const [message, setMessage] = useState("");
  async function copy() {
    try { await navigator.clipboard.writeText(window.location.origin + window.location.pathname); setMessage("Odkaz byl zkopírován."); }
    catch { setMessage("Odkaz můžete zkopírovat z adresního řádku."); }
  }
  return <div><Button onClick={copy} className="secondary">Zkopírovat odkaz</Button>{message && <p role="status">{message}</p>}</div>;
}

export function CancelForm({ cancel }: { cancel: (previous: string, form: FormData) => Promise<string> }) {
  const [message, action, pending] = useActionState(cancel, "");
  return <form action={action}>
    {message && <p className="notice error" role="alert">{message}</p>}
    <Button className="secondary" type="submit" disabled={pending}>{pending ? "Rušíme…" : "Zrušit rezervaci"}</Button>
  </form>;
}

export function RefreshPayment() {
  const router = useRouter();
  useEffect(() => {
    const refresh = setInterval(() => router.refresh(), 2500);
    const stop = setTimeout(() => clearInterval(refresh), 25000);
    return () => { clearInterval(refresh); clearTimeout(stop); };
  }, [router]);
  return <Button className="secondary" onClick={() => router.refresh()}>Aktualizovat stav</Button>;
}
