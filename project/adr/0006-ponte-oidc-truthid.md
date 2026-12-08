# 0006: Ponte OIDC entre o TruthID e o Forgejo

**Data:** 2026-12-08. **Estado:** PROPOSTO e **BLOQUEADO**. Não implementar. O `security-auditor` leu este ADR (2026-12-08) e achou um problema crítico sem solução dentro do trellis: o relay de QR (seção "Bloqueio"). A ponte toca autenticação (AGENTS.md §4): depois de resolver o bloqueio, o ADR volta ao auditor e ao dono.

## Contexto
O ADR 0004 exige login web com TruthID por uma ponte OIDC, e o 0005 fixa o Forgejo 15 LTS. O TruthID não é provedor OIDC: o SDK é uma biblioteca, e o backend de cada site gera o desafio e verifica a resposta do celular (`truthid/sdk/README.md`, `sdk/typescript/src/client.ts`).

Fatos lidos no código:
- Quem **assina** é o celular, sobre `jsonEncode(_challenge)` (`mobile/lib/screens/approval_screen.dart:190-191`). O SDK só remonta `{type, nonce, issuedAt, origin}` e recupera o endereço (`client.ts:82-98`).
- `verifyAuthResponse()` confere o `nonce` contra o `challenge` recebido, o TTL (30 s por padrão, contra o `issuedAt` do `challenge` recebido) e `isDeviceActive` no RPC, e devolve `valid`, `identityId` e `deviceAddress`. Ele **confia em qualquer `challenge` que o chamador passe** e não confere `origin` contra nada.
- O uso único do nonce **não** é do SDK: é do chamador.
- O SDK pode **lançar exceção** (por exemplo `deviceAddress` ausente em `client.ts:99`, ou erro do RPC em `:104` e `:116`) em vez de devolver `valid:false`.
- `identityId` vem de um contador sequencial (`IdentityRegistry.sol:145`, `id = ++_nextId`): é monotônico, sem reciclagem, **previsível** e enumerável.

Medido (`project/pesquisa/ponte-oidc.md`, run 47980307871, **contra um provedor de teste**, o `mock-oauth2-server`, que injeta os claims no `id_token`): Gitea e Forgejo, com auto-registro, exigem e-mail e nome no token; `sub` numérico funciona; o mesmo `sub` reaproveita a conta mesmo com `nickname` diferente; um `nickname` já usado por outro `sub` não cria conta.

## Bloqueio: relay de QR (achado crítico C1)
O que este ADR dizia antes ("o SDK assina a `origin`, e o celular a mostra; o que protege é o usuário conferi-la") **estava errado**:
- O celular mostra o host do **`callbackUrl`** (`approval_screen.dart:345-349`); o `origin` assinado só aparece quando não há `callbackUrl`, e sem `callbackUrl` o celular nem envia a resposta (`:160`). O `callbackUrl` não entra na mensagem assinada. A página `security.mdx:15` do TruthID afirma que a tela mostra o `origin`; o código não confirma.
- **Cenário:** o atacante abre o login do Forgejo num script, recebe da ponte um desafio real e o serve numa página-isca. A vítima escaneia, o celular mostra o **domínio legítimo da ponte** (é o `callbackUrl`), ela aprova, e o celular responde à ponte com o nonce da interação **do atacante**. A ponte aceita, e o navegador do atacante entra no Forgejo como a vítima. Dali ele cria token de API e chave SSH, e fica.
- **Conferir a origem não protege** contra o relay de um QR legítimo. A ponte sozinha não fecha isto.

**O que fecharia (decisão fora do trellis):** amarrar navegador e celular, por exemplo com um **código de confirmação** mostrado no navegador e conferido no celular ("number matching"), ou prova de proximidade. Isso exige mudar o app do TruthID e vira item no `PENDING.md` do truthid, com decisão do dono. Medidas parciais na ponte, que **reduzem e não eliminam**: `frame-ancestors 'none'`; mostrar o QR só após um gesto do usuário; renovar o QR a cada poucos segundos (cada novo QR invalida o anterior); e mostrar no navegador "isto vai logar você em <forge>".

**Decisão pendente do dono:** (a) mudar o app do TruthID antes da ponte; ou (b) aceitar o risco residual e dizê-lo na ponte. Sem uma das duas, a implementação não começa.

## Decisão (proposta)
Um serviço independente, em TypeScript, que:
1. Embute o provedor OIDC `oidc-provider` 9.16.1 (MIT). O Forgejo é o único cliente, registrado de forma estática.
2. Na interação do login, mostra um QR com o desafio de `createChallenge(origin)`. A ponte guarda o **objeto `AuthChallenge` inteiro, gerado no servidor**, indexado pelo nonce e amarrado ao `uid` da interação.
3. Recebe o `POST` do celular na própria ponte e passa ao `verifyAuthResponse()` **o objeto guardado**, nunca campos vindos do POST. Do POST só se aceitam `approved`, `nonce`, `signature`, `deviceAddress` e `sessionSignature`. Se `valid`, marca "aprovado para o `uid` X com `identityId` Y" em memória, com TTL curto e uso único pelo navegador que tem o cookie da interação.
4. Emite `sub = identityId` (string decimal, nunca `Number`), `nickname = tid-<identityId>`, `email = tid-<identityId>@<domínio sem caixa de correio>`, `email_verified = true`.
5. O Forgejo roda sem modificação, com `ENABLE_AUTO_REGISTRATION=true` e `USERNAME=nickname` (medidos; `preferred_username` é inválido).

**Regras de segurança:**
- **Nonce de uso único:** consultado primeiro (POST sem nonce válido não gera chamada de RPC), removido **antes** de verificar, aceito uma só vez mesmo se a verificação falhar. Quem vê o QR (compartilhamento de tela) pode gastá-lo com um POST inválido: é negação de serviço contra o dono do QR, aceita.
- **Falha fechada, de verdade:** a verificação roda dentro de `try/catch`; **qualquer exceção** (campo ausente, erro de RPC) nega o login. Isto é regra e tem teste, porque o SDK lança.
- **Limites do endpoint do celular:** tamanho máximo do corpo, limite de taxa e teto de interações e nonces em memória.
- **Sessão da ponte:** sessão do `oidc-provider` curta, ou política que exija o QR em toda autorização. Sem isso, um dispositivo revogado continua entrando em silêncio até o fim da sessão, e quem usa um computador compartilhado entra como o usuário anterior. A conferência da revogação "no momento do login" só vale com isto. **Não medido** com o Forgejo real.
- **Claims:** a biblioteca coloca por padrão só o mínimo no `id_token` e serve o resto pelo `userinfo`; configurar e medir que o Forgejo recebe `email` e `nickname` (se não, cai em `link_account`, como no C1 da medição).
- **Chaves:** a ponte **recusa subir** sem a chave de assinatura (nenhuma chave de desenvolvimento gerada sozinha), e sem as chaves dos cookies. Entregues por arquivo ou ambiente, nunca no repo nem em log.
- **Cliente:** `redirect_uri` com correspondência exata; só fluxo de código; segredo do cliente gerado no ambiente.
- **Logs:** só contagens. O `identityId` não é segredo (é sequencial), mas não vai a log por padrão.

## Conta local e admissão no Forgejo (achados I3 e I4)
- Os `identityId` são previsíveis, então `tid-<N>` e `tid-<N>@domínio` são enumeráveis. "Nome único por construção" vale só entre contas OIDC.
- **Squat:** alguém cria localmente `tid-<N futuro>`; quando a pessoa entra, cai em `link_account` e fica sem acesso.
- **Takeover por e-mail:** alguém adiciona o e-mail `tid-<N>@domínio` a uma conta local; com `ACCOUNT_LINKING` em `auto`, ou se a vítima concluir o `link_account`, a identidade dela fica ligada à conta do atacante. Sem caixa de correio real, nada barra por e-mail.
- **Proposta, a medir antes de adotar:** fechar o registro local, `ACCOUNT_LINKING=disabled`, bloquear o domínio sintético para e-mail de conta local, e criar o admin por CLI antes de abrir. Fechar o registro local pode desligar o auto-registro por OIDC: **não medido**.
- **Admissão:** hoje qualquer pessoa que crie uma identidade TruthID cria conta no Forgejo. Falta decidir se é intencional: abrir, ou lista de permitidos ou de bloqueados por `identityId`, e a rotina para bloquear quem já tem sessão, token e chave SSH no Forgejo.

## Passo 0 de dependências (`padrao/dependencias-novas.md`)
Medido em 2026-12-08 (GitHub e registro npm):

| Alternativa | Licença | Atividade | Veredito |
|---|---|---|---|
| **`oidc-provider` 9.16.1** | MIT | releases em 2026-12-07, 12-01, 11-20 e 11-13; ~2,0 milhões de downloads na semana | **adotar com ressalva** |
| Ory Hydra 26.2.0 | Apache-2.0 | última release 2026-03-20 | descartado: serviço e banco à parte, e o login continua num app nosso |
| Dex | Apache-2.0 | ativo | descartado: conector próprio exige compilar versão própria |
| Keycloak | Apache-2.0 | ativo | descartado: pesado, login viraria extensão em Java |
| Código próprio com `jose` | MIT | — | proibido (§4) |

`oidc-provider`: 3 dependências diretas (`koa`, `jose`, `debug`), sem scripts de instalação, 566 KB descompactado, selo "OpenID Certified" no README. Confiança média. **Um só mantenedor no registro npm** (panva, que também escreve o `jose`): a biblioteca fica atrás de um módulo nosso. **Não medido:** árvore transitiva, `npm audit`, issues abertas, avisos do repo (a consulta devolveu 404), certificação no site da OpenID, e o comportamento da biblioteca (sessão, claims, chaves padrão), que o auditor citou de memória.
**Falta avaliar** o pacote `truthid-sdk` do npm: que seja o mesmo código de `client.ts`, e `npm audit`.

## Alternativas descartadas
- Fork do forge (ADR 0004); só autoria de commits (ADR 0004); pedir e-mail ao usuário (contraria "sem e-mail"); `deviceAddress` como `sub` (muda por celular).

## Riscos e limites conhecidos
- **Relay de QR:** ver "Bloqueio". É o risco que decide se a ponte pode existir.
- **Confiança no RPC:** "falha fechada" cobre RPC que cai, **não** RPC que mente. O SDK aceita o que o RPC devolve para `isDeviceActive` e `getDevice`: um RPC malicioso ou com MITM declara ativo o dispositivo de qualquer atacante e escolhe o `identityId`. O RPC é parte da base confiável. Proposta: nó próprio ou provedor contratado com TLS verificado, leitura em bloco finalizado ou com margem, e, se couber, dois RPCs concordando. As duas leituras do SDK não são atômicas e usam `latest`. Provedor não escolhido; que o RPC público seja impróprio para produção **não foi verificado**.
- **Chave de assinatura:** o ADR dizia que quem a tem "entra como qualquer usuário". Isso só vale se o Forgejo valida a assinatura do `id_token`; no fluxo de código ele pode dispensar a validação (OIDC Core §3.1.3.7), e **não verifiquei o que o Forgejo faz**. Custódia, rotação (publicar a nova chave antes de assinar com ela, manter a antiga até os tokens em voo expirarem) e resposta a vazamento **não estão desenhadas**, e a rotação do JWKS pelo Forgejo não foi medida.
- **TTL de 30 s:** o celular cria a sessão on-chain **antes** de responder (`approval_screen.dart:243-293`) e só confere o TTL no toque (`:181`); o SDK confere quando o POST chega. Um bundler lento faz o login negar sem culpa do usuário, e o celular ignora o status HTTP do POST e mostra "concluído" (`:164-170`). Latência **não medida**; o `ttlMs` e a mensagem no navegador dependem dela.
- **Sessões que a ponte não derruba:** sessões, tokens e chaves SSH já criados no Forgejo persistem depois da revogação de um dispositivo.
- **Uma só instância:** nonces, interações e, com o armazenamento padrão, códigos de autorização em memória. Reiniciar derruba logins em andamento. Réplicas ficam fora da v1.
- **Rastro do relay:** cada tentativa deixa uma sessão on-chain criada pelo celular da vítima, visível e revogável no app. Pista de detecção, não defesa.
- **Não medido:** PKCE com o Forgejo, expiração do `id_token`, `ACCOUNT_LINKING`, se o primeiro login OIDC numa instância vazia vira admin, e tudo com o TruthID real e navegador. Os resultados de C5 e C6 da medição vieram do `Location` e da lista de usuários, não do `/user/settings`.

## Consequências
- A ponte guarda o segredo mais sensível do trellis e depende de uma mudança de produto do TruthID (ou de um risco aceito) para o relay de QR.
- O trellis fica com um serviço a operar além do Forgejo (domínio, TLS, chave, RPC). Onde roda e o custo **não foram definidos**.
- A escolha da biblioteca é reversível atrás do módulo da ponte; a troca de `sub` não é (contas já criadas).
- Cada PR da ponte passa pelo `security-auditor`, com testes primeiro e mutações.
- `truthid/project/AUTH_FLOW.md` ainda desenha um "Relay" que não existe mais (o código diz que o WebSocket foi removido). O formato do `origin` (o README passa `req.hostname`, sem esquema) precisa ser padronizado. Ambos são do repo do truthid.
