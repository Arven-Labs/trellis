import type { IncomingMessage, ServerResponse } from "node:http";
import { MAX_TTL_MS, assertPositiveSafeInteger } from "./limits.js";
import { handlePhonePost } from "./phone-post.js";
import type { PhonePostDeps } from "./phone-post.js";
import type { RateLimiter } from "./rate-limit.js";

export interface PhoneEndpointDeps {
  phone: PhonePostDeps;
  limiter: RateLimiter;
  maxBodyBytes: number;
}

export interface PhoneHandlerOptions extends PhoneEndpointDeps {
  // Prazo TOTAL para ler o corpo (contra conexão lenta). O `requestTimeout` do
  // servidor HTTP é outra camada e fica na fiação.
  readTimeoutMs: number;
}

// Teto do teto: o corpo válido do celular tem ~450 bytes.
export const MAX_BODY_BYTES_LIMIT = 65_536;

const JSON_TYPE = /^application\/json\s*(;|$)/i;

// Resposta uniforme: o corpo não distingue o motivo da recusa. Sem CORS (nenhum
// cabeçalho `access-control-*`), sem cookie, e nada é lido de cookie nem de Host.
function send(res: ServerResponse, status: number, ok: boolean): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(ok ? '{"ok":true}' : '{"ok":false}');
}

// Recusa sem ter lido (ou sem poder terminar de ler) o corpo: fecha a conexão
// depois da resposta. Sem isso o Node lê e descarta o corpo restante sem teto.
function reject(req: IncomingMessage, res: ServerResponse, status: number): void {
  res.setHeader("Connection", "close");
  res.once("finish", () => req.destroy());
  send(res, status, false);
}

// Lê o corpo até o teto e dentro do prazo. Passou de um dos dois: undefined.
function readBody(req: IncomingMessage, max: number, timeoutMs: number): Promise<string | undefined> {
  return new Promise((resolve) => {
    const declared = Number(req.headers["content-length"]);
    if (Number.isFinite(declared) && declared > max) return resolve(undefined);
    const chunks: Buffer[] = [];
    let size = 0;
    let timer = setTimeout(() => finish(undefined), timeoutMs);
    const finish = (value: string | undefined): void => {
      clearTimeout(timer);
      req.removeAllListeners("data");
      resolve(value);
    };
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      clearTimeout(timer);
      timer = setTimeout(() => finish(undefined), timeoutMs);
      if (size > max) {
        chunks.length = 0;
        finish(undefined);
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => finish(Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => finish(undefined));
    req.on("close", () => finish(undefined));
  });
}

// Valida e COPIA os limites na construção: `NaN` desligaria o teto do corpo
// (`size > NaN` é false) e mudar o objeto depois não pode soltá-lo.
export function createPhoneHandler(
  options: PhoneHandlerOptions,
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  assertPositiveSafeInteger("PhoneHandler.maxBodyBytes", options.maxBodyBytes, MAX_BODY_BYTES_LIMIT);
  assertPositiveSafeInteger("PhoneHandler.readTimeoutMs", options.readTimeoutMs, MAX_TTL_MS);
  const { phone, limiter } = options;
  const maxBodyBytes = options.maxBodyBytes;
  const readTimeoutMs = options.readTimeoutMs;

  return async (req, res) => {
    try {
      // A cota conta toda requisição, antes de qualquer outra checagem: é ela que
      // protege o RPC e o CPU. O 429 não toca no store (o nonce não é gasto).
      if (!limiter.allow()) return reject(req, res, 429);
      if (req.method !== "POST") return reject(req, res, 405);
      if (!JSON_TYPE.test(req.headers["content-type"] ?? "")) return reject(req, res, 400);

      const text = await readBody(req, maxBodyBytes, readTimeoutMs);
      if (text === undefined) return reject(req, res, 400);
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        return send(res, 400, false);
      }
      const result = await handlePhonePost(body, phone);
      send(res, result.ok ? 200 : 400, result.ok);
    } catch {
      if (!res.headersSent) send(res, 400, false);
    }
  };
}
