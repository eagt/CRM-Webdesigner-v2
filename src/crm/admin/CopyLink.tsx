"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { adminStrings } from "./strings";

/**
 * A link on this site to show and copy (P5.9): built here from the page's own
 * origin, so the server never has to trust a host header. The person who made
 * it sends it themselves; no email is involved.
 */
export function CopyLink({ label, path }: { label: string; path: string }) {
  const id = useId();
  const [copied, setCopied] = useState(false);
  const link =
    typeof window === "undefined" ? path : `${window.location.origin}${path}`;
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        readOnly
        value={link}
        className="font-mono text-sm"
        onFocus={(event) => event.currentTarget.select()}
      />
      <Button
        type="button"
        variant="outline"
        className="self-start"
        onClick={() => {
          void navigator.clipboard
            .writeText(link)
            .then(() => setCopied(true))
            .catch(() => setCopied(false));
        }}
      >
        {copied ? adminStrings.copyLink.copied : adminStrings.copyLink.copy}
      </Button>
    </Field>
  );
}
