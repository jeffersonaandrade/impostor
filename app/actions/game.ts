"use server";

import { redirect } from "next/navigation";
import { doc, updateDoc, getDoc, runTransaction } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { generateSecretWord } from "@/lib/groq";
import { resolveGameTheme } from "@/lib/game-themes";

export async function startGame(roomId: string, theme: string, numImpostors: number = 1, maxGuesses: number = 1) {
  try {
    const { theme: gameTheme } = resolveGameTheme(theme);
    const roomRef = doc(db, "rooms", roomId);
    const roomSnap = await getDoc(roomRef);

    if (!roomSnap.exists()) {
      throw new Error("Sala não encontrada");
    }

    const roomData = roomSnap.data();
    const players = roomData?.players || [];
    
    // Validação de segurança: mínimo de 3 jogadores
    if (players.length < 3) {
      throw new Error("É necessário ter no mínimo 3 jogadores para iniciar.");
    }

    // Validação: não permitir mais impostores do que jogadores - 1
    const maxImpostors = players.length - 1;
    if (numImpostors > maxImpostors) {
      throw new Error(`Máximo de ${maxImpostors} impostor${maxImpostors > 1 ? 'es' : ''} permitido${maxImpostors > 1 ? 's' : ''} para ${players.length} jogador${players.length > 1 ? 'es' : ''}`);
    }

    if (numImpostors < 1) {
      throw new Error("Deve haver pelo menos 1 impostor");
    }

    // Rate Limiting: Verificar se passou menos de 10 segundos desde o último jogo
    const lastGameStartedAt = roomData?.lastGameStartedAt;
    if (lastGameStartedAt) {
      const lastStartTime = new Date(lastGameStartedAt).getTime();
      const now = Date.now();
      const timeDiff = (now - lastStartTime) / 1000; // diferença em segundos

      if (timeDiff < 10) {
        const remainingSeconds = Math.ceil(10 - timeDiff);
        throw new Error(`Aguarde ${remainingSeconds} segundo${remainingSeconds > 1 ? 's' : ''} para iniciar uma nova rodada.`);
      }
    }

    // Ler palavras já usadas nesta sala
    let usedWords = roomData?.usedWords || [];
    
    // Deck Reset: Se já usamos muitas palavras (50+), limpar o histórico
    // Isso permite que o tema seja reutilizado sem ficar sem opções
    if (usedWords.length > 50) {
      console.log(`[DECK RESET] Limpando histórico de palavras usadas (${usedWords.length} palavras).`);
      usedWords = [];
    }

    // Gerar palavra secreta usando Groq (evitando palavras já usadas)
    // Tentar até 3 vezes para garantir que não repita
    let secret_word: string;
    let category: string;
    let attempts = 0;
    const maxAttempts = 3;
    
    do {
      const result = await generateSecretWord(gameTheme, usedWords);
      secret_word = result.secret_word;
      category = result.category;
      attempts++;
      
      // Se a palavra já foi usada, tentar novamente
      if (usedWords.includes(secret_word)) {
        console.log(`[WORD VALIDATION] Palavra "${secret_word}" já foi usada. Tentativa ${attempts}/${maxAttempts}.`);
        if (attempts >= maxAttempts) {
          // Se esgotou tentativas, limpar histórico e tentar uma última vez
          console.log(`[WORD VALIDATION] Esgotadas tentativas. Limpando histórico e tentando novamente.`);
          usedWords = [];
          const finalResult = await generateSecretWord(gameTheme, []);
          secret_word = finalResult.secret_word;
          category = finalResult.category;
          break;
        }
      } else {
        // Palavra válida encontrada
        break;
      }
    } while (attempts < maxAttempts);

    // ============================================
    // LÓGICA DE ATRIBUIÇÃO DE PAPÉIS (ROLE ASSIGNMENT)
    // ============================================
    
    // a) Validação da Sala (já feita acima)
    const totalPlayers = players.length;
    
    // b) Sorteio da Palavra (já feito acima - secret_word e category)
    
    // c) Sorteio do(s) Impostor(es) ID(s) - Smart Shuffle
    const lastImpostorIds = roomData?.lastImpostorIds || [];
    
    // Criar array de IDs de jogadores candidatos a impostor
    const candidateIds = players.map((p: any) => p.id);
    
    // Selecionar impostores evitando repetição da última partida
    let selectedImpostorIds: string[] = [];
    let rerollAttempts = 0;
    const maxRerollAttempts = 10;
    
    do {
      // Criar cópia dos candidatos e embaralhar
      const shuffledCandidates = [...candidateIds];
      for (let i = shuffledCandidates.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffledCandidates[i], shuffledCandidates[j]] = [shuffledCandidates[j], shuffledCandidates[i]];
      }
      
      // Selecionar os primeiros N como impostores
      selectedImpostorIds = shuffledCandidates.slice(0, numImpostors);
      
      // Verificar se há sobreposição com última partida
      const hasOverlap = lastImpostorIds.length > 0 && 
                         selectedImpostorIds.some((id: string) => lastImpostorIds.includes(id)) &&
                         selectedImpostorIds.length < totalPlayers;
      
      if (hasOverlap && rerollAttempts < maxRerollAttempts) {
        rerollAttempts++;
        console.log(`[SMART SHUFFLE] Reroll ${rerollAttempts}/${maxRerollAttempts}: Impostor anterior detectado. Reembaralhando...`);
      } else {
        if (rerollAttempts > 0) {
          console.log(`[SMART SHUFFLE] Sucesso após ${rerollAttempts} reroll(s).`);
        }
        break;
      }
    } while (rerollAttempts < maxRerollAttempts);
    
    // Debug: Log do(s) impostor(es) selecionado(s)
    console.log(`[ROLE ASSIGNMENT] Impostor(es) selecionado(s): ${selectedImpostorIds.join(", ")}`);
    
    // d) Mapeamento dos Jogadores - EXPLÍCITO E À PROVA DE FALHAS
    const now = Date.now();
    const updatedPlayers = players.map((player: any) => {
      const isImpostor = selectedImpostorIds.includes(player.id); // Comparação direta
      
      return {
        ...player,
        role: isImpostor ? 'impostor' : 'citizen', // Força o papel explicitamente
        lastHeartbeat: now, // Reset para evitar kick inicial
      };
    });
    
    // Validação final: garantir que temos exatamente numImpostors
    const impostorCount = updatedPlayers.filter((p: any) => p.role === 'impostor').length;
    if (impostorCount !== numImpostors) {
      console.error(`[ROLE ASSIGNMENT] ERRO: Esperado ${numImpostors} impostor(es), encontrado ${impostorCount}`);
      throw new Error(`Falha crítica na atribuição de papéis. Esperado: ${numImpostors}, Gerado: ${impostorCount}`);
    }
    
    console.log(`[ROLE ASSIGNMENT] Jogadores: ${totalPlayers}, Impostores: ${impostorCount} ✅`);
    
    // e) Definição da Ordem de Fala (turnOrder)
    const turnOrder = [...updatedPlayers];
    // Embaralhar usando Fisher-Yates
    for (let i = turnOrder.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [turnOrder[i], turnOrder[j]] = [turnOrder[j], turnOrder[i]];
    }
    
    // Smart Shuffle de Turno: Garantir que o mesmo jogador não comece consecutivamente
    const lastStarterId = roomData?.lastStarterId;
    if (lastStarterId && turnOrder.length > 1 && turnOrder[0].id === lastStarterId) {
      const firstPlayer = turnOrder.shift();
      if (firstPlayer) {
        turnOrder.push(firstPlayer);
      }
      console.log(`[TURN ORDER] Jogador ${lastStarterId} estava no início. Movido para o final.`);
    }
    
    const turnOrderIds = turnOrder.map((p: any) => p.id);
    const newStarterId = turnOrderIds[0];
    
    // Adicionar a nova palavra ao array de palavras usadas
    const updatedUsedWords = [...usedWords, secret_word];
    
    // Extrair IDs dos novos impostores para o próximo Smart Shuffle
    const newImpostorIds = selectedImpostorIds;

    // Atualizar sala com dados do jogo
    await updateDoc(roomRef, {
      gameStarted: true,
      status: "playing",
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
      players: updatedPlayers,
      usedWords: updatedUsedWords,
      lastImpostorIds: newImpostorIds, // Salvar para evitar repetição na próxima partida
      turnOrder: turnOrderIds, // Ordem de fala embaralhada
      lastStarterId: newStarterId, // Salvar quem começou esta rodada para próxima partida
      startedAt: new Date().toISOString(),
      lastGameStartedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Erro ao iniciar jogo:", error);
    throw error;
  }

  // REDIRECT FORA DO TRY/CATCH - crítico para funcionar corretamente
  // O redirect lança um erro especial que o Next.js captura para navegação
  // Se estiver dentro do try/catch, será tratado como erro comum
  redirect(`/game/${roomId}`);
}

export async function removePlayer(roomId: string, playerIdToRemove: string) {
  try {
    const roomRef = doc(db, "rooms", roomId);
    
    // Usar transaction para garantir consistência
    await runTransaction(db, async (transaction) => {
      const roomSnap = await transaction.get(roomRef);

      if (!roomSnap.exists()) {
        throw new Error("Sala não encontrada");
      }

      const roomData = roomSnap.data();
      const players = roomData?.players || [];
      
      // Encontrar o jogador a ser removido
      const playerToRemove = players.find((p: any) => p.id === playerIdToRemove);
      if (!playerToRemove) {
        throw new Error("Jogador não encontrado na sala");
      }
      
      // 1. Filtrar o jogador a ser removido
      const novosJogadores = players.filter((player: any) => player.id !== playerIdToRemove);
      
      // Verificar se o jogo está em andamento e se o jogador removido era o último impostor
      const gameStatus = roomData?.status;
      const isGameActive = gameStatus === "playing" || gameStatus === "voting";
      
      let updateData: any = {
        players: novosJogadores,
      };
      
      if (isGameActive && playerToRemove.role === "impostor") {
        // Verificar quantos impostores ainda estão vivos
        const aliveImpostors = novosJogadores.filter((p: any) => {
          const isImpostor = p.role === "impostor";
          const isDead = (roomData?.deadPlayerIds || []).includes(p.id);
          return isImpostor && !isDead;
        });
        
        // Se não há mais impostores vivos, cidadãos vencem
        if (aliveImpostors.length === 0) {
          updateData.status = "finished";
          updateData.winner = "citizens";
          updateData.deadPlayerIds = [...(roomData?.deadPlayerIds || []), playerIdToRemove];
        }
      }

      // 2. Verificação de Sala Vazia (CRÍTICO)
      if (novosJogadores.length === 0) {
        // Sala vazia: deletar o documento inteiro
        transaction.delete(roomRef);
        console.log(`[CLEANUP] Sala ${roomId} deletada automaticamente (sem jogadores)`);
        return; // Não fazer update
      }

      // 3. Caso Sobrem Jogadores: atualizar normalmente
      let hostId = roomData?.hostId;
      
      // Se o jogador removido era o Host, passar liderança para o primeiro jogador restante
      if (hostId === playerIdToRemove) {
        hostId = novosJogadores[0].id;
        // Atualizar o flag isHost nos jogadores
        novosJogadores.forEach((player: any, index: number) => {
          player.isHost = index === 0;
        });
      }

      // Atualizar sala removendo o jogador (mesclar updateData com hostId)
      transaction.update(roomRef, {
        ...updateData,
        players: updateData.players || novosJogadores,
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
    const roomSnap = await getDoc(roomRef);

    if (!roomSnap.exists()) {
      throw new Error("Sala não encontrada");
    }

    const roomData = roomSnap.data();
    const players = roomData?.players || [];

    // Remover roles dos jogadores, mas manter os jogadores na sala
    const playersWithoutRoles = players.map((player: any) => {
      const { role, ...playerWithoutRole } = player;
      return playerWithoutRole;
    });

    // Resetar o jogo: limpar dados do jogo e voltar para waiting
    // NOTA: NÃO limpamos lastImpostorIds e usedWords aqui para manter a memória entre partidas
    await updateDoc(roomRef, {
      gameStarted: false,
      status: "waiting",
      theme: null,
      secretWord: null,
      category: null,
      players: playersWithoutRoles,
      startedAt: null,
      // Limpar campos de votação e jogo
      deadPlayerIds: [],
      wrongGuesses: 0,
      voteRequests: [],
      votes: {},
      winner: null,
      lastEliminationMessage: null,
      numImpostors: null,
      maxGuesses: null,
      // lastImpostorIds e usedWords são mantidos para Smart Shuffle
    });

    return { success: true };
  } catch (error) {
    console.error("Erro ao resetar jogo:", error);
    throw error;
  }
}

/**
 * Sistema de Heartbeat - Apenas registra presença (sem auto-kick)
 * @param roomId - ID da sala
 * @param playerId - ID do jogador
 */
export async function sendHeartbeat(roomId: string, playerId: string) {
  try {
    const roomRef = doc(db, "rooms", roomId);
    const roomSnap = await getDoc(roomRef);

    if (!roomSnap.exists()) {
      return { success: false, error: "Sala não encontrada" };
    }

    const roomData = roomSnap.data();
    const players = roomData?.players || [];
    
    // Encontrar o jogador e atualizar seu heartbeat
    const playerIndex = players.findIndex((p: any) => p.id === playerId);
    
    if (playerIndex === -1) {
      return { success: false, error: "Jogador não encontrado na sala" };
    }

    const now = Date.now();
    const updatedPlayers = [...players];
    updatedPlayers[playerIndex] = {
      ...updatedPlayers[playerIndex],
      lastHeartbeat: now,
    };

    // Apenas atualizar o heartbeat, sem remover jogadores ou abortar jogo
    await updateDoc(roomRef, {
      players: updatedPlayers,
    });

    return { success: true };
  } catch (error) {
    console.error("Erro ao enviar heartbeat:", error);
    throw error;
  }
}

