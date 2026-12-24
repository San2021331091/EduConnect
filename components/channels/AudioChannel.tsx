'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { Mic, MicOff, Phone, PhoneOff } from "lucide-react";
import { Server } from "@/app/model/server/server";
import { usePeerMesh, makePeerId, baseUserId } from "./usePeerMesh";

interface AudioChannelProps {
  channelId: string;
  userId: string;
  server: Server;
}

const AudioChannel: React.FC<AudioChannelProps> = ({ channelId, userId, server }) => {
  const [isMicOn, setIsMicOn] = useState(false);
  const [isCallActive, setIsCallActive] = useState(false);
  const [callDuration, setCallDuration] = useState(0);
  const [mutedPeers, setMutedPeers] = useState<Set<string>>(new Set());
  const [mediaError, setMediaError] = useState<string | null>(null);

  // Unique per-tab peer id: same account in two tabs no longer collides.
  const [selfId] = useState(() => makePeerId(userId));

  const getName = useCallback(
    (peerId: string) => {
      const member = server.members.find((m) => m.profile?.userID === baseUserId(peerId));
      return member?.profile?.name || member?.role || "Unknown";
    },
    [server]
  );

  const wsUrl = useMemo(
    () =>
      isCallActive && channelId
        ? `${process.env.NEXT_PUBLIC_FIBER_WEBSOCKET_URL}/ws/voice/${channelId}/${selfId}`
        : null,
    [isCallActive, channelId, selfId]
  );

  const { participants, localStream, setLocalStream, leave } = usePeerMesh({
    wsUrl,
    selfId,
    kinds: ["audio"],
    getName,
  });

  const localStreamRef = useRef<MediaStream | null>(null);
  useEffect(() => {
    localStreamRef.current = localStream;
  }, [localStream]);

  /* ================= TOGGLE MICROPHONE ================= */
  const toggleMic = async () => {
    setMediaError(null);
    const stream = localStreamRef.current;
    const audioTracks = stream?.getAudioTracks() ?? [];

    if (audioTracks.length > 0) {
      // Mute/unmute by enabling/disabling the existing track. Stopping
      // and re-adding tracks (old code) broke renegotiation and left
      // duplicate senders behind.
      const next = !isMicOn;
      audioTracks.forEach((t) => (t.enabled = next));
      setIsMicOn(next);
      return;
    }

    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Pushes the track to every existing peer and renegotiates, so
      // people already in the call start hearing us.
      setLocalStream(mediaStream);
      setIsMicOn(true);
    } catch {
      setMediaError("Microphone access denied. Please allow permission and try again.");
    }
  };

  /* ================= START / END CALL ================= */
  const startCall = () => {
    if (isCallActive) return;
    setCallDuration(0);
    setIsCallActive(true);
  };

  const endCall = () => {
    leave();
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    setLocalStream(null);
    setIsMicOn(false);
    setIsCallActive(false);
    setCallDuration(0);
    setMutedPeers(new Set());
  };

  const toggleMuteParticipant = (id: string) => {
    setMutedPeers((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60).toString().padStart(2, "0");
    const s = (seconds % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  };

  /* Timer depends only on call state — the old cleanup effect depended
     on `stream`, so turning the mic on closed every peer + socket. */
  useEffect(() => {
    if (!isCallActive) return;
    const timer = window.setInterval(() => setCallDuration((prev) => prev + 1), 1000);
    return () => window.clearInterval(timer);
  }, [isCallActive]);

  // Stop mic when leaving the channel page entirely.
  useEffect(() => {
    return () => {
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const selfName = getName(selfId);
  const allParticipants = isCallActive
    ? [{ id: selfId, name: `${selfName} (You)`, stream: undefined }, ...participants]
    : [];

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-gray-900 text-white">
      {/* HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-700 p-3 sm:p-4">
        <h2 className="text-lg font-semibold">🎤 Voice Channel</h2>
        <div className="flex flex-wrap items-center gap-2">
          {isCallActive && <span className="text-sm">{formatTime(callDuration)}</span>}
          <Button size="sm" className="min-h-11" variant={isMicOn ? "destructive" : "secondary"} onClick={toggleMic}>
            {isMicOn ? <Mic className="w-4 h-4 mr-1" /> : <MicOff className="w-4 h-4 mr-1" />}
            {isMicOn ? "Mic On" : "Mic Off"}
          </Button>
          {!isCallActive ? (
            <Button size="sm" className="min-h-11" variant="outline" onClick={startCall}>
              <Phone className="w-4 h-4 mr-1" /> Start Call
            </Button>
          ) : (
            <Button size="sm" className="min-h-11" variant="destructive" onClick={endCall}>
              <PhoneOff className="w-4 h-4 mr-1" /> End Call
            </Button>
          )}
        </div>
      </div>

      {mediaError && (
        <div className="bg-red-900/70 px-3 py-2 text-center text-sm">{mediaError}</div>
      )}

      {/* PARTICIPANTS */}
      <ScrollArea className="min-h-0 flex-1 space-y-3 p-3 sm:p-4">
        {allParticipants.length === 0 ? (
          <p className="text-sm text-gray-400">No one is in the channel yet 🎧</p>
        ) : (
          allParticipants.map(p => (
            <div key={p.id} className="flex items-center justify-between gap-3 p-2 rounded-md hover:bg-gray-800/50 transition">
              <div className="flex min-w-0 items-center gap-2">
                <Avatar className="h-10 w-10">
                  <AvatarFallback>{p.name?.charAt(0).toUpperCase()}</AvatarFallback>
                </Avatar>
                <span className="truncate text-sm font-medium">{p.name}</span>

                {/* Render remote audio */}
                {p.stream && (
                  <audio
                    autoPlay
                    ref={el => {
                      if (el) {
                        if (el.srcObject !== p.stream) el.srcObject = p.stream ?? null;
                        el.muted = mutedPeers.has(p.id);
                        void el.play().catch(() => undefined);
                      }
                    }}
                  />
                )}
              </div>
              {p.id !== selfId && (
                <Button
                  size="icon"
                  variant={mutedPeers.has(p.id) ? "destructive" : "secondary"}
                  onClick={() => toggleMuteParticipant(p.id)}
                  aria-label={`Mute or unmute ${p.name}`}
                >
                  {mutedPeers.has(p.id) ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </Button>
              )}
            </div>
          ))
        )}
      </ScrollArea>
    </div>
  );
};

export default AudioChannel;
