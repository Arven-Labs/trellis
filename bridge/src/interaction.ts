import type { IncomingMessage, ServerResponse } from "node:http";
import type Provider from "oidc-provider";
import type { ApprovalBoard } from "./approval-board.js";
import type { ChallengeStore } from "./challenge-store.js";
import type { BridgeConfig } from "./config.js";
import { accountClaims } from "./provider.js";
import type { Challenge } from "./types.js";

export const DENIED_TEXT = "Pedido inválido.";
const ALLOWED_SCOPES = ["openid", "email", "profile"];
// Recarga da tela de login: o navegador descobre a aprovação sem JavaScript (decisão do dono).
const REFRESH_SECONDS = 3;

export interface InteractionDeps {
  provider: Provider;
  config: BridgeConfig;
  store: ChallengeStore;
  board: ApprovalBoard;
  issueChallenge(uid: string): Challenge;
  renderLogin(challenge: Challenge): string;
}

export interface InteractionHandlers {
  screen(req: IncomingMessage, res: ServerResponse, urlUid: string): Promise<void>;
  finish(req: IncomingMessage, res: ServerResponse, urlUid: string): Promise<void>;
}

// Corpo único para toda recusa: não diz se faltou cookie, o uid não bateu, a aprovação
// não existe ou a identidade saiu da lista. Nunca leva `Location`. Se a resposta já
// começou (erro depois do 303 do provedor), só a encerra. Método errado dá 405 no roteador.
// Na recusa do `finish` o corpo traz um link de volta ao login (`/interaction/<uid da URL>`):
// quem demorou além do TTL da aprovação ou clicou duas vezes tem saída. O uid vem da URL,
// já limitado pelo roteador, e só entra no HTML se casar com o mesmo formato.
function deny(res: ServerResponse, backToUid?: string): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  res.statusCode = 400;
  res.setHeader("Cache-Control", "no-store");
  if (backToUid !== undefined && /^[A-Za-z0-9_-]{1,128}$/.test(backToUid)) {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Content-Security-Policy", CSP);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.end(
      `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Entrar com TruthID</title></head><body><main><p>${DENIED_TEXT}</p><p><a href="/interaction/${backToUid}">Voltar ao login</a></p></main></body></html>`,
    );
    return;
  }
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end(`${DENIED_TEXT}\n`);
}

// Sem `form-action`: o Chrome o aplica também aos redirecionamentos depois do POST, e o
// `finish` termina em 303 para o `redirect_uri` do cliente (outro site). Sem script
// e com `default-src 'none'`, a página só carrega o que está escrita aqui.
const CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'";

function page(res: ServerResponse, body: string, refresh: boolean): void {
  const meta = refresh ? `<meta http-equiv="refresh" content="${REFRESH_SECONDS}">` : "";
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Security-Policy", CSP);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.end(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Entrar com TruthID</title>${meta}</head><body><main>${body}</main></body></html>`,
  );
}

export function createInteractionHandlers(deps: InteractionDeps): InteractionHandlers {
  const { provider, config, store, board } = deps;

  return {
    // O `uid` que vale é o da interação do COOKIE (`interactionDetails`); o da URL só
    // confere. Um `uid` de outra interação na URL nega e não lê nem emite nada dela.
    async screen(req, res, urlUid) {
      try {
        const details = await provider.interactionDetails(req, res);
        if (details.uid !== urlUid || details.prompt.name !== "login") return deny(res);
        const uid = details.uid;
        if (board.has(uid)) {
          return page(
            res,
            `<form method="post" action="/interaction/${uid}/finish"><button type="submit">Continuar</button></form>`,
            false,
          );
        }
        let challenge = store.peek(uid);
        if (challenge === undefined) {
          challenge = deps.issueChallenge(uid);
          if (!store.issue(uid, challenge)) return deny(res);
        }
        return page(res, deps.renderLogin(challenge), true);
      } catch {
        return deny(res);
      }
    },

    // A aprovação é consumida (uso único) ANTES de qualquer outra checagem do que ela
    // autoriza: qualquer falha depois disto a deixa gasta. A recusa traz o link de volta
    // ao login; enquanto a interação do provedor existir, a tela volta ao QR. Depois da
    // retomada ela não existe mais e o link só leva à recusa em texto puro.
    async finish(req, res, urlUid) {
      try {
        const details = await provider.interactionDetails(req, res);
        if (details.uid !== urlUid || details.prompt.name !== "login") return deny(res, urlUid);
        const identityId = board.consume(details.uid);
        if (identityId === undefined) return deny(res, urlUid);
        const accountId = identityId.toString();
        if (accountClaims(config, accountId) === undefined) return deny(res, urlUid);
        const requested = String(details.params["scope"] ?? "").split(" ");
        const scope = ALLOWED_SCOPES.filter((s) => requested.includes(s));
        if (!scope.includes("openid")) return deny(res, urlUid);
        const grant = new provider.Grant({ accountId, clientId: config.clientId });
        grant.addOIDCScope(scope.join(" "));
        const grantId = await grant.save();
        // Login e consent no mesmo resultado: sem o `consent`, o provedor abriria uma
        // 2ª interação. Sem mesclar com resultado anterior.
        await provider.interactionFinished(
          req,
          res,
          { login: { accountId }, ...(grantId === "" ? { consent: { grantId } } : {}) },
          { mergeWithLastSubmission: false },
        );
      } catch {
        return deny(res, urlUid);
      }
    },
  };
}
