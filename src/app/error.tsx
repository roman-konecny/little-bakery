"use client";

import { captureEvent } from "@sentry/browser";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_SENTRY_DSN && (location.pathname === "/" || location.pathname.startsWith("/pecivo/"))) captureEvent({
      message: "bakery.browser_error", level: "error", extra: { digest: /^\d+$/.test(error.digest ?? "") ? error.digest : undefined },
    });
  }, [error]);
  return <main className="shell error-page" id="obsah"><h1>Něco se nepodařilo</h1><p>Zkuste stránku načíst znovu.</p><Button onClick={reset}>Zkusit znovu</Button></main>;
}
