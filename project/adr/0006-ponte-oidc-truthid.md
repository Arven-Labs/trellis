# 0006: Ponte OIDC entre o TruthID e o Forgejo

**Data:** 2026-12-08. **Estado:** PROPOSTO. O `security-auditor` leu este ADR (2026-12-08) e achou um problema crítico sem solução dentro do trellis: o relay de QR (seção "Relay de QR"). **O dono decidiu em 2026-12-08 aceitar o risco residual só para a prova de conceito (P-03)**, com as condições da seção; o fechamento real fica numa pendência do truthid. Isso destrava só o C1: os achados importantes do auditor (admissão, RPC, chave, sessão, conta local) continuam abertos, e a ponte toca autenticação (AGENTS.md §4), então o ADR volta ao auditor e ao dono antes de qualquer código.

## Contexto
O ADR 0004 exige login web com TruthID por uma ponte OIDC, e o 0005 fixa o Forgejo 15 LTS. O TruthID não é provedor OIDC: o SDK é uma biblioteca, e o backend de cada site gera o desafio e verifica a resposta do celular (`truthid/sdk/README.md`, `sdk/typescript/src/client.ts`).

Fatos lidos no código:
- Quem **assina** é o celular, sobre `jsonEncode(_challenge)` (`mobile/lib/screens/approval_screen.dart:190-191`). O SDK só remonta `{type, nonce, issuedAt, origin}` e recupera o endereço (`client.ts:82-98`).
- `verifyAuthResponse()` confere o `nonce` contra o `challenge` recebido, o TTL (30 s por padrão, contra o `issuedAt` do `challenge` recebido) e `isDeviceActive` no RPC, e devolve `valid`, `identityId` e `deviceAddress`. Ele **confia em qualquer `challenge` que o chamador passe** e não confere `origin` contra nada.
- O uso único do nonce **não** é do SDK: é do chamador.
- O SDK pode **lançar exceção** (por exemplo `deviceAddress` ausente em `client.ts:99`, ou erro do RPC em `:104` e `:116`) em vez de devolver `valid:false`.
- `identityId` vem de um contador sequencial (`IdentityRegistry.sol:145`, `id = ++_nextId`): é monotônico, sem reciclagem, **previsível** e enumerável.

Medido (`project/pesquisa/ponte-oidc.md`, run 47980307871, **contra um provedor de teste**, o `mock-oauth2-server`, que injeta os claims no `id_token`): Gitea e Forgejo, com auto-registro, exigem e-mail e nome no token; `sub` numérico funciona; o mesmo `sub` reaproveita a conta mesmo com `nickname` diferente; um `nickname` já usado por outro `sub` não cria conta.

## Relay de QR (achado crítico C1): risco aceito só para a prova de conceito
O que este ADR dizia antes ("o SDK assina a `origin`, e o celular a mostra; o que protege é o usuário conferi-la") **estava errado**:
- O celular mostra o host do **`callbackUrl`** (`approval_screen.dart:345-349`); o `origin` assinado só aparece quando não há `callbackUrl`, e sem `callbackUrl` o celular nem envia a resposta (`_postResponse` retorna em `:159-160`). O `callbackUrl` não entra na mensagem assinada. A página `security.mdx:15` do TruthID ("Phishing during login approval") afirma que a tela mostra o `origin`; o código não confirma. A mesma página diz que o celular recusa `callbackUrl` sem `https://`, e isso o código confirma (`approval_screen.dart:123`). Além disso, não há checagem de `callbackUrl` entre `_approve` (`:178`) e a criação da sessão on-chain (`:243-293`): sem `callbackUrl` a sessão é criada, nada é enviado e a tela ainda mostra "concluído".
- **Cenário:** o atacante abre o login do Forgejo num script, recebe da ponte um desafio real e o serve numa página-isca. A vítima escaneia, o celular mostra o **domínio legítimo da ponte** (é o `callbackUrl`), ela aprova, e o celular responde à ponte com o nonce da interação **do atacante**. A ponte aceita, e o navegador do atacante entra no Forgejo como a vítima. Dali ele cria token de API e chave SSH, e fica.
- **Conferir a origem não protege** contra o relay de um QR legítimo. A ponte sozinha não fecha isto.

**O que fecharia (decisão fora do trellis):** o relay existe porque a aprovação no celular não está amarrada ao navegador que recebe o login. Só duas coisas amarram:
- **Login no mesmo aparelho:** o `truthid://` abre o app e o resultado volta ao navegador do próprio celular, o único que tem o cookie da interação; o navegador do atacante não recebe nada. Só fecha com três condições (auditor, 2026-12-08, raciocínio sem teste):
  - o vínculo é pelo **cookie da interação** (HttpOnly), nunca por `uid` ou `state` na URL; **não verificado** que o navegador do celular o envia na navegação vinda do app (SameSite, navegador padrão diferente do que iniciou o login);
  - a ponte **desliga o POST direto do celular** (`approval_screen.dart:159-170`) para esse cliente; senão o atacante usa o caminho do QR e nada muda. Isso tira o login pelo computador, o uso normal de um forge, então o ganho real é menor que o texto sugere;
  - o retorno (app para navegador) é por **URL `https` da ponte aberta pelo app** (`url_launcher` e `app_links` estão no `pubspec.yaml:46,51`), nunca por esquema custom. "App Link" no sentido Android (filtro `https` verificado) **não serve**: exigiria `assetlinks.json` e um filtro por domínio de integrador, e um app genérico não os tem. Raciocínio sobre o modelo Android, não executei. **Não está desenhado** como a resposta assinada chega à ponte sem o POST: a saída natural é a assinatura na URL, com exposição em histórico e `Referer`, mitigada só pelo nonce de uso único;
  - a **ida** (navegador para o app) é um risco separado: o `truthid://` tem `autoVerify="false"` e esquema sem host (`AndroidManifest.xml:35-40`), então qualquer app pode registrá-lo, ver o desafio (não é segredo) e exibir uma tela falsa.
  
  **O fluxo não existe no app** (lido): `deep_link_service.dart:52` transforma `truthid://auth` em `action: 'truthid-auth'` (e converte todo parâmetro em `String`, `:50-56`), `deep_link_router.dart:40-43` o despacha para a `ApprovalScreen`, mas ela só lê o desafio como `Map` e responde por POST ao `callbackUrl`; o retorno por deep link existe só em `sign-request` e `sign-message`. Que o dispatch de `auth` hoje lance erro de tipo (String no lugar de `Map`) é **inferência, não executei**. O fechamento é código novo no app.
- **Prova de proximidade** (Bluetooth, como o FIDO "hybrid"): fecha o relay **remoto** e também o computador; um relay físico do Bluetooth ainda passa (de memória, não conferi a especificação). É a mais pesada. O app não tem Bluetooth hoje (`pubspec.yaml`, sem dependência de BLE; o manifest só pede INTERNET, CAMERA e USE_BIOMETRIC).
- **Regra geral:** o relay funciona porque a pessoa é o canal. Qualquer código que passe por ela (do navegador ao celular ou do celular ao navegador, como um número de 6 dígitos) é repassado pela página-isca. Só um canal fora do humano amarra (raciocínio, não provado; os dois que conheço são mesmo aparelho e proximidade). É o mesmo problema do QRLJacking (citado de memória).

**Correção:** a versão anterior deste ADR propunha "number matching" como solução. **Não fecha o C1** (confiança média, raciocínio, sem teste): o atacante repassa o número da sessão dele para a página-isca e a vítima o digita. Ele protege contra aprovação às cegas, não contra relay.

**Decisão do dono (2026-12-08): aceitar o risco residual só para a prova de conceito (P-03).**
- **Medidas parciais na ponte. Quase nenhuma reduz o relay em tempo real** (auditor, raciocínio sem teste):
  - `frame-ancestors 'none'`: higiene contra clickjacking; o relay não usa iframe.
  - QR só após um gesto: um navegador automatizado faz o gesto; só barra QR pré-gerado.
  - QR que renova: o atacante repassa o QR novo; só barra QR estático, e renovar rápido demais derruba login legítimo em voo (TTL de 30 s, `approval_screen.dart:67`, latência não medida).
  - Texto "isto vai logar você em <forge>": quem controla a tela da vítima num relay é o atacante; serve para o dono e os testadores, **ninguém conta com ele como defesa**.
- **O que reduz quem pode ser vítima:** só a **lista de permitidos por `identityId`, aplicada na ponte**. O auto-registro hoje deixa qualquer identidade TruthID criar conta (seção "Conta local e admissão"), então ela é **pré-condição desta aceitação**. Limites: não barra cadastro local nem cliente que não passe pela ponte, e o dono (admin, a vítima mais valiosa) está nela. Isso **não reduz o dano** de um relay contra quem está na lista; o Forgejo 15.0.12 **não pede reautenticação** (lido no código, sem executar): criar token de API pela web (`routers/web/user/setting/access_token.go:223-270`), adicionar chave SSH ou GPG (`keys.go`) e ativar 2FA (`security/2fa.go:186-235`) exigem só a sessão, e não há "sudo mode". O dano de um relay contra quem está na lista é, portanto, **persistência imediata** (token e chave), e a sessão curta não a desfaz. Não li a doc oficial, `ReqBasicOrRevProxyAuth`, `disableTwoFactor` nem o WebAuthn.
- **Higiene de conta local (não é defesa do relay):** registro local fechado (**depende da medição da seção "Conta local e admissão": fechá-lo pode desligar o auto-registro por OIDC; sem ela a pré-condição pode ser inatingível**), admin criado por CLI e sessão curta no Forgejo e na ponte. Tratam squat, takeover e revogação, não o relay.
- **Condição de validade:** o Forgejo da prova de conceito não tem usuário real nem dado que importe, e a ponte guarda só chaves de teste (a chave de assinatura e o segredo do cliente também não podem importar). "Testadores avisados" são pessoas listadas pelo dono, com o aviso registrado por ele no `SESSIONS.md`. Antes de qualquer outro acesso, o risco volta à decisão, **registrada na pendência P-08 do `PENDING.md`, que não fecha junto com a P-06**. O Forgejo não exige reautenticação para token de API nem chave SSH (acima), então o dano do relay não é limitado por ele. **O primeiro usuário que entra numa instância vazia vira admin** (lido: `routers/web/auth/auth.go:586-600`, `CountUsers == 1`, sem distinguir OIDC de formulário, e mesmo com `ADMIN_GROUP` configurado): o admin é criado por CLI **antes** de abrir o login, e isso é parte da pré-condição (não testei).
- **Trava técnica proposta (não implementada):** a ponte recusa subir sem uma variável explícita com valor que cita a pendência e a data da decisão (por exemplo `TRELLIS_POC_RELAY_ACCEPTED=P-08@2026-12-08`, para o log e o README apontarem a P-08 e a aceitação ser revista) e sem a lista de permitidos configurada, para que abrir o forge seja um ato visível. Limite: ela guarda só a ponte; contas locais ou um segundo cliente OIDC abrem o forge sem passar por ela.
- **Dizer o risco na ponte:** o README da ponte afirma que o login por QR não protege contra relay. O texto da tela de login só informa quem usa a ponte legítima (ver acima).
- **Fechamento real:** pendência no truthid para o login no mesmo aparelho (e, depois, proximidade); sem prazo.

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
- **Proposta, a medir antes de adotar:** fechar o registro local, `ACCOUNT_LINKING=disabled`, bloquear o domínio sintético para e-mail de conta local, e criar o admin por CLI antes de abrir. Fechar o registro local **não** desliga o auto-registro por OIDC, pela leitura do código do Forgejo 15.0.12: a criação por OIDC só testa `ALLOW_ONLY_INTERNAL_REGISTRATION` e `ENABLE_AUTO_REGISTRATION` (`routers/web/auth/oauth.go:1076`), e `DISABLE_REGISTRATION` não entra. Combinação sustentada pela leitura: `DISABLE_REGISTRATION=true`, `ENABLE_AUTO_REGISTRATION=true`, `ACCOUNT_LINKING=disabled` e `ALLOW_ONLY_INTERNAL_REGISTRATION=false` (o `true` desliga o OIDC). `ACCOUNT_LINKING=auto` vincula por nome ou e-mail sem pedir senha (`auth.go:523-545`). **Não testei em instância**: continua hipótese até uma medição no CI. `ADMIN_GROUP` e `GROUP_CLAIM_NAME` são campos por fonte de autenticação, não chaves do `app.ini`.
- **Admissão:** hoje qualquer pessoa que crie uma identidade TruthID cria conta no Forgejo. **Para a prova de conceito, decidido:** lista de permitidos por `identityId`, aplicada na ponte (seção "Relay de QR"). **Em aberto, para produção:** abrir, ou lista de permitidos ou de bloqueados, e a rotina para bloquear quem já tem sessão, token e chave SSH no Forgejo.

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
- **Relay de QR:** ver "Relay de QR". Risco aceito só para a prova de conceito; decide se o forge pode abrir a usuários reais.
- **Confiança no RPC:** "falha fechada" cobre RPC que cai, **não** RPC que mente. O SDK aceita o que o RPC devolve para `isDeviceActive` e `getDevice`: um RPC malicioso ou com MITM declara ativo o dispositivo de qualquer atacante e escolhe o `identityId`. O RPC é parte da base confiável. Proposta: nó próprio ou provedor contratado com TLS verificado, leitura em bloco finalizado ou com margem, e, se couber, dois RPCs concordando. As duas leituras do SDK não são atômicas e usam `latest`. Provedor não escolhido; que o RPC público seja impróprio para produção **não foi verificado**.
- **Chave de assinatura:** o ADR dizia que quem a tem "entra como qualquer usuário". Isso só vale se o Forgejo valida a assinatura do `id_token`; no fluxo de código ele pode dispensar a validação (OIDC Core §3.1.3.7), e **não verifiquei o que o Forgejo faz**. Custódia, rotação (publicar a nova chave antes de assinar com ela, manter a antiga até os tokens em voo expirarem) e resposta a vazamento **não estão desenhadas**, e a rotação do JWKS pelo Forgejo não foi medida.
- **TTL de 30 s:** o celular cria a sessão on-chain **antes** de responder (`approval_screen.dart:243-293`) e só confere o TTL no toque (`:181`); o SDK confere quando o POST chega. Um bundler lento faz o login negar sem culpa do usuário, e o celular ignora o status HTTP do POST e mostra "concluído" (`:164-170`). Latência **não medida**; o `ttlMs` e a mensagem no navegador dependem dela.
- **Sessões que a ponte não derruba:** sessões, tokens e chaves SSH já criados no Forgejo persistem depois da revogação de um dispositivo.
- **Uma só instância:** nonces, interações e, com o armazenamento padrão, códigos de autorização em memória. Reiniciar derruba logins em andamento. Réplicas ficam fora da v1.
- **Rastro do relay:** cada tentativa deixa uma sessão on-chain criada pelo celular da vítima, listada e revogável no app (lido: `sessions_screen.dart:121` lista e `:211` revoga). Mas `SessionInfo` (`blockchain_service.dart:12-23`) só tem `hash`, `devicePubKey`, `createdAt` e `isRevoked`, sem site nem origem, e todo login legítimo cria uma sessão igual: o usuário **não distingue** a sessão de um relay. Não detecta o relay por si só.
- **Não medido:** PKCE com o Forgejo, expiração do `id_token`, `ACCOUNT_LINKING` e as opções de registro (só lidos no código, ver "Conta local e admissão"), o primeiro admin (só lido), e tudo com o TruthID real e navegador. Os resultados de C5 e C6 da medição vieram do `Location` e da lista de usuários, não do `/user/settings`.

## Consequências
- A ponte guarda o segredo mais sensível do trellis e, para o relay de QR, depende de um risco aceito agora (prova de conceito) e de uma mudança de produto do TruthID depois.
- O trellis fica com um serviço a operar além do Forgejo (domínio, TLS, chave, RPC). Onde roda e o custo **não foram definidos**.
- A escolha da biblioteca é reversível atrás do módulo da ponte; a troca de `sub` não é (contas já criadas).
- Cada PR da ponte passa pelo `security-auditor`, com testes primeiro e mutações.
- `truthid/project/AUTH_FLOW.md` ainda desenha um "Relay" que não existe mais (o código diz que o WebSocket foi removido). O formato do `origin` (o README passa `req.hostname`, sem esquema) precisa ser padronizado. Ambos são do repo do truthid.
