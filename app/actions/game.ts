"use server";

import { redirect } from "next/navigation";
import { doc, updateDoc, getDoc, runTransaction } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { generateSecretWord } from "@/lib/groq";
import { resolveGameTheme } from "@/lib/game-themes";
import {
  applyRolesToPlayers,
  buildTurnOrder,
  selectImpostorIds,
  validateImpostorAssignment,
} from "@/lib/role-assignment";
import {
  countAliveImpostors,
  isImpostorPlayer,
} from "@/lib/player-roles";

function newRoundId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `round_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export async function startGame(
  roomId: string,
  theme: string,
  numImpostors: number = 1,
  maxGuesses: number = 1
) {
  try {
    const { theme: gameTheme } = resolveGameTheme(theme);
    const roomRef = doc(db, "rooms", roomId);
    const roomSnap = await getDoc(roomRef);

    if (!roomSnap.exists()) {
      throw new Error("Sala não encontrada");
    }

    const roomData = roomSnap.data();
    const players = roomData?.players || [];

    if (players.length < 3) {
      throw new Error("É necessário ter no mínimo 3 jogadores para iniciar.");
    }

    const maxImpostors = players.length - 1;
    if (numImpostors > maxImpostors) {
      throw new Error(
        `Máximo de ${maxImpostors} impostor${maxImpostors > 1 ? "es" : ""} permitido${maxImpostors > 1 ? "s" : ""} para ${players.length} jogador${players.length > 1 ? "es" : ""}`
      );
    }

    if (numImpostors < 1) {
      throw new Error("Deve haver pelo menos 1 impostor");
    }

    if (roomData?.gameStarted === true || roomData?.status === "playing" || roomData?.status === "voting") {
      throw new Error("A partida já foi iniciada.");
    }

    const lastGameStartedAt = roomData?.lastGameStartedAt;
    if (lastGameStartedAt) {
      const lastStartTime = new Date(lastGameStartedAt).getTime();
      const timeDiff = (Date.now() - lastStartTime) / 1000;
      if (timeDiff < 10) {
        const remainingSeconds = Math.ceil(10 - timeDiff);
        throw new Error(
          `Aguarde ${remainingSeconds} segundo${remainingSeconds > 1 ? "s" : ""} para iniciar uma nova rodada.`
        );
      }
    }

    let usedWords: string[] = roomData?.usedWords || [];
    if (usedWords.length > 50) {
      console.log(
        `[DECK RESET] Limpando histórico de palavras usadas (${usedWords.length} palavras).`
      );
      usedWords = [];
    }

    // ========== FASE A: Groq FORA da transação ==========
    let secret_word: string;
    let category: string;
    let attempts = 0;
    const maxAttempts = 3;

    do {
      const result = await generateSecretWord(gameTheme, usedWords);
      secret_word = result.secret_word;
      category = result.category;
      attempts++;

      if (usedWords.includes(secret_word)) {
        console.log(
          `[WORD VALIDATION] Palavra "${secret_word}" já foi usada. Tentativa ${attempts}/${maxAttempts}.`
        );
        if (attempts >= maxAttempts) {
          usedWords = [];
          const finalResult = await generateSecretWord(gameTheme, []);
          secret_word = finalResult.secret_word;
          category = finalResult.category;
          break;
        }
      } else {
        break;
      }
    } while (attempts < maxAttempts);

    // ========== FASE B: transação — releitura + sorteio + anti double-start ==========
    await runTransaction(db, async (transaction) => {
      const freshSnap = await transaction.get(roomRef);
      if (!freshSnap.exists()) {
        throw new Error("Sala não encontrada");
      }

      const fresh = freshSnap.data();
      const freshPlayers: Array<{ id: string; name: string; [key: string]: unknown }> =
        fresh?.players || [];

      if (fresh.gameStarted === true || fresh.status !== "waiting") {
        throw new Error("A partida já foi iniciada.");
      }

      if (freshPlayers.length < 3) {
        throw new Error("É necessário ter no mínimo 3 jogadores para iniciar.");
      }

      const freshMax = freshPlayers.length - 1;
      if (numImpostors > freshMax) {
        throw new Error(
          `Máximo de ${freshMax} impostor${freshMax > 1 ? "es" : ""} permitido${freshMax > 1 ? "s" : ""} para ${freshPlayers.length} jogador${freshPlayers.length > 1 ? "es" : ""}`
        );
      }

      const playerIds = freshPlayers.map((p) => p.id);
      const lastImpostorIds: string[] = fresh?.lastImpostorIds || [];
      const impostorIds = selectImpostorIds(playerIds, numImpostors, lastImpostorIds);
      validateImpostorAssignment(impostorIds, numImpostors, playerIds);

      const now = Date.now();
      const updatedPlayers = applyRolesToPlayers(freshPlayers, impostorIds, {
        lastHeartbeat: now,
      });

      const roleCount = updatedPlayers.filter((p) => p.role === "impostor").length;
      if (roleCount !== numImpostors) {
        throw new Error(
          `Falha crítica na atribuição de papéis. Esperado: ${numImpostors}, Gerado: ${roleCount}`
        );
      }

      console.log(
        `[ROLE ASSIGNMENT] Jogadores: ${freshPlayers.length}, Impostores: ${roleCount} (${impostorIds.join(", ")})`
      );

      const turnOrderIds = buildTurnOrder(playerIds, fresh?.lastStarterId);
      const roundId = newRoundId();
      let commitUsedWords: string[] = fresh?.usedWords || [];
      if (commitUsedWords.length > 50) commitUsedWords = [];
      const updatedUsedWords = [...commitUsedWords, secret_word];

      transaction.update(roomRef, {
        gameStarted: true,
        status: "playing",
        roundId,
        theme: gameTheme,
        secretWord: secret_word,
        category,
        numImpostors,
        maxGuesses,
        wrongGuesses: 0,
        deadPlayerIds: [],
        voteRequests: [],
        votes: {},
        winner: null,
        lastEliminationMessage: null,
        players: updatedPlayers,
        impostorIds,
        usedWords: updatedUsedWords,
        lastImpostorIds: impostorIds,
        turnOrder: turnOrderIds,
        lastStarterId: turnOrderIds[0],
        startedAt: new Date().toISOString(),
        lastGameStartedAt: new Date().toISOString(),
      });
    });
  } catch (error) {
    console.error("Erro ao iniciar jogo:", error);
    throw error;
  }

  redirect(`/game/${roomId}`);
}

export async function removePlayer(roomId: string, playerIdToRemove: string) {
  try {
    const roomRef = doc(db, "rooms", roomId);

    await runTransaction(db, async (transaction) => {
      const roomSnap = await transaction.get(roomRef);

      if (!roomSnap.exists()) {
        throw new Error("Sala não encontrada");
      }

      const roomData = roomSnap.data();
      const players = roomData?.players || [];

      const playerToRemove = players.find((p: any) => p.id === playerIdToRemove);
      if (!playerToRemove) {
        throw new Error("Jogador não encontrado na sala");
      }

      // Preservar todos os campos dos jogadores restantes (incluindo role)
      const novosJogadores = players.filter(
        (player: any) => player.id !== playerIdToRemove
      );

      const gameStatus = roomData?.status;
      const isGameActive = gameStatus === "playing" || gameStatus === "voting";

      let updateData: Record<string, unknown> = {
        players: novosJogadores,
      };

      if (isGameActive && isImpostorPlayer(playerIdToRemove, roomData)) {
        const deadPlayerIds = [
          ...(roomData?.deadPlayerIds || []),
          playerIdToRemove,
        ];
        const aliveLeft = countAliveImpostors({
          ...roomData,
          deadPlayerIds,
        });

        if (aliveLeft === 0) {
          updateData.status = "finished";
          updateData.winner = "citizens";
          updateData.deadPlayerIds = deadPlayerIds;
        }
      }

      if (novosJogadores.length === 0) {
        transaction.delete(roomRef);
        console.log(
          `[CLEANUP] Sala ${roomId} deletada automaticamente (sem jogadores)`
        );
        return;
      }

      let hostId = roomData?.hostId;
      if (hostId === playerIdToRemove) {
        hostId = novosJogadores[0].id;
        novosJogadores.forEach((player: any, index: number) => {
          player.isHost = index === 0;
        });
      }

      transaction.update(roomRef, {
        ...updateData,
        players: novosJogadores,
        hostId: hostId || roomData?.hostId,
      });
    });

    return { success: true };
  } catch (error) {
    console.error("Erro ao remover jogador:", error);
    throw error;
  }
}

export async function resetGame(roomId: string) {
  try {
    const roomRef = doc(db, "rooms", roomId);

    await runTransaction(db, async (transaction) => {
      const roomSnap = await transaction.get(roomRef);
      if (!roomSnap.exists()) {
        throw new Error("Sala não encontrada");
      }

      const roomData = roomSnap.data();
      const players = roomData?.players || [];

      const playersWithoutRoles = players.map((player: any) => {
        const { role, ...playerWithoutRole } = player;
        return playerWithoutRole;
      });

      transaction.update(roomRef, {
        gameStarted: false,
        status: "waiting",
        roundId: null,
        impostorIds: null,
        theme: null,
        secretWord: null,
        category: null,
        players: playersWithoutRoles,
        startedAt: null,
        deadPlayerIds: [],
        wrongGuesses: 0,
        voteRequests: [],
        votes: {},
        winner: null,
        lastEliminationMessage: null,
        numImpostors: null,
        maxGuesses: null,
        turnOrder: null,
      });
    });

    return { success: true };
  } catch (error) {
    console.error("Erro ao resetar jogo:", error);
    throw error;
  }
}

/**
 * Heartbeat com transação: só atualiza lastHeartbeat no snapshot fresco,
 * preservando role e demais campos. Opcionalmente valida roundId.
 */
export async function sendHeartbeat(
  roomId: string,
  playerId: string,
  roundId?: string | null
) {
  try {
    const roomRef = doc(db, "rooms", roomId);

    const result = await runTransaction(db, async (transaction) => {
      const roomSnap = await transaction.get(roomRef);

      if (!roomSnap.exists()) {
        return { success: false as const, error: "Sala não encontrada" };
      }

      const roomData = roomSnap.data();

      // Write atrasado de rodada anterior: ignorar
      if (
        roundId &&
        roomData?.roundId &&
        roomData.roundId !== roundId
      ) {
        return { success: false as const, error: "roundId desatualizado" };
      }

      const players = roomData?.players || [];
      const playerIndex = players.findIndex((p: any) => p.id === playerId);

      if (playerIndex === -1) {
        return {
          success: false as const,
          error: "Jogador não encontrado na sala",
        };
      }

      const now = Date.now();
      const updatedPlayers = players.map((p: any, i: number) =>
        i === playerIndex ? { ...p, lastHeartbeat: now } : p
      );

      transaction.update(roomRef, {
        players: updatedPlayers,
      });

      return { success: true as const };
    });

    return result;
  } catch (error) {
    console.error("Erro ao enviar heartbeat:", error);
    throw error;
  }
}

/**
 * Entrada na sala com transação — só permite join se status === waiting.
 */
export async function joinRoom(
  roomId: string,
  playerId: string,
  playerName: string
) {
  try {
    const roomRef = doc(db, "rooms", roomId);
    const now = Date.now();

    const result = await runTransaction(db, async (transaction) => {
      const roomSnap = await transaction.get(roomRef);

      if (!roomSnap.exists()) {
        transaction.set(roomRef, {
          id: roomId,
          players: [
            {
              id: playerId,
              name: playerName,
              isHost: true,
              lastHeartbeat: now,
            },
          ],
          hostId: playerId,
          gameStarted: false,
          status: "waiting",
          roundId: null,
          impostorIds: null,
          usedWords: [],
          createdAt: new Date().toISOString(),
        });
        return { success: true as const, isHost: true };
      }

      const roomData = roomSnap.data();
      const status = roomData?.status ?? "waiting";

      if (status !== "waiting" || roomData?.gameStarted === true) {
        throw new Error("A partida já começou. Não é possível entrar agora.");
      }

      const currentPlayers: any[] = roomData?.players || [];
      if (currentPlayers.some((p) => p.id === playerId)) {
        return {
          success: true as const,
          isHost: roomData?.hostId === playerId,
        };
      }

      const isFirstPlayer = currentPlayers.length === 0;
      const newPlayer = {
        id: playerId,
        name: playerName,
        isHost: isFirstPlayer,
        lastHeartbeat: now,
      };

      transaction.update(roomRef, {
        players: [...currentPlayers, newPlayer],
        hostId: isFirstPlayer ? playerId : roomData?.hostId,
      });

      return { success: true as const, isHost: isFirstPlayer };
    });

    return result;
  } catch (error) {
    console.error("Erro ao entrar na sala:", error);
    throw error;
  }
}
