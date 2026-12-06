"use client";

import { useEffect, useState } from "react";

export const BELOW_LG_QUERY = "not all and (min-width: 64rem)";

/** True under Tailwind's lg breakpoint (1024px), false at or above it, null until the browser has answered. */
export function useBelowLg(): boolean | null {
  const [below, setBelow] = useState<boolean | null>(null);
  useEffect(() => {
    const media = window.matchMedia(BELOW_LG_QUERY);
    const update = () => setBelow(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return below;
}
