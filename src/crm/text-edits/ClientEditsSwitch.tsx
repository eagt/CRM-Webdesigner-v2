"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TEXT_EDITS } from "./strings";
import type { SwitchOutcome } from "./text-edits";

/**
 * The administrator's switch for a company (P11.5): clients may or may not
 * send changes to the words of the site. The server checks the role again.
 */
export function ClientEditsSwitch({
  companyId,
  enabled,
  set,
}: {
  companyId: string;
  enabled: boolean;
  set: (request: unknown) => Promise<SwitchOutcome>;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function change() {
    setError(null);
    start(async () => {
      const out = await set({ companyId, enabled: !enabled });
      if (out.ok) router.refresh();
      else setError(TEXT_EDITS.failure[out.code]);
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-muted-foreground">
        {enabled ? TEXT_EDITS.state.on : TEXT_EDITS.state.off}
      </p>
      {error ? <Alert variant="destructive">{error}</Alert> : null}
      <Button
        type="button"
        variant="outline"
        size="lg"
        className="self-start"
        disabled={busy}
        onClick={change}
      >
        {busy
          ? TEXT_EDITS.buttons.working
          : enabled
            ? TEXT_EDITS.buttons.stop
            : TEXT_EDITS.buttons.allow}
      </Button>
    </div>
  );
}
