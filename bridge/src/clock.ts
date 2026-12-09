import type { Clock } from "./types.js";

// Relógio MONOTÔNICO para TTLs e janelas (limitador, store, board): `performance.now()`
// não recua num salto de NTP nem de ajuste manual, ao contrário de `Date.now()`. O valor
// não é uma data: só serve para diferenças. O `issuedAt` do desafio que o SDK confere
// continua sendo hora de parede (outra coisa, fatia 3).
export function monotonicClock(): Clock {
  return { now: () => performance.now() };
}
