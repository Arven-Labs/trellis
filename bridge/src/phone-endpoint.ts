import type { IncomingMessage, ServerResponse } from "node:http";
import type { PhonePostDeps } from "./phone-post.js";
import type { RateLimiter } from "./rate-limit.js";

export interface PhoneEndpointDeps {
  phone: PhonePostDeps;
  limiter: RateLimiter;
  maxBodyBytes: number;
}

// ESQUELETO: compila e falha por asserção. A implementação vem depois dos testes.
export async function handlePhoneRequest(
  _req: IncomingMessage,
  res: ServerResponse,
  _deps: PhoneEndpointDeps,
): Promise<void> {
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json");
  res.end('{"ok":true}');
}
