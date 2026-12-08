"use client";

import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { demoCredentialsId, demoProviderLabels, demoProviders, type DemoProvider } from "@/lib/demo-providers";
import { Button } from "./ui/button";

const providerIcons: Record<DemoProvider, string> = {
  google: "G",
  seznam: "S",
  facebook: "f",
};

export function DemoLoginButtons() {
  const router = useRouter();
  const [pending, setPending] = useState<DemoProvider>();
  const [error, setError] = useState(false);

  async function login(provider: DemoProvider) {
    setPending(provider);
    setError(false);
    try {
      const result = await signIn(demoCredentialsId, { provider, redirect: false, callbackUrl: "/account" });
      if (result?.ok && !result.error) {
        router.refresh();
        return;
      }
      setError(true);
    } catch {
      setError(true);
    } finally {
      setPending(undefined);
    }
  }

  return <section className="form-panel field-grid demo-login-panel" aria-labelledby="demo-login-title">
    <h2 id="demo-login-title">Přihlášení nanečisto</h2>
    <p>Každá volba otevře vlastní ukázkový účet v tomto prohlížeči.</p>
    <div className="demo-login-buttons">
      {demoProviders.map(provider => <Button className="button secondary" key={provider} disabled={pending !== undefined} type="button"
        onClick={() => login(provider)}>
        <span className="demo-provider-icon" data-provider={provider} aria-hidden="true">{providerIcons[provider]}</span>
        {pending === provider ? "Přihlašujeme…" : demoProviderLabels[provider]}
      </Button>)}
    </div>
    {error && <p className="notice error" role="alert">Ukázkové přihlášení se nezdařilo. Zkuste to znovu.</p>}
  </section>;
}
