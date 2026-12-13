import { useEffect, useState } from "react";
import type { Services } from "./services";

/** Re-renderiza quando a atividade muda (devolve um contador de versão). */
export function useAtividades(services: Services): number {
  const [v, setV] = useState(0);
  useEffect(() => services.atividades.subscribe(() => setV((x) => x + 1)), [services]);
  return v;
}
