"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Mic, MicOff, Video, VideoOff, Phone, PhoneOff } from "lucide-react";
import { Server } from "@/app/model/server/server";
import { usePeerMesh, makePeerId, baseUserId } from "./usePeerMesh";

interface VideoChannelProps {
  channelId: string;
  userId: string; // current logged-in user ID
  server: Server;
}

const VideoChannel = ({ channelId, userId, server }: VideoChannelProps) => {
  const [joined, setJoined] = useState(true);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [isMicOn, setIsMicOn] = useState(true);
  const [callDuration, setCallDuration] = useState(0);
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
      joined && channelId
        ? `${process.env.NEXT_PUBLIC_FIBER_WEBSOCKET_URL}/ws/video/${channelId}/${selfId}`
        : null,
    [joined, channelId, selfId]
  );

  const { participants, localStream, setLocalStream, leave } = usePeerMesh({
    wsUrl,
    selfId,
    kinds: ["audio", "video"],
    getName,
  });

  const localStreamRef = useRef<MediaStream | null>(null);
  useEffect(() => {
    localStreamRef.current = localStream;
  }, [localStream]);

  const stopLocalTracks = useCallback(() => {
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    setLocalStream(null);
  }, [setLocalStream]);

  /* ================= CAMERA / MIC ================= */
  const toggleCamera = async () => {
    setMediaError(null);
    if (!isCameraOn) {
      try {
        const mediaStream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });
        mediaStream.getAudioTracks().forEach((t) => (t.enabled = isMicOn));
        // Replace tracks on every existing peer + renegotiate, so people
        // already in the channel actually start seeing/hearing us.
        localStreamRef.current?.getTracks().forEach((t) => t.stop());
        setLocalStream(mediaStream);
        setIsCameraOn(true);
        if (!joined) setJoined(true);
      } catch {
        setMediaError("Camera/microphone access denied. Please allow permission and try again.");
      }
    } else {
      // Camera off: stop only the video track, keep audio flowing.
      const stream = localStreamRef.current;
      if (stream) {
        stream.getVideoTracks().forEach((t) => {
          t.stop();
          stream.removeTrack(t);
        });
        setLocalStream(new MediaStream(stream.getTracks()));
      }
      setIsCameraOn(false);
    }
  };

  const toggleMic = async () => {
    const stream = localStreamRef.current;
    const audioTracks = stream?.getAudioTracks() ?? [];
    if (audioTracks.length > 0) {
      const next = !isMicOn;
      audioTracks.forEach((t) => (t.enabled = next));
      setIsMicOn(next);
      return;
    }
    // No local stream yet: acquire audio-only so mic works without camera.
    try {
      const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const merged = new MediaStream([
        ...(stream?.getTracks() ?? []),
        ...audioStream.getAudioTracks(),
      ]);
      setLocalStream(merged);
      setIsMicOn(true);
      if (!joined) setJoined(true);
    } catch {
      setMediaError("Microphone access denied. Please allow permission and try again.");
    }
  };

  const hangUp = () => {
    stopLocalTracks();
    leave();
    setJoined(false);
    setIsCameraOn(false);
    setCallDuration(0);
  };

  const rejoin = () => {
    setCallDuration(0);
    setJoined(true);
  };

  /* ================= TIMER ================= */
  useEffect(() => {
    if (!joined) return;
    const timer = window.setInterval(() => setCallDuration((prev) => prev + 1), 1000);
    return () => window.clearInterval(timer);
  }, [joined]);

  // Stop camera/mic when leaving the channel page entirely.
  useEffect(() => {
    return () => {
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const selfName = getName(selfId);

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-wrap content-start items-start justify-center gap-3 overflow-y-auto p-3 pb-28 text-white sm:p-4 sm:pb-28">
      {joined && (
        <div className="absolute top-3 left-1/2 z-10 -translate-x-1/2 rounded bg-black/50 px-3 py-1 text-sm font-medium whitespace-nowrap sm:top-4 sm:px-4 sm:text-lg">
          Call Duration: {Math.floor(callDuration / 60).toString().padStart(2, "0")}:
          {(callDuration % 60).toString().padStart(2, "0")}
        </div>
      )}

      {mediaError && (
        <div className="w-full max-w-3xl rounded bg-red-900/70 px-3 py-2 text-center text-sm">
          {mediaError}
        </div>
      )}

      {!joined && (
        <div className="flex w-full flex-col items-center gap-3 pt-16 text-center">
          <p className="text-sm text-gray-300">You left the video channel.</p>
          <Button className="min-h-11 rounded-full px-6" onClick={rejoin}>
            <Phone className="mr-2 h-4 w-4" /> Rejoin
          </Button>
        </div>
      )}

      {joined && (
        <>
          {/* Local tile: always visible (was hidden before, so users
              could never see themselves). */}
          <div className="relative aspect-video w-full max-w-3xl overflow-hidden rounded-xl bg-gray-900 shadow-lg lg:basis-[calc(50%-0.375rem)]">
            <div className="absolute top-2 left-2 z-10 rounded bg-black bg-opacity-50 px-2 py-1 text-sm font-semibold">
              {selfName} (You)
            </div>
            {isCameraOn && localStream ? (
              <video
                autoPlay
                muted
                playsInline
                ref={(el) => {
                  if (el && el.srcObject !== localStream) el.srcObject = localStream;
                }}
                className="h-full w-full -scale-x-100 object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gray-700 text-3xl font-semibold sm:text-4xl">
                {selfName.charAt(0).toUpperCase()}
              </div>
            )}
          </div>

          {participants.map((p) => (
            <div
              key={p.id}
              className="relative aspect-video w-full max-w-3xl overflow-hidden rounded-xl bg-gray-900 shadow-lg lg:basis-[calc(50%-0.375rem)]"
            >
              <div className="absolute top-2 left-2 z-10 rounded bg-black bg-opacity-50 px-2 py-1 text-sm font-semibold">
                {p.name}
              </div>
              {p.stream && p.stream.getVideoTracks().length > 0 ? (
                <video
                  autoPlay
                  playsInline
                  ref={(el) => {
                    if (el && el.srcObject !== p.stream) {
                      el.srcObject = p.stream ?? null;
                      void el.play().catch(() => undefined);
                    }
                  }}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gray-700 text-3xl font-semibold sm:text-4xl">
                  {p.name.charAt(0).toUpperCase()}
                  {p.stream && (
                    <audio
                      autoPlay
                      ref={(el) => {
                        if (el && el.srcObject !== p.stream) {
                          el.srcObject = p.stream ?? null;
                          void el.play().catch(() => undefined);
                        }
                      }}
                    />
                  )}
                </div>
              )}
            </div>
          ))}
        </>
      )}

      <div className="absolute bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-1/2 flex -translate-x-1/2 gap-4 sm:gap-6">
        <Button size="icon" className="size-12 rounded-full" onClick={toggleMic} aria-label="Toggle microphone">
          {isMicOn ? <Mic /> : <MicOff />}
        </Button>
        <Button size="icon" className="size-12 rounded-full" onClick={toggleCamera} aria-label="Toggle camera">
          {isCameraOn ? <Video /> : <VideoOff />}
        </Button>
        <Button
          size="icon"
          className="size-12 rounded-full"
          variant="destructive"
          onClick={joined ? hangUp : rejoin}
          aria-label={joined ? "Leave call" : "Rejoin call"}
        >
          {joined ? <PhoneOff /> : <Phone />}
        </Button>
      </div>
    </div>
  );
};

export default VideoChannel;
