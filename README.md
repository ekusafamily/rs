# Antigravity FM - Live Radio Server & Broadcasting Studio

An interactive, real-time web radio station built with Node.js, Express, and WebSockets. This application features a Web Audio API-powered Broadcaster Console for mixing audio streams and a retro-futuristic Listener Player with a visual frequency spectrum, real-time chat, and synchronized floating emoji reactions.

## 🚀 Features

* **Studio-Grade Mixer:** Real-time mixing of microphone input and uploaded playlist tracks with independent volume gain controls.
* **Talkover Mode:** Smooth automated ducking that ramps down the music volume when the host speaks.
* **Stateless Streaming:** Low-latency WebM/Opus audio chunk streaming over HTTP (`Transfer-Encoding: chunked`).
* **Interactive Chatroom:** Real-time discussions for listeners and hosts using WebSockets.
* **Floaty Reactions:** Interactive floating emojis (❤️, 🔥, 👍, 👏, 🎉) that float up on all listener screens simultaneously.
* **Audio Visualizer:** Canvas-rendered frequency spectrums driven by the Web Audio API on both host and listener views.

---

## 🛠️ Installation & Setup

1. **Clone the repository:**
   ```bash
   git clone git@github.com:ekusafamily/rs.git
   cd rs
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Start the server:**
   ```bash
   npm start
   ```
   The server will run on `http://localhost:3000`.

---

## 📻 How to Tune In

* **Listener Page:** Navigate to `http://localhost:3000`
* **Broadcaster Studio:** Navigate to `http://localhost:3000/admin.html`
