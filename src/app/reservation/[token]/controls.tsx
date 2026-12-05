"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";

export function CopyLink() {
  const [message, setMessage] = useState("");
  async function copy() {
    try { await navigator.clipboard.writeText(window.location.href); setMessage("Odkaz byl zkopírován."); }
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
