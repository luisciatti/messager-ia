import { useEffect, useState } from "react";
import type { Services } from "./services";

/** Re-renderiza quando as sessões mudam. */
export function useSessoes(services: Services): number {
  const [v, setV] = useState(0);
  useEffect(() => services.sessoes.subscribe(() => setV((x) => x + 1)), [services]);
  return v;
}
