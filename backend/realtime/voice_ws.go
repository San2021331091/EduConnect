package realtime

import "github.com/gofiber/websocket/v2"

// VoiceWebSocket handles voice-channel signaling.
// Route: /ws/voice/:channelId/:userId (userId = unique per-tab peer id).
// Previously this route had no user id, so the server could not tell
// members who left and ghost participants stayed in the channel.
func VoiceWebSocket(c *websocket.Conn) {
	runSignaling("voice", c)
}
