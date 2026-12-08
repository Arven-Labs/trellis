import type { Clock } from "./types.js";

export interface RateLimiterOptions extends Clock {
  max: number;
  windowMs: number;
}

// ESQUELETO: compila e falha por asserção. A implementação vem depois dos testes.
export class RateLimiter {
  constructor(_options: RateLimiterOptions) {}

  allow(): boolean {
    return true;
  }
}
