package realtime

import (
	"log"
	"sync"

	"github.com/gofiber/websocket/v2"
)

// signalingRoom is one voice/video channel: connection -> peer id.
// The peer id is unique per tab (userId~session), so the same account
// can join from two tabs/devices without colliding with itself.
type signalingRoom struct {
	conns map[*websocket.Conn]string
}

var (
	roomsMu  sync.Mutex
	rooms    = make(map[string]*signalingRoom)
	writeMu  sync.Mutex // serializes WriteJSON across goroutines
)

func roomKey(kind, channelID string) string { return kind + ":" + channelID }

// writeJSON sends one message; all writes are serialized because
// websocket.Conn is not safe for concurrent writes.
func writeJSON(c *websocket.Conn, msg interface{}) {
	writeMu.Lock()
	defer writeMu.Unlock()
	if err := c.WriteJSON(msg); err != nil {
		log.Println("WriteJSON error:", err)
	}
}

// runSignaling is the shared voice/video signaling loop.
//
// Protocol (server-generated):
//   - to the new joiner:  {"type":"peers","from":"server","peers":[...]}
//     so it can render tiles for everyone already in the channel.
//   - to existing peers:  {"type":"join","from":<newPeerId>}
//     existing members then send WebRTC offers to the joiner.
//   - on disconnect:      {"type":"leave","from":<peerId>}
//
// Client messages (offer/answer/ice) are forwarded ONLY to the
// connection whose peer id matches "to" — previously they were
// broadcast to everyone in the room, so in a 3+ person call peers
// received offers/answers/ICE meant for somebody else and the
// negotiation broke. Messages without "to" are broadcast (legacy).
func runSignaling(kind string, c *websocket.Conn) {
	channelID := c.Params("channelId")
	peerID := c.Params("userId")
	key := roomKey(kind, channelID)

	roomsMu.Lock()
	room := rooms[key]
	if room == nil {
		room = &signalingRoom{conns: make(map[*websocket.Conn]string)}
		rooms[key] = room
	}
	existing := make([]string, 0, len(room.conns))
	for _, id := range room.conns {
		existing = append(existing, id)
	}
	room.conns[c] = peerID
	others := make([]*websocket.Conn, 0, len(room.conns))
	for conn := range room.conns {
		if conn != c {
			others = append(others, conn)
		}
	}
	roomsMu.Unlock()

	log.Printf("%s signaling: %s joined channel %s (%d already present)",
		kind, peerID, channelID, len(existing))

	writeJSON(c, map[string]interface{}{
		"type":  "peers",
		"from":  "server",
		"peers": existing,
	})
	for _, conn := range others {
		writeJSON(conn, map[string]interface{}{"type": "join", "from": peerID})
	}

	defer func() {
		roomsMu.Lock()
		delete(room.conns, c)
		remaining := make([]*websocket.Conn, 0, len(room.conns))
		for conn := range room.conns {
			remaining = append(remaining, conn)
		}
		if len(room.conns) == 0 {
			delete(rooms, key)
		}
		roomsMu.Unlock()

		for _, conn := range remaining {
			writeJSON(conn, map[string]interface{}{"type": "leave", "from": peerID})
		}
		log.Printf("%s signaling: %s left channel %s", kind, peerID, channelID)
		c.Close()
	}()

	for {
		var msg map[string]interface{}
		if err := c.ReadJSON(&msg); err != nil {
			break
		}
		// Never trust a client-supplied sender id.
		msg["from"] = peerID

		to, _ := msg["to"].(string)

		roomsMu.Lock()
		targets := make([]*websocket.Conn, 0, len(room.conns))
		for conn, id := range room.conns {
			if conn == c {
				continue
			}
			if to == "" || id == to {
				targets = append(targets, conn)
			}
		}
		roomsMu.Unlock()

		for _, conn := range targets {
			writeJSON(conn, msg)
		}
	}
}
