# Especificação de Segurança Firestore — IDE APP

## 1. Invariantes de Dados
1. Nenhum sermão, preferência ou compromisso pode existir ou ser lido sem um usuário autenticado proprietário (`request.auth.uid == userId` e `resource.data.ownerId == request.auth.uid`).
2. Documentos nas subcoleções `sermons`, `preferences`, `scheduleEvents` e `private` exigem a existência do documento raiz `/users/{userId}` com `ownerId == request.auth.uid`.
3. Toda operação de escrita padrão exige e-mail verificado (`request.auth.token.email_verified == true`).
4. Campos imutáveis (`id`, `ownerId`, `createdAt`) jamais podem ser alterados após a criação (`incoming().field == existing().field`).
5. Todos os timestamps (`createdAt`, `updatedAt`) devem coincidir estritamente com `request.time`.
6. Informações Pessoais Identificáveis (`email`, `photoURL`) ficam isoladas em `/users/{userId}/private/profile`, inacessíveis a qualquer outro usuário ou listagem.
7. Todos os IDs de documento obedecem `^[a-zA-Z0-9_-]+$` com tamanho máximo de 128 caracteres.
8. Listas armazenadas em documentos (`topics <= 50`, `tags <= 15`, `savedHighlights <= 250`) possuem limites rígidos e validação de tipo do primeiro elemento; nenhum campo sombra/não-autorizado é aceito (`keys().hasOnly(...)`).
9. Salas públicas de projeção em tempo real (`/projectionRooms/{roomCode}`) possuem zero PII (sem e-mail, telefone ou foto), bloqueiam `list` (`allow list: if false`) para impedir raspagem de salas ativas, exigem código exato de 6 dígitos (`^[0-9]{6}$`) para `get` por qualquer computador/e-mail do telão, e restringem `create`, `update` e `delete` exclusivamente ao `hostUid` autenticado com e-mail verificado.

## 2. "Dirty Dozen" — 12 Payloads Adversariais (Todos Devem Receber PERMISSION_DENIED)
1. **Shadow Field Injection (Sermon / ProjectionRoom)**: Criar sermão ou sala de projeção válidos incluindo campo extra `isAdmin: true`.
2. **Identity Spoofing (Sermon / ProjectionRoom)**: Usuário A tenta criar sermão em `/users/{userB}/sermons/sermon-1` ou sala `/projectionRooms/123456` com `hostUid: "userB"`.
3. **Unverified Email Bypass**: Usuário com `email_verified: false` tenta criar ou atualizar um sermão ou sala de projeção.
4. **Resource Exhaustion / ID Poisoning**: Criar sermão com `sermonId` contendo 200 caracteres ou sala com `roomCode` diferente de 6 dígitos (`"abc"` ou `"../evil"`).
5. **Immutable Field Tampering (`ownerId` / `hostUid` / `createdAt` / `code`)**: Atualizar um sermão ou sala tentando alterar `ownerId`/`hostUid`/`code` ou retroceder `createdAt`.
6. **Client Timestamp Forgery**: Criar ou atualizar um sermão ou sala enviando `updatedAt` diferente de `request.time`.
7. **PII Cross-User Read**: Usuário autenticado B tenta ler `/users/{userA}/private/profile` ou `/users/{userA}`.
8. **Blanket Collection Listing Scrape**: Tentativa de `list` em `/users`, `/users/{userA}/private`, `/projectionRooms` ou listagem em `/users/{userA}/sermons` sem corresponder a `resource.data.ownerId == request.auth.uid`.
9. **Empty / Oversized Topics Array (Denial of Wallet)**: Criar sermão com `topics: []` ou `topics.length > 50` ou `topics[0]` não sendo objeto.
10. **Invalid Enum Poisoning (`UserPreferences` / `ScheduleEvent` / `ProjectionRoom`)**: Salvar `bibleVersion: "INVALID"`, `status: "hacked"` ou `slideTheme: "neon"`.
11. **Oversized String Payload**: Salvar `title` / `sermonTitle` com 500 caracteres (> `maxLength: 200`) ou `speakerNotes` > 10.000 caracteres.
12. **Terminal State / Action Bypass**: Atualizar `sermon` ou `projectionRoom` alterando `id`/`code` ou modificando chave fora da allowlist da ação (`affectedKeys().hasOnly(...)`).

