import type { Clock } from "./types.js";

// ESQUELETO: compila e falha por asserção. A implementação vem depois dos testes.
export function monotonicClock(): Clock {
  return { now: () => 0 };
}
