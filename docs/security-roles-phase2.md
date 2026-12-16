# Segurança de papéis e palavra secreta (Fase 2)

## Limitação atual (Fase 1)

O documento `rooms/{roomId}` é lido pelo cliente via `onSnapshot`. Campos sensíveis já existentes ou adicionados na Fase 1:

- `secretWord`
- `impostorIds` (fonte de verdade dos impostores da rodada)
- `players[].role` (espelho)

Qualquer jogador (ou quem inspecione o Network) pode ver esses campos. A Fase 1 corrige a **corrida de escrita** que zerava papéis; **não** resolve privacidade.

## Modelo alvo (Fase 2)

```text
rooms/{roomId}
  ├── status, players (público: id, name, isHost, lastHeartbeat)
  ├── numImpostors, roundId, turnOrder, deadPlayerIds, ...
  └── (sem secretWord / impostorIds / role)

rooms/{roomId}/private/game
  ├── impostorIds
  └── secretWord

rooms/{roomId}/roles/{playerId}
  └── role: "impostor" | "citizen"
```

Regras: ver [`firestore.rules`](../firestore.rules). Escritas só via Admin SDK / Server Actions.

## Migração sugerida

1. Autenticação anônima Firebase (uid estável por aba/sessão) ou mapear `playerId` → token.
2. `startGame` grava `private/game` + `roles/{playerId}` com Admin SDK.
3. Action `getMyRole(roomId, roundId)` retorna papel + palavra só se cidadão.
4. Remover `secretWord` / `impostorIds` / `role` do documento público.
5. Restringir `allow read` em `rooms/{roomId}` a campos públicos (ou Cloud Function proxy).

## Checklist de escrita em `players` (auditoria Fase 1)

| Função | Como escreve | Preserva role/roundId? |
|--------|--------------|------------------------|
| `joinRoom` | Transação; só se `waiting` | N/A (lobby) |
| `startGame` | Transação final; anti double-start | Define roles + impostorIds + roundId |
| `sendHeartbeat` | Transação; merge lastHeartbeat | Sim (snapshot fresco) |
| `removePlayer` | Transação; filter players | Sim (não strip role) |
| `resetGame` | Transação; limpa roles/impostorIds/roundId | Intencional |
| voting | Não reescreve array players | Usa `isImpostorPlayer` / vivos |
