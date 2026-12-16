/**
 * Resolução de papéis: impostor | citizen | null (nunca assumir cidadão se indefinido).
 * Distingue impostores sorteados (impostorIds) dos ainda vivos.
 */

export type PlayerRole = "impostor" | "citizen" | null;

export type RoomRoleData = {
  status?: string;
  roundId?: string | null;
  impostorIds?: string[] | null;
  numImpostors?: number | null;
  deadPlayerIds?: string[] | null;
  players?: Array<{ id: string; role?: string | null }> | null;
};

function getImpostorIds(room: RoomRoleData): string[] {
  if (Array.isArray(room.impostorIds) && room.impostorIds.length > 0) {
    return room.impostorIds;
  }
  // Fallback legado: roles nos players
  const fromPlayers = (room.players || [])
    .filter((p) => p.role === "impostor")
    .map((p) => p.id);
  return fromPlayers;
}

/** Quantidade de impostores atribuídos nesta rodada (fixo). */
export function countAssignedImpostors(room: RoomRoleData): number {
  return getImpostorIds(room).length;
}

export function isImpostorPlayer(playerId: string, room: RoomRoleData): boolean {
  return getImpostorIds(room).includes(playerId);
}

/**
 * Resolve o papel confirmado do jogador.
 * - impostor: está em impostorIds (ou role explícito impostor coerente)
 * - citizen: round/impostorIds válidos e id não é impostor, OU role explícito citizen
 * - null: estado inconsistente / ainda sincronizando — NÃO revelar palavra
 */
export function resolvePlayerRole(
  playerId: string,
  room: RoomRoleData
): PlayerRole {
  const status = room.status;
  if (status !== "playing" && status !== "voting" && status !== "finished") {
    return null;
  }

  const impostorIds = getImpostorIds(room);
  const player = (room.players || []).find((p) => p.id === playerId);
  if (!player) return null;

  const expectedCount = room.numImpostors;
  const hasValidAssignment =
    impostorIds.length > 0 &&
    (expectedCount == null ||
      expectedCount < 1 ||
      impostorIds.length === expectedCount);

  if (impostorIds.includes(playerId)) {
    return "impostor";
  }

  if (player.role === "impostor") {
    // Role espelho sem lista: aceitar como impostor (legado)
    if (impostorIds.length === 0) return "impostor";
    // Inconsistente com lista
    return null;
  }

  if (hasValidAssignment) {
    return "citizen";
  }

  if (player.role === "citizen") {
    return "citizen";
  }

  return null;
}

/** Impostores ainda vivos (não estão em deadPlayerIds). */
export function countAliveImpostors(room: RoomRoleData): number {
  const dead = new Set(room.deadPlayerIds || []);
  return getImpostorIds(room).filter((id) => !dead.has(id)).length;
}

export function getAssignedImpostors(room: RoomRoleData): string[] {
  return getImpostorIds(room);
}

/**
 * Invariante só na inicialização / antes do reveal:
 * assignment deve bater com numImpostors e players.
 */
export function isRoundAssignmentHealthy(room: RoomRoleData): boolean {
  const playerIds = (room.players || []).map((p) => p.id);
  const impostorIds = getImpostorIds(room);
  const num = room.numImpostors ?? 0;
  if (num < 1) return false;
  return (
    impostorIds.length === num &&
    new Set(impostorIds).size === num &&
    impostorIds.every((id) => playerIds.includes(id))
  );
}
