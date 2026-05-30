const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ noServer: true });

const PORT = process.env.PORT || 3000;

// Serve static files from the 'public' directory
app.use(express.static(path.join(__dirname, 'public')));

// Store application state
let listeners = [];
let clients = new Set();
let adminWs = null;
let webmHeader = null;
let chatHistory = [];
const MAX_CHAT_HISTORY = 50;
let currentMetadata = { title: 'Offline', artist: 'Studio' };

// HTTP Audio Stream Endpoint
app.get('/stream', (req, res) => {
  if (!webmHeader) {
    return res.status(503).send('Stream offline. The host has not started broadcasting yet.');
  }

  // Set response headers for HTTP chunked audio streaming
  res.writeHead(200, {
    'Content-Type': 'audio/webm;codecs=opus',
    'Connection': 'keep-alive',
    'Transfer-Encoding': 'chunked',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    'Pragma': 'no-cache',
    'Expires': 0
  });

  // Send the WebM container header immediately so the browser audio decoder initializes properly
  res.write(webmHeader);

  // Add the response to the listeners array
  listeners.push(res);
  broadcastToAll({ type: 'listenerCount', count: listeners.length });

  // Remove listener on connection close
  req.on('close', () => {
    listeners = listeners.filter(l => l !== res);
    broadcastToAll({ type: 'listenerCount', count: listeners.length });
  });

  req.on('error', (err) => {
    console.error('Listener stream error:', err);
    listeners = listeners.filter(l => l !== res);
    broadcastToAll({ type: 'listenerCount', count: listeners.length });
  });
});

// Helper function to broadcast to all connected WebSocket clients
function broadcastToAll(message) {
  const data = JSON.stringify(message);
  clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(data);
    }
  });
  if (adminWs && adminWs.readyState === WebSocket.OPEN) {
    adminWs.send(data);
  }
}

// WebSocket Upgrade Handling
server.on('upgrade', (request, socket, head) => {
  wss.handleUpgrade(request, socket, head, (ws) => {
    wss.emit('connection', ws, request);
  });
});

// WebSocket Connection Logic
wss.on('connection', (ws, req) => {
  // Parse role from query parameters (e.g. /?role=admin or /?role=listener)
  const url = new URL(req.url, `http://${req.headers.host}`);
  const role = url.searchParams.get('role') || 'listener';

  console.log(`New WebSocket connection with role: ${role}`);

  if (role === 'admin') {
    // Disconnect existing admin if any
    if (adminWs) {
      adminWs.close();
      console.log('Closed previous admin WebSocket connection');
    }
    adminWs = ws;
    webmHeader = null; // Reset header on new admin session
    currentMetadata = { title: 'Live Broadcast Started', artist: 'Host' };

    broadcastToAll({
      type: 'status',
      isLive: true,
      metadata: currentMetadata
    });

    ws.on('message', (message, isBinary) => {
      if (isBinary) {
        // First binary packet contains the WebM container headers
        if (!webmHeader) {
          console.log(`Received WebM header chunk (${message.length} bytes) from admin.`);
          webmHeader = message;
        }

        // Broadcast the audio chunk to all active HTTP stream connections
        listeners.forEach((res) => {
          try {
            res.write(message);
          } catch (err) {
            console.error('Failed to write to listener stream:', err);
          }
        });
      } else {
        // Parse admin JSON commands
        try {
          const data = JSON.parse(message.toString());
          if (data.type === 'metadata') {
            currentMetadata = {
              title: data.title || 'Live Broadcast',
              artist: data.artist || 'Host'
            };
            broadcastToAll({
              type: 'status',
              isLive: true,
              metadata: currentMetadata
            });
          }
        } catch (e) {
          console.error('Error parsing admin JSON message:', e);
        }
      }
    });

    ws.on('close', () => {
      console.log('Admin disconnected');
      adminWs = null;
      webmHeader = null;
      currentMetadata = { title: 'Offline', artist: 'Studio' };
      
      // Close all active HTTP listeners when stream ends
      listeners.forEach((res) => {
        try {
          res.end();
        } catch (err) {}
      });
      listeners = [];

      broadcastToAll({
        type: 'status',
        isLive: false,
        metadata: currentMetadata
      });
      broadcastToAll({ type: 'listenerCount', count: 0 });
    });

  } else {
    // Listener client setup
    clients.add(ws);

    // Send initial status payload
    ws.send(JSON.stringify({
      type: 'status',
      isLive: webmHeader !== null,
      metadata: currentMetadata
    }));
    ws.send(JSON.stringify({
      type: 'listenerCount',
      count: listeners.length
    }));
    ws.send(JSON.stringify({
      type: 'chatHistory',
      history: chatHistory
    }));

    ws.on('message', (message) => {
      try {
        const data = JSON.parse(message.toString());

        if (data.type === 'chat') {
          const chatMsg = {
            type: 'chat',
            id: Date.now() + Math.random().toString(36).substr(2, 9),
            username: data.username || 'Anonymous Listener',
            text: data.text || '',
            timestamp: Date.now(),
            isAdmin: false
          };

          chatHistory.push(chatMsg);
          if (chatHistory.length > MAX_CHAT_HISTORY) {
            chatHistory.shift();
          }

          broadcastToAll(chatMsg);

        } else if (data.type === 'reaction') {
          // Broadcast reaction to show floating emojis on all clients
          broadcastToAll({
            type: 'reaction',
            emoji: data.emoji || '❤️',
            id: Math.random().toString(36).substr(2, 9)
          });
        }
      } catch (err) {
        console.error('Error handling listener message:', err);
      }
    });

    ws.on('close', () => {
      console.log('Listener WebSocket disconnected');
      clients.delete(ws);
    });
  }
});

server.listen(PORT, () => {
  console.log(`=== Radio Server running on http://localhost:${PORT} ===`);
  console.log(`- Listener Page: http://localhost:${PORT}`);
  console.log(`- Admin Studio:  http://localhost:${PORT}/admin.html`);
});
