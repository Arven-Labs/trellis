# trellis

Plataforma de colaboração em código alinhada à soberania digital e à interoperabilidade: reutilizar um forge open source existente e desenvolver só o diferencial (identidade portátil, autoria verificável), sem reimplementar Git, issues e pull requests do zero.

**Status:** prova de conceito da ponte de login (base: Forgejo 15 LTS, ADR 0005). O [documento de pesquisa](project/SPEC.md) ainda usa o nome de trabalho "Arven Code". Estado em [`project/OVERVIEW.md`](project/OVERVIEW.md).

## Ponte OIDC (`bridge/`) e o aviso do relay de QR

A ponte deixa o Forgejo aceitar login com TruthID. **Ela é uma prova de conceito e o login por QR NÃO protege contra relay** (ADR 0006, achado C1): quem abre a tela de login de um site pode servir o mesmo QR numa página-isca, e a vítima aprova no celular sem ver nada que o denuncie (o celular mostra o host do `callbackUrl`, que não é assinado). O fechamento real depende de uma mudança no app do TruthID (pendência P121 do truthid).

Por isso a ponte **não sobe** sem `TRELLIS_POC_RELAY_ACCEPTED=accept-qr-relay-poc-only`. Use só num Forgejo descartável, sem dado que importe, com testadores listados (lista de permitidos por `identityId`) e as pré-condições da P-08 (`project/PENDING.md`). `TRELLIS_ORIGIN` e `TRELLIS_ISSUER` são URLs **da ponte**, não do Forgejo: o `origin` (esquema, host e porta, sem caminho) é o que o celular mostra e onde ele envia a aprovação (`<origin>/phone`), por isso precisa ser `https://` e alcançável pelo celular. Use o issuer sem caminho: a validação aceita um, mas a ponte serve tudo na raiz (`/.well-known/openid-configuration`, `/auth`) e isso não foi medido com caminho.

Variáveis de escuta, sem padrão: `TRELLIS_LISTEN_HOST` e `TRELLIS_LISTEN_PORT`. **A ponte ainda não tem build nem `start`** (limite aberto, ADR 0006, "Fatia 3a"): o `main.ts` não roda com `node` puro.

## Documentação

- [`project/INDEX.md`](project/INDEX.md): ponto de entrada.
- [`project/SPEC.md`](project/SPEC.md): ideia inicial e pesquisa de base tecnológica.
- [`project/adr/`](project/adr/): registros de decisão de arquitetura.

## Licença

[MIT](LICENSE).
