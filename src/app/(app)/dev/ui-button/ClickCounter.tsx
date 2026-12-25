"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { UI } from "./strings";

/**
 * The one stateful client handler on the preview: it proves a Button inside a
 * prerendered page hydrates and answers the keyboard.
 */
export function ClickCounter() {
  const [count, setCount] = useState(0);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button onClick={() => setCount((n) => n + 1)}>{UI.countButton}</Button>
      <p role="status">{UI.clicked(count)}</p>
    </div>
  );
}
