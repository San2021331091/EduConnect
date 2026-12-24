package realtime

import "github.com/gofiber/websocket/v2"

// VideoWebSocket handles video-channel signaling.
// Route: /ws/video/:channelId/:userId (userId = unique per-tab peer id)
func VideoWebSocket(c *websocket.Conn) {
	runSignaling("video", c)
}
