import type { Clock } from "./types.js";

// Relógio MONOTÔNICO para TTLs e janelas (limitador, store, board): `performance.now()`
// não recua num salto de NTP nem de ajuste manual, ao contrário de `Date.now()`. Limite
// conhecido (não verificado no Node): no Linux o relógio monotônico não conta o tempo de
// suspensão, então numa VM pausada os TTLs e a janela do limitador esticam. O valor
// não é uma data: só serve para diferenças. O `issuedAt` do desafio que o SDK confere
// continua sendo hora de parede (outra coisa, fatia 3).
export function monotonicClock(): Clock {
  return { now: () => performance.now() };
}
