"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useGameStore } from "@/lib/store";
import { joinRoom } from "@/app/actions/game";

export default function JoinPage() {
  const params = useParams();
  const router = useRouter();
  const roomId = params.roomId as string;
  const [playerName, setPlayerName] = useState("");
  const [isJoining, setIsJoining] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const { setRoomId } = useGameStore();

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.focus();
    }
  }, []);

  const handleJoin = async () => {
    if (!playerName.trim() || isJoining) return;

    setIsJoining(true);
    setErrorMessage("");
    setRoomId(roomId);

    try {
      const playerId = `player_${Date.now()}`;
      localStorage.setItem(`player_${roomId}`, playerId);

      await joinRoom(roomId, playerId, playerName.trim());

      router.push(`/lobby/${roomId}`);
      setTimeout(() => {
        window.location.href = `/lobby/${roomId}`;
      }, 500);
    } catch (error: any) {
      console.error("Erro ao entrar na sala:", error);
      localStorage.removeItem(`player_${roomId}`);
      setErrorMessage(error.message || "Erro ao entrar na sala");
      setIsJoining(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <Card className="w-full max-w-md bg-[#0a0a0a] border-gray-800">
        <CardHeader>
          <CardTitle className="text-white">Entrar na Sala</CardTitle>
          <CardDescription className="text-gray-400">
            Sala: {roomId}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <label className="text-sm text-gray-400 mb-2 block">Código da Sala</label>
            <Input
              type="text"
              value={roomId}
              readOnly
              disabled
              className="bg-black border-gray-700 text-gray-500 cursor-not-allowed"
            />
          </div>
          <div>
            <label className="text-sm text-gray-400 mb-2 block">Seu Nickname</label>
            <Input
              ref={inputRef}
              type="text"
              placeholder="Digite seu nome"
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && playerName.trim()) {
                  handleJoin();
                }
              }}
              className="bg-black border-gray-700 text-white placeholder:text-gray-500 focus:border-red-600"
            />
          </div>
          {errorMessage && (
            <p className="text-sm text-red-500 text-center">{errorMessage}</p>
          )}
          <Button
            onClick={handleJoin}
            className="w-full bg-red-600 hover:bg-red-700 text-white"
            disabled={!playerName.trim() || isJoining}
          >
            {isJoining ? "Entrando..." : "Entrar na Sala"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
