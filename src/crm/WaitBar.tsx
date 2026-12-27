/**
 * A bar for a wait of unknown length (no percentage). It pulses, and does not
 * move under "reduce motion". Hidden from assistive technology: the wait is
 * said in words by the screen's own status line. Tokens only (UI4.4b).
 */
export function WaitBar() {
  return (
    <div
      aria-hidden="true"
      className="h-2 w-full max-w-sm animate-pulse rounded-full bg-primary/40 motion-reduce:animate-none"
    />
  );
}
