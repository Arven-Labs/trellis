import type { IncomingMessage, ServerResponse } from "node:http";
import { handlePhonePost } from "./phone-post.js";
import type { PhonePostDeps } from "./phone-post.js";
import type { RateLimiter } from "./rate-limit.js";

export interface PhoneEndpointDeps {
  phone: PhonePostDeps;
  limiter: RateLimiter;
  maxBodyBytes: number;
}

const JSON_TYPE = /^application\/json\s*(;|$)/i;

// Resposta uniforme: o corpo não distingue o motivo da recusa. Sem CORS (nenhum
// cabeçalho `access-control-*`), sem cookie, e nada é lido de cookie nem de Host.
function send(res: ServerResponse, status: number, ok: boolean): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(ok ? '{"ok":true}' : '{"ok":false}');
}

// Lê o corpo até o teto. Passou do teto: devolve undefined e para de ler.
function readBody(req: IncomingMessage, max: number): Promise<string | undefined> {
  return new Promise((resolve) => {
    const declared = Number(req.headers["content-length"]);
    if (Number.isFinite(declared) && declared > max) return resolve(undefined);
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > max) {
        chunks.length = 0;
        req.removeAllListeners("data");
        resolve(undefined);
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => resolve(undefined));
  });
}

// ESQUELETO (achados do auditor, I-1 a I-3): a validação, o prazo de leitura e o
// fechamento da conexão vêm depois dos testes.
export interface PhoneHandlerOptions extends PhoneEndpointDeps {
  readTimeoutMs: number;
}

export function createPhoneHandler(
  options: PhoneHandlerOptions,
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  return (req, res) => handlePhoneRequest(req, res, options);
}

export async function handlePhoneRequest(
  req: IncomingMessage,
  res: ServerResponse,
  deps: PhoneEndpointDeps,
): Promise<void> {
  try {
    // A cota conta toda requisição, antes de qualquer outra checagem: é ela que
    // protege o RPC e o CPU. O 429 não toca no store (o nonce não é gasto).
    if (!deps.limiter.allow()) return send(res, 429, false);
    if (req.method !== "POST") return send(res, 405, false);
    if (!JSON_TYPE.test(req.headers["content-type"] ?? "")) return send(res, 400, false);

    const text = await readBody(req, deps.maxBodyBytes);
    if (text === undefined) {
      res.setHeader("Connection", "close");
      send(res, 400, false);
      res.once("finish", () => req.destroy());
      return;
    }
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return send(res, 400, false);
    }
    const result = await handlePhonePost(body, deps.phone);
    send(res, result.ok ? 200 : 400, result.ok);
  } catch {
    if (!res.headersSent) send(res, 400, false);
  }
}
