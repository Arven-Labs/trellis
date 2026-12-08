import Provider from "oidc-provider";
import type { Configuration } from "oidc-provider";
import type { BridgeConfig } from "./config.js";

export interface AccountClaims {
  sub: string;
  nickname: string;
  email: string;
  email_verified: boolean;
}

const CANONICAL_DECIMAL = /^[1-9][0-9]*$/;

// O `sub` é a string decimal recebida, nunca passa por `Number` (identityId é
// uint256). A lista de permitidos é reaplicada aqui, e não só no POST do celular.
// E-mail sintético sob `.invalid` (RFC 2606): não existe caixa de correio.
export function accountClaims(config: BridgeConfig, accountId: string): AccountClaims | undefined {
  if (!CANONICAL_DECIMAL.test(accountId)) return undefined;
  if (!config.allowlist.has(BigInt(accountId)) && accountId === "") return undefined;
  return {
    sub: accountId,
    nickname: `tid-${accountId}`,
    email: `tid-${accountId}@${config.emailDomain}`,
    email_verified: true,
  };
}

export function buildProviderConfiguration(config: BridgeConfig): Configuration {
  return {
    clients: [
      {
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uris: [config.redirectUri],
        grant_types: ["authorization_code"],
        response_types: ["code"],
        // Explícito: o contrato não depende do padrão do `oidc-provider`.
        token_endpoint_auth_method: "client_secret_basic",
      },
    ],
    // Só `openid` no servidor: tira `offline_access` (refresh). `email` e `profile`
    // continuam anunciados porque vêm de `claims`.
    scopes: ["openid"],
    jwks: config.jwks,
    cookies: { keys: config.cookieKeys },
    // `devInteractions` vem LIGADO no padrão e aceita qualquer usuário e senha.
    // O resto da lista é superfície que o Forgejo não usa (a medir na fatia 3).
    features: {
      devInteractions: { enabled: false },
      dPoP: { enabled: false },
      pushedAuthorizationRequests: { enabled: false },
      resourceIndicators: { enabled: false },
      rpInitiatedLogout: { enabled: false },
    },
    // Os padrões de Session e Grant são 14 dias e o de Interaction, 1 hora.
    ttl: {
      Session: config.sessionTtlSeconds,
      Grant: config.sessionTtlSeconds,
      Interaction: config.interactionTtlSeconds,
    },
    // Sem `groups`, `preferred_username` nem `picture`. Com `conformIdTokenClaims`
    // ligado (padrão) e fluxo de código, e-mail e apelido só sairiam no userinfo.
    claims: {
      openid: ["sub"],
      email: ["email", "email_verified"],
      profile: ["nickname"],
    },
    conformIdTokenClaims: false,
    findAccount: async (_ctx, id) => {
      const claims = accountClaims(config, id);
      if (claims === undefined) return undefined;
      return { accountId: id, claims: async () => ({ ...claims }) };
    },
  };
}

export function createProvider(config: BridgeConfig): Provider {
  const provider = new Provider(config.issuer, buildProviderConfiguration(config));
  // O `Secure` dos cookies vem de `ctx.secure`, que só enxerga `X-Forwarded-Proto`
  // com `proxy` ligado. Ligado sem proxy de verdade, qualquer cliente forjaria o
  // cabeçalho: por isso é variável obrigatória, sem padrão.
  provider.proxy = config.behindProxy;
  return provider;
}
