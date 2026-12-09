# Roteiros de medição da Etapa 1

Os três arquivos `.yml` desta pasta são os workflows que mediram as bases descritas em `../gitea.md`, `../radicle.md` e `../forgejo.md`. Estão aqui só para registrar **como** cada número foi obtido e permitir repetir a medição.

- **Não rodam aqui.** O GitHub só executa workflows em `.github/workflows/`. Os comentários de cabeçalho dizem "vive só na branch `mut/medicao-*`"; isso era verdade na medição, e hoje eles estão nesta pasta, inertes.
- **Cópia fiel** do arquivo na ponta de cada branch de medição, sem edição:

| Arquivo | Branch de origem | PR de medição | Run que sustenta o relatório |
|---|---|---|---|
| `medicao-gitea.yml` | `mut/medicao-gitea` | #4 | 47905913014 (head `8205e61`) |
| `medicao-radicle.yml` | `mut/medicao-radicle` | #2 | 47905467251 (R2, head `ccd7043`); diagnóstico em 47906439671 (R3) |
| `medicao-forgejo.yml` | `mut/medicao-forgejo` | #3 | 47908921147 (R5) e 47910294857 (R6, head `5bfa546`) |
| `medicao-forgejo-registro.yml` | `mut/medicao-forgejo-registro` | #18 | 48081863162 (M1 a M7, head `6c56a41`); 48083269904 (R1 a R4, `966b49c`); 48083823178 (R2 e R4 de novo, `dfc46b5`, versão copiada aqui) |
| `medicao-ponte-oidc.yml` | `mut/medicao-ponte-oidc` | #11 | 47980307871 (R3, head `a68c25d`); R1 e R2 com o roteiro errado, ver `../ponte-oidc.md` |
| `medicao-forgejo-ponte.yml` (+ `ponte-forgejo-ci/`: `forgejo-e2e.ts` sobe a ponte, `forgejo-driver.ts` faz os cenários, `tsconfig.json`; os `.ts` importam `bridge/src` e `bridge/test/config-helpers`, então só rodam no lugar de `bridge/ci/`) | `mut/medicao-forgejo-ponte` | #169 | 48308032739 (head `f6c2349`, vale); 48307711449 (head `54c35ee`, o roteiro não identificava o usuário: protocolo correto, três cenários reprovados por defeito do roteiro) |
| `medicao-forgejo-navegador.yml` (+ `ponte-forgejo-navegador/`: `forgejo-e2e.ts`, `forgejo-browser.ts` com `playwright-core` 1.65.2, `tsconfig.json`; a dependência não está no `bridge/package.json` da `main`, e os `.ts` só rodam no lugar de `bridge/ci/`) | `mut/medicao-forgejo-navegador` | #171 | 48310287505 (head `85a122f`, vale); 48309877521 (head `f90d49a`, N3, N4 e N5 reprovados por defeito do roteiro) |
| `medicao-forgejo-logout.yml` (+ `ponte-forgejo-logout/`: `forgejo-e2e.ts`, `forgejo-logout.ts` com `playwright-core` 1.65.2, `tsconfig.json`; mesma ressalva da linha anterior sobre `bridge/ci/` e a dependência) | `mut/medicao-forgejo-logout` | #174 | 48313694708 (head `c261375`, 1ª rodada, vale) |
| `medicao-ponte-path.yml` (+ `ponte-path/`: `forgejo-e2e.ts`, `ponte-path.ts` com `playwright-core` 1.65.2, `tsconfig.json`; sem Forgejo; mesma ressalva sobre `bridge/ci/` e a dependência) | `mut/medicao-ponte-path` | #176 | 48318475468 (head `7f0d683`, vale); 48316285901 (head `8c73507`, inválida: `ctx.cookies(url)` esconde cookies com `Path`) |

- **Para repetir**, copie o arquivo para `.github/workflows/` numa branch descartável `mut/medicao-<base>` e abra um PR rascunho "NÃO MESCLAR" (o gatilho é `pull_request`). Mudar CI pede confirmação do dono (`AGENTS.md` §4 do workspace).
- No `medicao-gitea.yml`, os 11 passos têm `continue-on-error: true` (linhas 23, 149, 190, 226, 269, 296, 345, 439, 515, 601, 668): a cor do passo não prova nada, a prova é o texto do log. Os de Radicle e Forgejo não têm essa chave (contei 0 ocorrências), mas o relatório de cada um também se apoia no texto do log, não na cor.
- Senhas e tokens são gerados no próprio job e mascarados. Os endereços `example.org` e `example.invalid` são de teste.
