import * as React from "react";

const MOBILE_BREAKPOINT = 768;
const QUERY = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`;

// UI2.3: the generated hook set state inside an effect (our lint rule
// `react-hooks/set-state-in-effect` refuses that). Same behaviour, read with
// `useSyncExternalStore`: the server and the first client render say "not a
// phone", then the browser's answer is used.
function subscribe(onChange: () => void) {
  const mql = window.matchMedia(QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

export function useIsMobile() {
  return React.useSyncExternalStore(
    subscribe,
    () => window.innerWidth < MOBILE_BREAKPOINT,
    () => false,
  );
}
