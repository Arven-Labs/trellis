# 0006: Ponte OIDC entre o TruthID e o Forgejo

**Data:** 2026-12-08. **Estado:** **ACEITO só para a prova de conceito (P-03)**, em 2026-12-08, pelo dono. O `security-auditor` leu este ADR três vezes (0 críticos fora do C1; o relay de QR, seção "Relay de QR", está com o risco aceito só para a PoC e rastreado na P-08). **O dono aprovou em 2026-12-08 as adições do auditor** (seção "Medido no Forgejo 15.0.12 e achados da 3ª auditoria") **e o início da implementação**, em fatias, cada uma com plano próprio, testes primeiro, mutações e `security-auditor` (AGENTS.md §4). A fatia 1 é o núcleo de aprovação, sem rede nem `oidc-provider`. Não é aprovação para produção nem para abrir o forge além do dono e de testadores listados: isso volta à decisão na P-08. Ainda abertos para depois da PoC: admissão em produção, RPC próprio, custódia e rotação reais da chave, onde a ponte roda. O delta do PR #19 (medição e adições) não passou pelo auditor.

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
- **O que reduz quem pode ser vítima:** só a **lista de permitidos por `identityId`, aplicada na ponte**. O auto-registro hoje deixa qualquer identidade TruthID criar conta (seção "Conta local e admissão"), então ela é **pré-condição desta aceitação**. Limites: não barra cadastro local nem cliente que não passe pela ponte, e o dono (admin, a vítima mais valiosa) está nela. Isso **não reduz o dano** de um relay contra quem está na lista; o Forgejo 15.0.12 **não pede reautenticação** (lido no código, sem executar): criar token de API pela web (`routers/web/user/setting/access_token.go:223-270`), adicionar chave SSH ou GPG (`keys.go`) e ativar 2FA (`security/2fa.go:186-235`) exigem só a sessão, e não achei "sudo mode" (só `grep`, sem leitura dos handlers). O dano de um relay contra quem está na lista é, portanto, **persistência imediata** (token e chave), e a sessão curta não a desfaz. Não li a doc oficial, `ReqBasicOrRevProxyAuth`, `disableTwoFactor` nem o WebAuthn.
- **Higiene de conta local (não é defesa do relay):** registro local fechado (**medido: `DISABLE_REGISTRATION=true` não desliga o auto-registro por OIDC**, seção "Medido no Forgejo 15.0.12"), admin criado por CLI e sessão curta no Forgejo e na ponte. Tratam squat, takeover e revogação, não o relay. **`manage_password` desligado fica à parte, porque a senha local contorna a ponte (medido, R1)**.
- **Condição de validade:** o Forgejo da prova de conceito não tem usuário real nem dado que importe, e a ponte guarda só chaves de teste (a chave de assinatura e o segredo do cliente também não podem importar). "Testadores avisados" são pessoas listadas pelo dono, com o aviso registrado por ele no `SESSIONS.md`. Antes de qualquer outro acesso, o risco volta à decisão, **registrada na pendência P-08 do `PENDING.md`, que não fecha junto com a P-06**. O Forgejo não exige reautenticação para token de API nem chave SSH (acima), então o dano do relay não é limitado por ele. **O primeiro usuário que entra numa instância vazia vira admin** (lido: `routers/web/auth/auth.go:586-600`, `CountUsers == 1`, sem distinguir OIDC de formulário, e mesmo com `ADMIN_GROUP` configurado): o admin é criado por CLI **antes** de abrir o login, e isso é parte da pré-condição. **Medido** no CI (M1 e M2): sem admin prévio, o 1º login OIDC vira admin e o 2º não; com admin criado por CLI, o login OIDC nasce sem admin.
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
- **Proposta:** fechar o registro local (`DISABLE_REGISTRATION=true` ou `ALLOW_ONLY_EXTERNAL_REGISTRATION=true`), `ACCOUNT_LINKING=disabled`, e-mail sintético em `.invalid`, e admin por CLI antes de abrir. **Medido no CI** (seção "Medido no Forgejo 15.0.12"): `DISABLE_REGISTRATION=true` e `ALLOW_ONLY_EXTERNAL_REGISTRATION=true` fecham o formulário e deixam o OIDC criar conta; `ALLOW_ONLY_INTERNAL_REGISTRATION=true` desliga o OIDC (o oposto do que se quer); `ACCOUNT_LINKING=disabled` recusou a vinculação com conta local de mesmo nome e e-mail. Código lido: `routers/web/auth/oauth.go:1076` e `auth.go:523-545`. `ADMIN_GROUP` e `GROUP_CLAIM_NAME` são campos por fonte de autenticação, não chaves do `app.ini`.
- **Senha local numa conta OIDC (I1 do auditor, medido):** a conta criada por OIDC define senha em `/user/settings/account` sem `old_password` e entra por Basic auth sem passar pela ponte. `EXTERNAL_USER_DISABLE_FEATURES=manage_password` fecha: o POST deu 404 e a Basic auth 401. Pré-condição da P-08.
- **Admissão:** hoje qualquer pessoa que crie uma identidade TruthID cria conta no Forgejo. **Para a prova de conceito, decidido:** lista de permitidos por `identityId`, aplicada na ponte (seção "Relay de QR"). **Em aberto, para produção:** abrir, ou lista de permitidos ou de bloqueados, e a rotina para bloquear quem já tem sessão, token e chave SSH no Forgejo.

## Medido no Forgejo 15.0.12 (CI) e achados da 3ª auditoria (2026-12-08)
**Condição do ambiente (vale para toda linha da tabela):** provedor OIDC de teste (`mock-oauth2-server` 7.0.2) que injeta os claims pedidos, SQLite, HTTP local, `curl` no lugar de navegador. Mede o Forgejo com essa configuração, não o TruthID nem a ponte. Nenhum aviso de configuração (`[W]`, `warn`, `not valid`) em nenhum cenário. Workflow em `project/pesquisa/medicao/medicao-forgejo-registro.yml`, relatório em `project/pesquisa/forgejo-registro.md`, runs `48081863162` (6c56a41), `48083269904` (966b49c) e `48083823178` (dfc46b5).

| Cenário | Resultado medido |
|---|---|
| M1 padrão, sem admin por CLI | o 1º login OIDC **vira admin**; o 2º não |
| M2 admin criado por CLI antes | o login OIDC cria conta **sem admin** (`login_name` = o `sub`) |
| M3 `DISABLE_REGISTRATION=true` | o OIDC **ainda cria conta**; o formulário local mostra "Registration is disabled" |
| M4 `ALLOW_ONLY_INTERNAL_REGISTRATION=true` | o OIDC **não cria conta** (vai a `/user/link_account`) |
| M5 `--admin-group admins`, usuário em `["users"]`, instância vazia | vira admin **mesmo fora do grupo**; o callback deu HTTP 500 (causa não diagnosticada) |
| M6 `ACCOUNT_LINKING=disabled`, conta local de mesmo nome e e-mail | login recusado (HTTP 500 no callback), nenhuma conta nova, sem sessão |
| M6 `ACCOUNT_LINKING=auto` | sessão aberta e nenhuma conta nova; **dono da sessão não lido** (parcial) |
| R1 padrão | conta OIDC **define senha sem `old_password`** e a Basic auth com ela dá HTTP 200 como `tid-8010` |
| R1 `EXTERNAL_USER_DISABLE_FEATURES=manage_password` | POST de senha **404**, Basic auth **401** |
| R3 `ALLOW_ONLY_EXTERNAL_REGISTRATION=true` | o OIDC cria conta; o formulário local fecha |
| M7, R2, R4 | **não medidos** (formulário de token montado por script; o segredo do TOTP não sai em texto) |

O R1 também mostrou que o POST de conta **funcionou sem o campo `_csrf`** (não achei o token em nenhuma página; o mecanismo de CSRF do Forgejo 15 não foi investigado). Não afeta a ponte, mas explica por que o `curl` basta para esses testes.

**Achados do auditor a aplicar antes do primeiro commit de código** (todos leitura de código, nada executado; o I1 foi medido acima):
- **Configuração obrigatória do `oidc-provider` 9.16.1, com teste** (`lib/helpers/defaults.js`, lido): `features.devInteractions` vem **ligado** (aceita qualquer usuário e senha), e deve ser desligado, com teste de que as rotas dev dão 404; `jwks` indefinido usa uma chave de desenvolvimento embutida, então "recusa subir sem chave" precisa de teste; `Session` e `Grant` duram **14 dias** e `Interaction` 1 hora por padrão, então "sessão curta" exige `ttl.Session` e `ttl.Interaction` curtos ou política que sempre peça interação (valores a decidir); o consent exige criar o `Grant` ou implementar `loadExistingGrant`; `grant_types` só `authorization_code`; cookies com `secure` e o proxy explícitos (a semântica do `proxy` é de memória).
- **Laço navegador↔ponte:** o `uid` do fim vem **só do cookie** da interação (`provider.js:442-465` resolve pela cookie `_interaction`, não pela URL), com teste "cookie da interação A com marca de B nega"; os endpoints de consulta e finalização moram sob `/interaction/<uid>/...` (o cookie tem esse `path`); a lista de permitidos se aplica no POST, antes de marcar aprovado, e de novo no fim, com lista vazia negando tudo e comparação por string decimal canônica; um desafio ativo por interação (renovar o QR apaga o nonce anterior); remoção do nonce **síncrona**, antes do primeiro `await`, com teste de dois POSTs simultâneos; validar tipos antes do SDK (`approved === true`, strings com formato; o SDK trata `approved` por veracidade, `client.ts:65`, e lança com `deviceAddress` que não é string, `:99`); o endpoint do celular ignora cookies, não emite CORS e exige `Content-Type: application/json`, com resposta uniforme; `origin` e `callbackUrl` vêm da configuração, nunca do Host da requisição (o README do SDK usa `req.hostname`).
- **Rede (I4):** `sub = identityId` não carrega a rede (`IdentityRegistry.sol:145`, `client.ts:33,44`): fixar `network` e `rpcUrl` na configuração, com teste, e dizer que **o Forgejo da PoC é descartável e não migra para mainnet**. RPC único e testnet: risco aceito na PoC.
- **Sugestões:** e-mail sintético em `.invalid` (RFC 2606), nunca domínio real com catch-all; conta admin local **não vinculada** a identidade TruthID na PoC (cuidado: `oauth.go:1054-1062` vincula uma identidade OIDC desconhecida à conta logada no navegador, independente de `ACCOUNT_LINKING`); `REGISTER_EMAIL_CONFIRM=false` explícito (com `true` o usuário OIDC nasce inativo); a ponte não emite `groups`, `preferred_username` nem `picture`; o `userinfo` é obrigatório (o `goth` faz merge e exige o mesmo `sub`); 2FA local barra o login OIDC de quem o ativou (`oauth.go:1316-1323`, lido, **não medido**: R2 falhou), o que é mitigação barata para testadores, com a janela de quem ainda não ativou; sob `ACCOUNT_LINKING=disabled` o squat vira negação de serviço, não takeover (`auth.go:520-560`, lido; coerente com o M6).
- **Correções de texto:** "não há sudo mode" é "não achei" (só `grep`); a parte GPG de "sem reautenticação" não foi lida.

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
- **Chave de assinatura:** o ADR dizia que quem a tem "entra como qualquer usuário". Pela leitura do auditor (2026-12-08, `markbates/goth` v1.82.0, `go.mod:75` do Forgejo, sem `replace`), o provedor `openidConnect` do Forgejo **só decodifica o payload do `id_token`**, valida `aud`, `iss` e `exp`, e **não verifica a assinatura nem lê o JWKS** (no fluxo de código isso é permitido, OIDC Core §3.1.3.7). Logo a rotação do JWKS pelo Forgejo não é questão, e o vazamento da chave sozinho não forja login no Forgejo: protegem o canal TLS do endpoint de token, o segredo do cliente e a integridade da ponte. Limite: li a rota do callback, não todas as etapas do Forgejo 15. Para a PoC basta chave de teste fora do repo e do log, e a recusa de subir sem chave (com teste). Custódia e rotação reais ficam para um segundo cliente OIDC ou produção.
- **TTL de 30 s:** o celular cria a sessão on-chain **antes** de responder (`approval_screen.dart:243-293`) e só confere o TTL no toque (`:181`); o SDK confere quando o POST chega. Um bundler lento faz o login negar sem culpa do usuário, e o celular ignora o status HTTP do POST e mostra "concluído" (`:164-170`). Latência **não medida**; o `ttlMs` e a mensagem no navegador dependem dela.
- **Sessões que a ponte não derruba:** sessões, tokens e chaves SSH já criados no Forgejo persistem depois da revogação de um dispositivo.
- **Uma só instância:** nonces, interações e, com o armazenamento padrão, códigos de autorização em memória. Reiniciar derruba logins em andamento. Réplicas ficam fora da v1.
- **Rastro do relay:** cada tentativa deixa uma sessão on-chain criada pelo celular da vítima, listada e revogável no app (lido: `sessions_screen.dart:121` lista e `:211` revoga). Mas `SessionInfo` (`blockchain_service.dart:12-23`) só tem `hash`, `devicePubKey`, `createdAt` e `isRevoked`, sem site nem origem, e todo login legítimo cria uma sessão igual: o usuário **não distingue** a sessão de um relay. Não detecta o relay por si só.
- **Não medido:** PKCE com o Forgejo, expiração do `id_token`, `ACCOUNT_LINKING=auto` (só "logou e não criou conta nova"; o dono da sessão não foi lido), a criação de token de API só com a sessão (M7 e R4 não conseguiram o formulário), o 2FA local barrar o login OIDC (R2 não gerou o código TOTP), a causa do HTTP 500 no callback dos cenários M5 e M6 `disabled`, e tudo com o TruthID real e navegador. Os resultados de C5 e C6 da medição vieram do `Location` e da lista de usuários, não do `/user/settings`.

## Fatia 2a (config e provedor `oidc-provider` 9.16.1): medido e limites (2026-12-08)

Entregue no PR #73 (`bridge/src/config.ts`, `bridge/src/provider.ts`). **A ponte ainda não roda**: faltam as rotas de interação, o endpoint do celular e o servidor (fatia 2b).

- **Decisões do dono**: sem SDK nesta fatia (fica para a 3); sessão sempre exige QR (a política `interactions` é da 2b); `redirect_uri` http só em `localhost` e `127.0.0.1`; PKCE não exigido por ora; `TRELLIS_BEHIND_PROXY` obrigatória (sem padrão), e issuer https com `false` não sobe; desligados `devInteractions`, dPoP, PAR, resource indicators e logout do RP, com `scopes: ["openid"]`.
- **Medido no CI (não era o previsto)**: o `location` do authorize é relativo (`/interaction/<uid>`); `response_type=id_token` volta 303 para a `redirect_uri` com `#error=invalid_request`; sem `offline_access`, `grant_type=refresh_token` dá 400 `unsupported_grant_type`; o cookie `_interaction` só ganha `Secure` com proxy ligado e `X-Forwarded-Proto: https`.
- **URLs em forma canônica estrita**: o texto cru é conferido por regex e depois contra o `new URL`. **Limite**: a conferência final depende da versão do parser do Node (`/^` é reescrito no Node 26, não no 22 do CI; `engines` diz `>=22`), e o percent-encoding não é normalizado (duas grafias do mesmo caminho valem).
- **`BridgeConfig` redigido só em `JSON.stringify` e `util.inspect`**: spread, `Object.keys` e `structuredClone` ainda expõem os campos (limite fixado em teste).
- **`provider.proxy` é booleano**, sem lista de proxies confiáveis: com `true`, quem alcança a ponte direto forja `X-Forwarded-Proto`. A variável é obrigatória por isso.
- **Não medido** (~~PKCE, `offline_access`, logout e o fluxo com o Forgejo real~~: PKCE, logout e o fluxo foram medidos na 3b e 3b-2; `offline_access` já era coberto por teste, ver a linha S3 da 3b); o teto de 78 dígitos do `identityId` (2b). As rotas dev 404 têm teste marcado como temporário até a 2b reescrevê-lo.
- **Relay de QR**: esta fatia não o reduz (P-08).

## Fatia 2b-1 (taxa, prazo do verificador, endpoint do celular): limites (2026-12-08)

Entregue no PR #110 (`bridge/src/rate-limit.ts`, `phone-endpoint.ts`, `phone-post.ts`, `allowlist.ts`). **A ponte ainda não roda**: falta o servidor HTTP (2b-2).

- **Limite de taxa global, janela fixa** (decisão do dono): um flood de `max` requisições barra também o celular legítimo até o fim da janela. É o custo aceito na PoC, com lista de testadores. Sem chave de IP e sem confiar em cabeçalho de proxy.
- **O nonce é gasto antes do RPC**: quem vê o QR (e portanto o nonce) pode queimá-lo com um POST bem formado e assinatura inválida, e o mesmo vale para prazo estourado ou erro de RPC. É a regra de uso único, já aceita acima.
- **Prazo do verificador**: `Promise.race`; o RPC **não é cancelado** (falta `AbortSignal` no `Verifier`, fatia 3), só a resposta é descartada. `verifyTimeoutMs` deve ficar bem abaixo do TTL do desafio (30 s), porque o desafio não é reconferido depois do `await`.
- **Relógio**: `RateLimiter`, store e board usam `now()` injetado; com `Date.now` e um salto de NTP para trás, o limite pode ficar preso. A fiação deve usar um relógio monotônico.
- **Resposta perdida**: se o cliente fechar a conexão durante o RPC, o login pode ser aprovado sem o celular receber o 200 (comportamento do Node).
- **Teto uint256**: só a carga da allowlist recusa entrada acima de 2^256-1; `accountClaims` não ganha teto próprio (a allowlist já nega o que não cabe).
- **Não medido**: `node:http` no Node 22 (o revisor mediu no 26), `requestTimeout`/`maxConnections` (2b-2), os valores reais de corpo (8 KiB) e taxa (30/min), que são palpite.

## Fatia 2b-2a (limites no config, relógio, `peek`/`has`, policy do QR): limites (2026-12-09)

Entregue no PR #129 (`bridge/src/config.ts`, `clock.ts`, `limits.ts`, `challenge-store.ts`, `approval-board.ts`, `provider.ts`). **A ponte ainda não roda**: falta o servidor, as rotas de interação e o `Grant` (2b-2b).

- **Cinco variáveis obrigatórias, sem padrão**: `TRELLIS_PHONE_RATE_MAX`, `TRELLIS_PHONE_RATE_WINDOW_MS`, `TRELLIS_PHONE_BODY_MAX_BYTES` (teto 65.536), `TRELLIS_VERIFY_TIMEOUT_MS` e `TRELLIS_READ_TIMEOUT_MS` (tetos próprios de 60 s, também aplicados em `createPhoneHandler` e `handlePhonePost`). **Sem piso**: `BODY_MAX_BYTES=1` ou `VERIFY_TIMEOUT_MS=1` sobem e negam todo login (o corpo válido tem ~426 bytes). Decisão do dono pendente. Taxa 100.000 com janela de 1 ms equivale a "sem limite" e não é recusada.
- **Regras cruzadas**: `verifyTimeoutMs < challengeTtlMs` e `readTimeoutMs <= challengeTtlMs`. **Elas não impedem aprovar depois do vencimento**: o `take` confere a expiração antes do `await` do verificador e nada reconfere depois, então a janela efetiva é TTL + `verifyTimeoutMs` (achado 2 do auditor). Quem escreve o valor é o operador; o SDK também só confere `issuedAt` antes do RPC.
- **Relógio monotônico** (`performance.now()`), ainda **não ligado** a limitador, store e board (a fiação é da 2b-2b). No Linux ele não conta o tempo de suspensão (conhecimento geral, não verificado no Node): numa VM pausada os TTLs esticam.
- **`peek` devolve cópia; `has` não gasta**. Ambos só são seguros se o `uid` vier do cookie da interação (`interactionDetails`), nunca da URL: **a 2b-2b tem de provar isso**, porque `peek` revela o nonce do QR e `has` o estado da aprovação.
- **Policy `always_qr`** (`!ctx.oidc.result?.login`, mesma veracidade do `resume`): provada só como função e pela configuração montada (`buildProviderConfiguration`), **não por HTTP com sessão real**. Lido no tarball, não executado: o `resume` define `result` a partir da interação gravada no servidor. **Laço login→consent**: se o `finish` da 2b-2b perder `result.login` (por exemplo com `mergeWithLastSubmission: false` na 2ª interação), `always_qr` pede o QR de novo e o ciclo não termina; a 2b-2b precisa de teste ponta a ponta `/auth` → login → consent → `code`. `login: {}` truthy passa a policy como no `resume`: o `finish` só pode gravar `login` com `accountId` real. Troca de conta com sessão viva (`end_session_confirm` com `rpInitiatedLogout` desligado): **lido, não medido**.
- **Se uma versão futura do `oidc-provider` renomear o prompt `login`**, o `?.` não adiciona a checagem em silêncio; o teste de ordem das razões contra `interactionPolicy.base()` o pega no CI.

## Fatia 2b-2b (servidor, rotas de interação, `Grant`, fluxo ponta a ponta): medido e limites (2026-12-09)

Entregue no PR #144 (`bridge/src/server.ts`, `interaction.ts`, `config.ts`). **A ponte roda com SDK e QR injetados; ainda sem Forgejo real nem SDK real (fatia 3).**

- **O `uid` vale só do cookie `_interaction`** (`interactionDetails`); o da URL só confere e é checado antes do `consume`. Toda recusa é a mesma: 400, "Pedido inválido.", sem `Location`. Na recusa do `finish` o corpo traz um link "Voltar ao login" para `/interaction/<uid da URL>` (decisão 1A); a tela "Continuar" não recarrega.
- **Limite do link**: ele só leva ao QR enquanto a interação do provedor existir (aprovação expirada, por exemplo). Depois da retomada ao `code` a interação foi destruída e o link cai na recusa em texto puro; quem chega aí reinicia o login pelo botão do Forgejo. Provado por teste.
- **Medido no CI, só no servidor**: o `finish` com o cookie termina; o `Grant` com `consent` no mesmo resultado evita a 2ª interação; `always_qr` volta ao QR com sessão viva; a 2ª identidade da lista com a sessão da primeira viva termina com o `sub` dela (o provedor devolve um formulário auto-enviado para `/session/end/confirm`). ~~**Premissa não medida: o que um navegador envia sob `SameSite=lax`**~~ (medido no Chrome 158 na Sessão 9, ver "Fatia 3b-2"); o jar do teste reenvia todo cookie.
- **Escopo fora de `openid email profile` é descartado** (o plano dizia "recusado"; decisão do dono). O provedor já o remove antes de `details.params`, então o filtro da ponte é defesa em profundidade e não tem teste que o isole (mutação M6, equivalente, confirmada por `workflow_dispatch`). Sem `openid` o `finish` nega.
- **CSP sem `form-action`**: o `finish` termina em 303 para o `redirect_uri` do cliente (outro site), e o Chrome aplicaria `form-action 'self'` também ao redirecionamento (~~premissa minha, não medida~~: **confirmada no Chrome 158**, ver "Fatia 3b-2"). Alternativa: `form-action 'self' <origem do redirect_uri>` (**não testada**).
- **LRU de 1.000 entradas**: o adaptador em memória do `oidc-provider` guarda Interaction, Session, Grant e Code juntos; `/auth` não tem limite de taxa, então 1.000 autorizações expulsam logins legítimos, bem antes do `MAX_PENDING = 10_000` (palpite). Fora da PoC: adaptador próprio ou limite por IP no proxy.
- **`finish` sem token CSRF**: não explorável hoje porque o cookie é `SameSite=lax` e o POST exige o cookie; defesa extra opcional: recusar `Sec-Fetch-Site` diferente de `same-origin`. O corpo do POST não é lido no `finish` (B4, risco baixo).
- **Limites HTTP** (`TRELLIS_HTTP_HEADERS_TIMEOUT_MS`, `TRELLIS_HTTP_REQUEST_TIMEOUT_MS` teto 300 s, `TRELLIS_HTTP_MAX_CONNECTIONS`): obrigatórios, sem padrão; regras `headers <= request` e `read <= request`, depois das regras do TTL.

## Fatia 3, etapa 0: SDK real medido; 3a bloqueada (2026-12-09)

Medido na Sessão 9, só leitura, tarball em pasta temporária fora do repo. **Condição:** instalação isolada com `--ignore-scripts`; mede o `truthid-sdk` publicado, não o fluxo da ponte.

| Fato | Medido |
|---|---|
| Versão no npm | `0.2.1` é a `latest` (`0.1.0`, `0.2.0`, `0.2.1`); integrity `sha512-qM2Rk01QrZ6Wa3A0zqP2zc1Ytl+7usvAgUQ98Hvvjtgl5FY+rW4KYLzusu2oaLPC3NIfGGU2b0Nzp4euxAr9WQ==`; MIT. O fonte do truthid está em `0.3.0`, **não publicado** |
| `verifyAuthResponse` | mesma lógica nas duas (rejeitado, TTL, nonce, assinatura, `isDeviceActive`, `getDevice`): `dist/client.js` do tarball lido contra `sdk/typescript/src/client.ts` |
| Dependência `viem` | 0.2.1: `^1.21.4`; fonte 0.3.0: `^2.58.10` |
| `npm audit` do 0.2.1 | **3 altas**, todas pelo `viem` 1.x → `ws` (GHSA-3h5v-q93c-6h6q, DoS por muitos cabeçalhos HTTP; GHSA-58qx-3vcg-4xpx, memória não inicializada). 11 pacotes, nenhum script de instalação |
| `AbortSignal` | nem o 0.2.1 nem o fonte aceitam `signal` em `verifyAuthResponse` |

**Não medido:** se o `ws` vulnerável é alcançável pelo `http(rpcUrl)` do `viem` 1.x; o `truthid-sdk` 0.3.0 (audit, árvore); `qrcode` 1.5.4 (candidato a QR: MIT, 135 KB, só medi licença e tamanho; saúde e transitivas não).

**Decisões do dono (2026-12-09):** (1) a fatia 3a (SDK real, QR, ponto de entrada, trava `TRELLIS_POC_RELAY_ACCEPTED`) **espera a publicação do `truthid-sdk` 0.3.x** com `viem` 2.x e `npm audit` limpo; ao sair, a etapa 0 se repete sobre o tarball novo. (2) O `AbortSignal` no `Verifier` **sai da fatia 3**: o corte do RPC continua sendo o `Promise.race` com `verifyTimeoutMs` (só a resposta tardia é descartada, o RPC segue rodando; `phoneRateMax` limita o dano). Fica como limite aberto. **Em aberto:** se a 3b (Forgejo real no CI) segue antes, com SDK e QR injetados; então o login medido não exercita o TruthID real.

## Fatia 3b: ponte real contra Forgejo 15.0.12 real, medido (2026-12-09)

**Condição do ambiente (vale para toda linha):** verificador FALSO que aprova (sem TruthID e sem RPC), QR falso (só o nonce), `fetch` no lugar de navegador (o jar reenvia todo cookie do host e **não aplica `Path`, `SameSite`, `Secure` nem CSP**), SQLite, HTTP local sem proxy (`TRELLIS_BEHIND_PROXY=false`), rede do host, `ACCOUNT_LINKING=disabled`, `REGISTER_EMAIL_CONFIRM=false`, `EXTERNAL_USER_DISABLE_FEATURES=manage_password`, admin criado por CLI antes. Mede a ponte e o Forgejo com essa configuração, **não o TruthID, o relay C1 nem o Chrome**. PR de medição #169 (descartável, fechado), run `48308032739` (head `f6c2349`, a rodada que vale), código e workflow em `project/pesquisa/medicao/`. Antes dos resultados li os avisos: nenhum `[W]`, `warn`, `not valid` nem `fallback` no Forgejo; a ponte só imprimiu os avisos já conhecidos do `oidc-provider` (adaptador em memória, `ttl` padrão). A 1ª rodada (`48307711449`, head `54c35ee`) reprovou S1, S4 e S6 por defeito do meu roteiro (a API do Forgejo não aceitou o cookie de sessão e o driver não leu o usuário); o protocolo já passava (`callback` 303, `/user/settings` 200). O roteiro passou a ler o usuário do HTML de `/user/settings`.

| Cenário | Medido |
|---|---|
| S1 login de 8010 | `/user/oauth2/trellis` do Forgejo → `/auth` → `/interaction/<uid>` → `/phone` 200 → `finish` 303 → `code` → callback 303 `/`, `/user/settings` 200. Conta `tid-8010`, `login_name` `8010`, e-mail `tid-8010@truthid.invalid`, **não admin** |
| S2 PKCE | o Forgejo 15.0.12 **não enviou** `code_challenge` nem `code_challenge_method` no `/auth`; o login terminou assim. **PKCE segue "não exigido por ora"**: ligar a exigência na ponte quebraria o login do Forgejo medido |
| S3 `offline_access` | o Forgejo pediu só `scope=openid email profile`. Sonda direta com `openid offline_access`: o `/auth` **não recusou** (303 para a interação, o escopo é ignorado por `scopes: ["openid"]`); ~~**não medi** se algum refresh token sai, porque a sonda parou na interação~~ **errado, era medido desde o #144 (Sessão 8)**: `flow-e2e.test.ts:41` e `:55-67` (com `scope=openid email offline_access foo`) e `provider-http.test.ts:79-88` e `:126-150` mostram que o `/token` **não traz `refresh_token`**, o `Grant` recebe só `openid email`, a discovery não anuncia `offline_access` e `grant_type=refresh_token` é recusado (400 `unsupported_grant_type`, linha da 2a). **Condição:** verificador falso, `fetch` sem navegador; o `/token` é o do `oidc-provider` real, e o Forgejo medido nem pede `offline_access`. Eu não fiz o `grep` dos testes antes de escrever "não medi" |
| S4 logout | `POST /user/logout` no Forgejo (sem CSRF, 200) encerra a sessão dele (`/user/settings` volta 303). A sessão da ponte continua viva, e o novo login **pediu o QR de novo** (`always_qr`) e fechou com `tid-8010` |
| S5 controle negativo (9999, fora da lista) | `/phone` 400, `finish` 400 sem `Location`, **nenhuma conta criada**; a negação é da ponte, o verificador falso aprovou |
| S6 8011 com a sessão da ponte viva (8010) | o provedor devolveu o formulário de `/session/end/confirm`, o driver o enviou (o que o navegador faria), terminou no callback e a sessão do Forgejo é `tid-8011` |

**Não medido (continua aberto):** ~~`SameSite`, `Path` e CSP `form-action` num navegador real~~ (medidos na 3b-2, abaixo; ~~`Path` não foi isolado~~ medido na 3b-4); o S6 num navegador (o formulário `formPost` de `/session/end/confirm`); o relay C1; o TruthID real; ~~se o logout sem CSRF (S4) vale também num navegador~~ (medido abaixo, com ressalva); ~~e se um refresh token sai com `offline_access` (S3)~~ (já era medido: ver a linha S3).

## Fatia 3b-2: a mesma ponte num Chrome real, medido (2026-12-09)

**Condição do ambiente (vale para toda linha):** Chrome estável do runner, **158.0.8127.88**, headless, dirigido por `playwright-core` 1.65.2 (só na branch descartável; `npm audit` 0, sem dependências nem script de instalação); ponte em `http://127.0.0.1` e Forgejo 15.0.12 em `http://localhost` (hosts diferentes, sites diferentes); HTTP local sem proxy; verificador e QR FALSOS. **Não mede** o TruthID, o relay C1, HTTPS (`Secure`), proxy, Firefox nem Safari. PR de medição #171 (fechado), run `48310287505` (head `85a122f`, vale); código em `project/pesquisa/medicao/`. Sem aviso de configuração no log do Forgejo. A 1ª rodada (`48309877521`, head `f90d49a`) reprovou N3, N4 e N5 por defeito do roteiro: `page.goto` é navegação digitada (o Chrome não aplica `SameSite` a ela; o cookie `strict` foi enviado), `page.goto` correu contra navegações do Forgejo, e o `fetch` do N5 foi barrado pela CSP da própria tela de login (`default-src 'none'`).

| Cenário | Medido |
|---|---|
| N1 login pelo clique no link do Forgejo, CSP atual | **fechou**: logado como `tid-8010`, 0 violações de CSP. Os cookies da ponte: `_session` e `_session.sig` `SameSite=Lax`, `HttpOnly`, `Path=/` |
| N3 `SameSite`, com sondas `lax` e `strict` no host da ponte | no 1º salto `localhost → 127.0.0.1` (`GET /auth`, clique) o Chrome enviou **só `sonda_lax`**: aplicou a regra entre os dois hosts (o controle `strict` ficou de fora). O `GET /interaction/<uid>` seguinte (ainda a cadeia cross-site) levou `_interaction` e `_interaction.sig` (cookies `lax`, enviados em navegação de topo `GET`). O `POST /interaction/<uid>/finish` e o `GET /auth/<uid>` (do próprio site) levaram `_interaction` e `_interaction_resume`, e o `code` voltou ao `localhost`: o login fechou |
| N2 controle: a mesma ponte com `form-action 'self'` acrescentado à CSP | **o login NÃO fechou**: o Chrome bloqueou ("Sending form data to … violates … `form-action 'self'`. The request has been blocked."), o `GET /auth/<uid>` terminou em `ERR_ABORTED` e o navegador ficou na tela da ponte. A decisão **CSP sem `form-action`** está provada necessária (premissa confirmada). `form-action 'self' <origem do Forgejo>` **não foi testada** |
| N4 logout | o `POST /user/logout` **sem token** (não há cookie com `csrf` no nome; enviado com os cookies do navegador pelo contexto de requisições) deu 200 e **a sessão do Forgejo acabou** (`/user/settings` deixou de dar 200). **Ressalva:** não é um ataque cross-site (a requisição saiu do contexto do Playwright, não de outra página); se uma página de outro site conseguiria provocá-lo depende do `SameSite` do cookie de sessão do Forgejo, ~~que **não medi**~~ (medido na 3b-3, abaixo). ~~**Não medido:** o clique no controle de logout da página e o novo login depois do logout no Chrome~~ (medidos na 3b-3; o relogin deu `page.goto` timeout de 30 s nesta rodada, causa não diagnosticada, e não se repetiu na 3b-3) |
| N5 9999 (fora da lista), controle negativo | `/phone` 400, nenhum botão "Continuar" (0), `finish` com o cookie do navegador 400 sem `Location`, nenhuma conta nasce |

**Limites:** um só navegador e versão; navegador sem extensão, headless; `localhost` e `127.0.0.1` como "sites diferentes" (o `url()` só aceita http nesses dois), o que não reproduz um domínio público sob HTTPS; ~~o item `Path` do cookie não foi isolado~~ (medido na 3b-4).

## Fatia 3b-3: o logout no Chrome real, medido (2026-12-09)

**Condição do ambiente (vale para toda linha):** Chrome estável do runner **158.0.8127.88**, headless, `playwright-core` 1.65.2 (só na branch descartável); ponte em `http://127.0.0.1:4000`, Forgejo 15.0.12 em `http://localhost:3000`, "outro site" em `http://127.0.0.1:4002` (uma página servida pelo próprio driver); HTTP local sem proxy (cookies sem `Secure`); verificador e QR FALSOS. **Não mede** HTTPS (`Secure`), domínio público, o TruthID, o relay C1, Firefox nem Safari. PR de medição #174 (fechado), run `48313694708` (head `c261375`, 1ª e única rodada; sem aviso de configuração no log do Forgejo); código em `project/pesquisa/medicao/`.

| Cenário | Medido |
|---|---|
| L1 cookies do Forgejo | `session`: `SameSite=Lax`, `HttpOnly`, sem `Secure`, `Path=/`; `lang`: `Lax`, `HttpOnly`. Login pelo clique fechou como `tid-8010` |
| L2 logout provocado por outra página, POST | uma página em `127.0.0.1:4002` enviou `POST` a `localhost:3000/user/logout` (a aba terminou em `/user/logout`: o POST chegou). **A sessão do Forgejo continuou viva.** **Controle positivo:** o mesmo POST feito de uma página do próprio Forgejo encerrou a sessão. Logo, o POST cross-site não levou o cookie `Lax` e foi isso que o barrou; o Forgejo **não** o barra por outra defesa que eu tenha visto (o N4 mostrou que o endpoint aceita POST sem token) |
| L2b navegação de topo `GET /user/logout` vinda de outra página | a sessão continuou viva |
| L3 controle de logout da página | há 1 elemento com `data-url=/user/logout` (tratado por JavaScript). O clique normal não é possível com o menu fechado, então o driver usou **`dispatchEvent("click")`, que não é o clique do usuário**; a sessão acabou. Se o JavaScript do Forgejo envia token CSRF nesse caminho **não li nem medi** |
| L4 novo login depois do logout | **fechou no Chrome**, duas vezes (depois do POST e depois do controle da página): a tela do QR apareceu com um nonce (apesar de a sessão da ponte estar viva: `always_qr`), `/phone` 200, "Continuar", de volta ao Forgejo como `tid-8010`. O timeout de 30 s da 3b-2 **não se repetiu**; passei a esperar `domcontentloaded` e a rotular cada passo. A causa do timeout antigo não foi diagnosticada (hipótese não provada: a página do Forgejo manteve conexão aberta, como o `sharedworker` com `ERR_ABORTED` visto na 3b-2) |

**Limites:** a proteção medida é a do `SameSite=Lax` do cookie de sessão, e só em HTTP local entre `localhost` e `127.0.0.1`; sob HTTPS e domínio real o resultado deve ser igual para `Lax`, mas **não medi**. Se um dia o Forgejo (ou um proxy) marcar o cookie `SameSite=None`, o POST de outra página encerraria a sessão (o endpoint aceita POST sem token). É propriedade do Forgejo, não da ponte; entra como pré-condição da P-08.

## Fatia 3b-4: o `Path` dos cookies da ponte num Chrome real, medido (2026-12-09)

**Condição do ambiente (vale para toda linha):** **sem Forgejo** (o cliente OIDC é o driver, `redirect_uri` `http://127.0.0.1:4002/cb`); Chrome estável do runner **158.0.8127.88**, headless, `playwright-core` 1.65.2 (só na branch descartável); ponte em `http://127.0.0.1:4000`, HTTP local sem proxy (cookies sem `Secure`); verificador e QR FALSOS. **Não mede** HTTPS, o TruthID, o relay C1, Firefox nem Safari. PR de medição #176 (fechado), run `48318475468` (head `7f0d683`); a 1ª rodada (`48316285901`, head `8c73507`) é **inválida por defeito do roteiro**: `ctx.cookies(url)` filtra também pelo `Path` da URL e escondeu os cookies de `/interaction/<uid>` (0 cookies), então só a 2ª vale. Código em `project/pesquisa/medicao/`.

| Cenário | Medido |
|---|---|
| P1 atributos | `_interaction` (+ `.sig`): `Path=/interaction/<uid>`; `_interaction_resume` (+ `.sig`): `Path=/auth/<uid>`; `_session` (+ `.sig`) `Path=/` (só depois do login). Todos `SameSite=Lax`, `HttpOnly`, sem `Secure`. Depois do callback o `_interaction` **continuou no jar** (o `_interaction_resume` saiu); não medi se ele expira |
| P2 duas interações, duas abas, mesmo contexto, nas duas ordens | os **dois** `_interaction` coexistiram (8 cookies com as duas abertas, `Path` diferentes). O `sub` de cada aba foi o da própria: A então B (`8010`, `8011`) e B então A (`8011`, `8010`). Isto é o que o jar do `fetch` dos testes não prova (ele sobrescreve) |
| P3 cabeçalho `cookie` enviado pelo Chrome | em `/interaction/<B>` foi o valor de B e **não** o de A; em `/interaction/<A>` o de A e não o de B (controles positivos verdadeiros); em `/.well-known/openid-configuration` **nenhum** `_interaction`. Lido por `request.allHeaders()`, sem mexer em `bridge/src` |

**Limites:** um Chrome, HTTP local; o `Path` é o do `oidc-provider` 9.16.1 na configuração da ponte e **não** é fronteira de segurança (o cookie é `HttpOnly` e a defesa é o `uid` só do cookie, a allowlist e o nonce de uso único); o que a medição prova é que o caso "dois logins ao mesmo tempo no mesmo navegador" não cruza identidades e que a frase "o cookie tem esse `path`" (linha do laço navegador↔ponte) vale no navegador. Não medi cookies de dois **sites** diferentes entre si nem o `Path` sob proxy reverso com prefixo.

## Consequências
- A ponte é o componente mais sensível do trellis (junto do segredo do cliente; a chave de assinatura sozinha não forja login no Forgejo) e, para o relay de QR, depende de um risco aceito agora (prova de conceito) e de uma mudança de produto do TruthID depois.
- O trellis fica com um serviço a operar além do Forgejo (domínio, TLS, chave, RPC). Onde roda e o custo **não foram definidos**.
- A escolha da biblioteca é reversível atrás do módulo da ponte; a troca de `sub` não é (contas já criadas).
- Cada PR da ponte passa pelo `security-auditor`, com testes primeiro e mutações.
- `truthid/project/AUTH_FLOW.md` ainda desenha um "Relay" que não existe mais (o código diz que o WebSocket foi removido). O formato do `origin` (o README passa `req.hostname`, sem esquema) precisa ser padronizado. Ambos são do repo do truthid.
