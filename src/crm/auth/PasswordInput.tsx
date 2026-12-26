"use client";

import { useState, type ComponentProps } from "react";
import { RiEyeLine, RiEyeOffLine } from "@remixicon/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authStrings } from "./strings";

/** A password input with an eye button that shows or hides what was typed. */
export function PasswordInput(
  props: Omit<ComponentProps<typeof Input>, "type" | "className">,
) {
  const [shown, setShown] = useState(false);
  const t = authStrings.password;
  return (
    <div className="relative">
      <Input {...props} type={shown ? "text" : "password"} className="pr-11" />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="absolute inset-y-0 right-0.5 my-auto"
        aria-label={shown ? t.hide : t.show}
        aria-pressed={shown}
        onClick={() => setShown((value) => !value)}
      >
        {shown ? (
          <RiEyeOffLine aria-hidden="true" />
        ) : (
          <RiEyeLine aria-hidden="true" />
        )}
      </Button>
    </div>
  );
}
