"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface MeshParticipant {
  id: string;
  name: string;
  stream?: MediaStream;
}

interface PeerState {
  pc: RTCPeerConnection;
  makingOffer: boolean;
  ignoreOffer: boolean;
  pendingIce: RTCIceCandidateInit[];
}

interface UsePeerMeshOptions {
  /** Full signaling WebSocket URL, or null when not joined. */
  wsUrl: string | null;
  /** Unique per-tab peer id (userId + session suffix) so the same account
   *  in two tabs/devices does not collide with itself. */
  selfId: string;
  /** Media kinds this channel negotiates even before local tracks exist. */
  kinds: Array<"audio" | "video">;
  getName: (peerId: string) => string;
}

/**
 * STUN always; TURN only when configured via env. The previously hardcoded
 * public TURN (numb.viagenie.ca) is dead and its credentials were public,
 * so it was removed. Set NEXT_PUBLIC_TURN_URL / _USERNAME / _CREDENTIAL
 * (e.g. from a free TURN provider) for users behind strict NATs.
 */
function iceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ];
  const turnUrl = process.env.NEXT_PUBLIC_TURN_URL;
  if (turnUrl) {
    servers.push({
      urls: turnUrl,
      username: process.env.NEXT_PUBLIC_TURN_USERNAME,
      credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL,
    });
  }
  return servers;
}

/**
 * Full-mesh WebRTC with "perfect negotiation":
 * - existing members offer to a new joiner (server sends join/peers),
 * - offer collisions (glare) resolve via polite/impolite rollback,
 * - ICE candidates arriving before the remote description are queued,
 * - adding/replacing local tracks renegotiates via onnegotiationneeded,
 * - leave/disconnect closes the peer and removes its tile.
 */
export function usePeerMesh({ wsUrl, selfId, kinds, getName }: UsePeerMeshOptions) {
  const [participants, setParticipants] = useState<MeshParticipant[]>([]);
  const [localStream, setLocalStreamState] = useState<MediaStream | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const peersRef = useRef<Map<string, PeerState>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(null);
  const getNameRef = useRef(getName);
  getNameRef.current = getName;
  const kindsRef = useRef(kinds);
  kindsRef.current = kinds;

  const send = useCallback((msg: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }, []);

  const upsertParticipant = useCallback((id: string, stream?: MediaStream) => {
    setParticipants((prev) => {
      const existing = prev.find((p) => p.id === id);
      if (!existing) {
        return [...prev, { id, name: getNameRef.current(id), stream }];
      }
      if (stream) {
        // Always refresh: a new track may have been added to the same
        // MediaStream object (e.g. camera turned on after audio).
        return prev.map((p) => (p.id === id ? { ...p, stream } : p));
      }
      return prev;
    });
  }, []);

  const removePeer = useCallback((peerId: string) => {
    const peer = peersRef.current.get(peerId);
    if (peer) {
      peer.pc.onnegotiationneeded = null;
      peer.pc.onicecandidate = null;
      peer.pc.ontrack = null;
      peer.pc.close();
      peersRef.current.delete(peerId);
    }
    setParticipants((prev) => prev.filter((p) => p.id !== peerId));
  }, []);

  /** Attach current local tracks to a peer, reusing senders by kind. */
  const syncLocalTracks = useCallback((pc: RTCPeerConnection) => {
    const stream = localStreamRef.current;
    for (const kind of kindsRef.current) {
      const track = stream?.getTracks().find((t) => t.kind === kind) ?? null;
      const sender = pc.getSenders().find((s) => s.track?.kind === kind)
        ?? pc.getTransceivers().find((t) => t.receiver.track.kind === kind)?.sender;
      if (sender) {
        if (sender.track !== track) void sender.replaceTrack(track);
      } else if (track && stream) {
        pc.addTrack(track, stream);
      } else {
        // Negotiate the m-line now (recv-capable) so a peer who joins
        // before turning camera/mic on can still receive media later
        // via replaceTrack without a broken empty offer.
        pc.addTransceiver(kind, { direction: "sendrecv" });
      }
    }
  }, []);

  const ensurePeer = useCallback(
    (peerId: string): PeerState => {
      const existing = peersRef.current.get(peerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: iceServers() });
      const peer: PeerState = { pc, makingOffer: false, ignoreOffer: false, pendingIce: [] };
      peersRef.current.set(peerId, peer);

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          send({ type: "ice", candidate: event.candidate.toJSON(), from: selfId, to: peerId });
        }
      };

      pc.ontrack = (event) => {
        const stream = event.streams[0] ?? new MediaStream([event.track]);
        upsertParticipant(peerId, stream);
      };

      pc.onnegotiationneeded = async () => {
        if (peer.makingOffer || pc.signalingState !== "stable") return;
        try {
          peer.makingOffer = true;
          await pc.setLocalDescription();
          if (pc.localDescription) {
            send({ type: "offer", sdp: pc.localDescription.toJSON(), from: selfId, to: peerId });
          }
        } catch (err) {
          console.error("Negotiation failed:", err);
        } finally {
          peer.makingOffer = false;
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed") {
          // Try ICE restart before giving up on the peer.
          try { pc.restartIce(); } catch { removePeer(peerId); }
        } else if (pc.connectionState === "closed") {
          removePeer(peerId);
        }
      };

      syncLocalTracks(pc);
      upsertParticipant(peerId);
      return peer;
    },
    [selfId, send, syncLocalTracks, upsertParticipant, removePeer]
  );

  /** Force an offer even if negotiationneeded would not fire (rejoin). */
  const negotiate = useCallback(
    async (peerId: string) => {
      const peer = ensurePeer(peerId);
      syncLocalTracks(peer.pc);
      if (peer.makingOffer || peer.pc.signalingState !== "stable") return;
      try {
        peer.makingOffer = true;
        await peer.pc.setLocalDescription();
        if (peer.pc.localDescription) {
          send({ type: "offer", sdp: peer.pc.localDescription.toJSON(), from: selfId, to: peerId });
        }
      } catch (err) {
        console.error("Offer failed:", err);
      } finally {
        peer.makingOffer = false;
      }
    },
    [ensurePeer, selfId, send, syncLocalTracks]
  );

  const flushIce = useCallback(async (peer: PeerState) => {
    const queued = peer.pendingIce.splice(0);
    for (const candidate of queued) {
      try {
        await peer.pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.warn("Queued ICE candidate rejected:", err);
      }
    }
  }, []);

  const handleMessage = useCallback(
    async (event: MessageEvent) => {
      let data: {
        type?: string; from?: string; to?: string;
        sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit;
        peers?: string[];
      };
      try {
        data = JSON.parse(event.data as string);
      } catch {
        return;
      }
      const { type, from, to, sdp, candidate } = data;
      if (!from || from === selfId) return;
      if (to && to !== selfId) return;

      try {
        if (type === "peers" && Array.isArray(data.peers)) {
          // We just joined: show tiles for everyone already here.
          // Existing members receive "join" and send us offers.
          data.peers.filter((id) => id !== selfId).forEach((id) => upsertParticipant(id));
          return;
        }
        if (type === "join") {
          // Someone new joined: we (existing member) offer to them.
          await negotiate(from);
          return;
        }
        if (type === "leave") {
          removePeer(from);
          return;
        }
        if (type === "offer" && sdp) {
          const peer = ensurePeer(from);
          const polite = selfId < from;
          const collision = peer.makingOffer || peer.pc.signalingState !== "stable";
          peer.ignoreOffer = !polite && collision;
          if (peer.ignoreOffer) return;
          if (collision) {
            await peer.pc.setLocalDescription({ type: "rollback" });
          }
          await peer.pc.setRemoteDescription(new RTCSessionDescription(sdp));
          await flushIce(peer);
          syncLocalTracks(peer.pc);
          await peer.pc.setLocalDescription();
          if (peer.pc.localDescription) {
            send({ type: "answer", sdp: peer.pc.localDescription.toJSON(), from: selfId, to: from });
          }
          return;
        }
        if (type === "answer" && sdp) {
          const peer = peersRef.current.get(from);
          if (peer && peer.pc.signalingState === "have-local-offer") {
            await peer.pc.setRemoteDescription(new RTCSessionDescription(sdp));
            await flushIce(peer);
          }
          return;
        }
        if (type === "ice" && candidate) {
          const peer = ensurePeer(from);
          if (!peer.pc.remoteDescription) {
            peer.pendingIce.push(candidate);
          } else {
            try {
              await peer.pc.addIceCandidate(new RTCIceCandidate(candidate));
            } catch (err) {
              if (!peer.ignoreOffer) console.warn("ICE candidate rejected:", err);
            }
          }
        }
      } catch (err) {
        console.error("Signaling error:", err);
      }
    },
    [selfId, ensurePeer, negotiate, removePeer, send, syncLocalTracks, upsertParticipant, flushIce]
  );

  // Signaling socket lifecycle: depends only on the URL, never on local
  // stream state, so toggling camera/mic cannot tear down the call.
  useEffect(() => {
    if (!wsUrl) return;
    const ws = new WebSocket(wsUrl);
    const peers = peersRef.current;
    wsRef.current = ws;
    ws.onmessage = (event) => void handleMessage(event);
    ws.onerror = () => console.error("Signaling WebSocket error");
    return () => {
      ws.onmessage = null;
      ws.close();
      if (wsRef.current === ws) wsRef.current = null;
      peers.forEach((peer) => peer.pc.close());
      peers.clear();
      setParticipants([]);
    };
  }, [wsUrl, handleMessage]);

  /** Set/replace the local media stream and push tracks to all peers. */
  const setLocalStream = useCallback(
    (stream: MediaStream | null) => {
      localStreamRef.current = stream;
      setLocalStreamState(stream);
      peersRef.current.forEach((peer) => syncLocalTracks(peer.pc));
    },
    [syncLocalTracks]
  );

  const leave = useCallback(() => {
    wsRef.current?.close();
    wsRef.current = null;
    peersRef.current.forEach((peer) => peer.pc.close());
    peersRef.current.clear();
    setParticipants([]);
  }, []);

  return { participants, localStream, setLocalStream, leave };
}

/** Per-tab peer id so the same account can join from two tabs/devices. */
export function makePeerId(userId: string): string {
  return `${userId}~${Math.random().toString(36).slice(2, 9)}`;
}

export function baseUserId(peerId: string): string {
  return peerId.split("~")[0];
}
