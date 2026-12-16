/**
 * Sorteio puro de impostores + validação exata na inicialização da rodada.
 */

export function shuffleInPlace<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Valida atribuição na **inicialização** da rodada:
 * quantidade exata, IDs únicos e pertencentes aos participantes.
 */
export function validateImpostorAssignment(
  impostorIds: string[],
  numImpostors: number,
  playerIds: string[]
): void {
  const valid =
    impostorIds.length === numImpostors &&
    new Set(impostorIds).size === numImpostors &&
    impostorIds.every((id) => playerIds.includes(id));

  if (!valid) {
    throw new Error(
      `Atribuição de impostores inválida. Esperado ${numImpostors} único(s) entre [${playerIds.join(", ")}], recebido [${impostorIds.join(", ")}]`
    );
  }
}

/**
 * Seleciona exatamente `numImpostors` IDs, evitando repetição da rodada anterior quando possível.
 */
export function selectImpostorIds(
  playerIds: string[],
  numImpostors: number,
  lastImpostorIds: string[] = [],
  options: { maxRerollAttempts?: number } = {}
): string[] {
  if (numImpostors < 1) {
    throw new Error("Deve haver pelo menos 1 impostor");
  }
  if (numImpostors >= playerIds.length) {
    throw new Error(
      `Máximo de ${playerIds.length - 1} impostor(es) para ${playerIds.length} jogador(es)`
    );
  }
  if (playerIds.length < 3) {
    throw new Error("É necessário ter no mínimo 3 jogadores para iniciar.");
  }

  const maxRerollAttempts = options.maxRerollAttempts ?? 10;
  let selected: string[] = [];
  let rerollAttempts = 0;

  do {
    const shuffled = shuffleInPlace([...playerIds]);
    selected = shuffled.slice(0, numImpostors);

    const hasOverlap =
      lastImpostorIds.length > 0 &&
      selected.some((id) => lastImpostorIds.includes(id)) &&
      selected.length < playerIds.length;

    if (hasOverlap && rerollAttempts < maxRerollAttempts) {
      rerollAttempts++;
      continue;
    }
    break;
  } while (rerollAttempts < maxRerollAttempts);

  validateImpostorAssignment(selected, numImpostors, playerIds);
  return selected;
}

export type PlayerWithRole = {
  id: string;
  role: "impostor" | "citizen";
  [key: string]: unknown;
};

/**
 * Aplica papéis a cada jogador. Garante citizen/impostor explícitos (nunca undefined).
 */
export function applyRolesToPlayers<T extends { id: string }>(
  players: T[],
  impostorIds: string[],
  extras: Partial<T> = {}
): (T & { role: "impostor" | "citizen" })[] {
  const impostorSet = new Set(impostorIds);
  return players.map((player) => ({
    ...player,
    ...extras,
    role: impostorSet.has(player.id) ? ("impostor" as const) : ("citizen" as const),
  }));
}

/**
 * Embaralha ordem de fala e evita o mesmo starter consecutivo quando possível.
 */
export function buildTurnOrder(
  playerIds: string[],
  lastStarterId?: string | null
): string[] {
  const order = shuffleInPlace([...playerIds]);
  if (lastStarterId && order.length > 1 && order[0] === lastStarterId) {
    const first = order.shift();
    if (first) order.push(first);
  }
  return order;
}
