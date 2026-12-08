"use client";

import { useOptimistic, useState, useTransition } from "react";
import { updateCapability, type PickupResult } from "@/app/admin/actions";
import type { Capability } from "@/lib/capabilities";

export function CapabilityToggle({ capability, label, enabled }: {
  capability: Capability;
  label: string;
  enabled: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [checked, setChecked] = useOptimistic(enabled);
  const [result, setResult] = useState<PickupResult>();

  function save(next: boolean) {
    setResult(undefined);
    startTransition(async () => {
      setChecked(next);
      setResult(await updateCapability(capability, next));
    });
  }

  return <>
    <label className="check">
      <input className="capability-switch" type="checkbox" role="switch" checked={checked}
        disabled={pending} onChange={event => save(event.currentTarget.checked)} />
      {label}
    </label>
    {pending && <p role="status">Ukládáme…</p>}
    {!pending && result?.message && <p role={result.ok ? "status" : "alert"}>{result.message}</p>}
  </>;
}
