import Provider from "oidc-provider";
import type { Configuration } from "oidc-provider";
import type { BridgeConfig } from "./config.js";

export interface AccountClaims {
  sub: string;
  nickname: string;
  email: string;
  email_verified: boolean;
}

// ESQUELETO (etapa 1 da fatia 2a): devolve valores errados de propósito.
export function accountClaims(_config: BridgeConfig, _accountId: string): AccountClaims | undefined {
  return undefined;
}

export function buildProviderConfiguration(_config: BridgeConfig): Configuration {
  return {};
}

export function createProvider(config: BridgeConfig): Provider {
  return new Provider(config.issuer, buildProviderConfiguration(config));
}
