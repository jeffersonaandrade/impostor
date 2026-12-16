"use server";

import { doc, updateDoc, getDoc, runTransaction } from "firebase/firestore";
import { db } from "@/lib/firebase";
import {
  countAliveImpostors,
  isImpostorPlayer,
} from "@/lib/player-roles";

export async function requestVote(roomId: string, playerId: string) {
  try {
    const roomRef = doc(db, "rooms", roomId);

    await runTransaction(db, async (transaction) => {
      const roomSnap = await transaction.get(roomRef);
      if (!roomSnap.exists()) {
        throw new Error("Sala não encontrada");
      }

      const roomData = roomSnap.data();
      if (roomData?.status !== "playing") {
        throw new Error("Não é possível pedir votação neste momento");
      }

      const players = roomData?.players || [];
      const deadPlayerIds = roomData?.deadPlayerIds || [];
      const voteRequests = roomData?.voteRequests || [];

      if (deadPlayerIds.includes(playerId)) {
        throw new Error("Jogadores eliminados não podem votar");
      }

      if (voteRequests.includes(playerId)) {
        throw new Error("Você já pediu votação");
      }

      const updatedVoteRequests = [...voteRequests, playerId];
      const alivePlayers = players.filter(
        (p: any) => !deadPlayerIds.includes(p.id)
      );
      const aliveCount = alivePlayers.length;
      const threshold = aliveCount / 2;

      if (updatedVoteRequests.length > threshold) {
        transaction.update(roomRef, {
          status: "voting",
          voteRequests: updatedVoteRequests,
          votes: {},
        });
      } else {
        transaction.update(roomRef, {
          voteRequests: updatedVoteRequests,
        });
      }
    });

    return { success: true };
  } catch (error) {
    console.error("Erro ao pedir votação:", error);
    throw error;
  }
}

export async function submitVote(
  roomId: string,
  voterId: string,
  targetPlayerId: string
) {
  try {
    const roomRef = doc(db, "rooms", roomId);
    const roomSnap = await getDoc(roomRef);

    if (!roomSnap.exists()) {
      throw new Error("Sala não encontrada");
    }

    const roomData = roomSnap.data();

    if (roomData?.status !== "voting") {
      throw new Error("Não há votação em andamento");
    }

    const players = roomData?.players || [];
    const deadPlayerIds = roomData?.deadPlayerIds || [];
    const votes = roomData?.votes || {};

    if (deadPlayerIds.includes(voterId)) {
      throw new Error("Jogadores eliminados não podem votar");
    }

    if (deadPlayerIds.includes(targetPlayerId)) {
      throw new Error("Não é possível votar em jogadores eliminados");
    }

    const updatedVotes = {
      ...votes,
      [voterId]: targetPlayerId,
    };

    const alivePlayers = players.filter(
      (p: any) => !deadPlayerIds.includes(p.id)
    );
    const aliveCount = alivePlayers.length;
    const votesCount = Object.keys(updatedVotes).length;

    if (votesCount >= aliveCount && aliveCount > 0) {
      await resolveVoting(roomRef, roomData, updatedVotes);
    } else {
      await updateDoc(roomRef, {
        votes: updatedVotes,
      });
    }

    return { success: true };
  } catch (error) {
    console.error("Erro ao votar:", error);
    throw error;
  }
}

async function resolveVoting(roomRef: any, roomData: any, votes: any) {
  const players = roomData?.players || [];
  const deadPlayerIds = roomData?.deadPlayerIds || [];

  const voteCounts: { [key: string]: number } = {};
  Object.values(votes).forEach((targetId: any) => {
    voteCounts[targetId] = (voteCounts[targetId] || 0) + 1;
  });

  let mostVotedId = "";
  let maxVotes = 0;
  Object.entries(voteCounts).forEach(([playerId, count]) => {
    if (count > maxVotes) {
      maxVotes = count;
      mostVotedId = playerId;
    }
  });

  if (!mostVotedId || maxVotes === 0) {
    await updateDoc(roomRef, {
      status: "playing",
      votes: {},
      voteRequests: [],
    });
    return;
  }

  const mostVotedPlayer = players.find((p: any) => p.id === mostVotedId);

  if (!mostVotedPlayer) {
    throw new Error("Jogador votado não encontrado");
  }

  if (isImpostorPlayer(mostVotedId, roomData)) {
    const updatedDeadPlayerIds = [...deadPlayerIds, mostVotedId];
    const aliveImpostors = countAliveImpostors({
      ...roomData,
      deadPlayerIds: updatedDeadPlayerIds,
    });

    if (aliveImpostors === 0) {
      await updateDoc(roomRef, {
        status: "finished",
        winner: "citizens",
        deadPlayerIds: updatedDeadPlayerIds,
        votes,
        voteRequests: [],
      });
    } else {
      await updateDoc(roomRef, {
        status: "playing",
        deadPlayerIds: updatedDeadPlayerIds,
        votes: {},
        voteRequests: [],
        lastEliminationMessage: `Vocês eliminaram um Impostor! Mas cuidado, ainda restam ${aliveImpostors} na cidade.`,
      });
    }
  } else {
    const updatedDeadPlayerIds = [...deadPlayerIds, mostVotedId];
    const wrongGuesses = (roomData?.wrongGuesses || 0) + 1;
    const maxGuesses = roomData?.maxGuesses || 1;

    if (wrongGuesses >= maxGuesses) {
      await updateDoc(roomRef, {
        status: "finished",
        winner: "impostors",
        wrongGuesses,
        deadPlayerIds: updatedDeadPlayerIds,
        votes,
        voteRequests: [],
      });
    } else {
      const eliminatedPlayer = players.find((p: any) => p.id === mostVotedId);
      await updateDoc(roomRef, {
        status: "playing",
        wrongGuesses,
        deadPlayerIds: updatedDeadPlayerIds,
        votes: {},
        voteRequests: [],
        lastEliminationMessage: `${eliminatedPlayer?.name || "Alguém"} era inocente! Restam ${maxGuesses - wrongGuesses} tentativa${maxGuesses - wrongGuesses > 1 ? "s" : ""}.`,
      });
    }
  }
}

export async function forceEndVoting(roomId: string, hostId: string) {
  try {
    const roomRef = doc(db, "rooms", roomId);
    const roomSnap = await getDoc(roomRef);

    if (!roomSnap.exists()) {
      throw new Error("Sala não encontrada");
    }

    const roomData = roomSnap.data();

    if (roomData?.hostId !== hostId) {
      throw new Error("Apenas o Host pode forçar o fim da votação");
    }

    if (roomData?.status !== "voting") {
      throw new Error("Não há votação em andamento");
    }

    const votes = roomData?.votes || {};
    const votesCount = Object.keys(votes).length;

    if (votesCount === 0) {
      throw new Error(
        "Não é possível encerrar a votação sem nenhum voto. Aguarde pelo menos um jogador votar."
      );
    }

    await resolveVoting(roomRef, roomData, votes);

    return { success: true };
  } catch (error) {
    console.error("Erro ao forçar fim da votação:", error);
    throw error;
  }
}
