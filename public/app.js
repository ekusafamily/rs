// Audio & Stream state
let audioCtx = null;
let audioSource = null;
let analyserNode = null;
let isPlaying = false;
let isLive = false;

const audioElement = document.getElementById('audio-stream');
const btnPlay = document.getElementById('btn-play');
const volumeControl = document.getElementById('volume-control');
const nowPlayingTitle = document.getElementById('now-playing-title');
const statusText = document.getElementById('status-text');
const streamStatusBadge = document.getElementById('stream-status');
const listenerCounter = document.querySelector('#listener-counter span');
const vinyl = document.getElementById('vinyl');
const visualizerCanvas = document.getElementById('visualizer');

// WebSocket & Chat State
let ws = null;
let nickname = '';
const chatJoinForm = document.getElementById('chat-join-form');
const chatActivePanel = document.getElementById('chat-active-panel');
const nicknameInput = document.getElementById('nickname-input');
const btnJoinChat = document.getElementById('btn-join-chat');
const chatMessages = document.getElementById('chat-messages');
const chatInput = document.getElementById('chat-input');
const btnChatSend = document.getElementById('btn-chat-send');

// Initialize Web Audio context for visualizer
function initAudio() {
  if (audioCtx) return;

  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  audioCtx = new AudioContextClass();

  // Create analyser
  analyserNode = audioCtx.createAnalyser();
  analyserNode.fftSize = 128; // Smaller fft for listener visualizer (bars)

  // Route HTML5 Audio -> Analyser -> Output Speakers
  audioSource = audioCtx.createMediaElementSource(audioElement);
  audioSource.connect(analyserNode);
  analyserNode.connect(audioCtx.destination);

  drawVisualizer();
}

// Play/Pause Action
function togglePlay() {
  initAudio();

  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }

  if (isPlaying) {
    stopPlayback();
  } else {
    startPlayback();
  }
}

function startPlayback() {
  if (!isLive) {
    alert("The radio stream is currently offline. Tune in when the host is live!");
    return;
  }
  
  // Set source to live endpoint with cache-busting timestamp to avoid buffering delays
  audioElement.src = `/stream?t=${Date.now()}`;
  audioElement.volume = parseFloat(volumeControl.value);
  
  audioElement.play()
    .then(() => {
      isPlaying = true;
      btnPlay.innerHTML = '⏸';
      btnPlay.classList.add('playing');
      vinyl.classList.add('playing');
    })
    .catch(err => {
      console.error('Playback failed:', err);
      alert('Error establishing audio stream. Please try again.');
    });
}

function stopPlayback() {
  audioElement.pause();
  // Clear source attribute to release the HTTP stream connection immediately
  audioElement.src = '';
  audioElement.load();

  isPlaying = false;
  btnPlay.innerHTML = '▶';
  btnPlay.classList.remove('playing');
  vinyl.classList.remove('playing');
}

// Connect to WebSocket Server
function connectWebSocket() {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${protocol}//${window.location.host}/?role=listener`);

  ws.onopen = () => {
    console.log('Connected to Radio Server WebSocket');
  };

  ws.onmessage = (event) => {
    try {
      const message = JSON.parse(event.data);
      handleServerMessage(message);
    } catch (err) {
      console.error('Error handling WebSocket message:', err);
    }
  };

  ws.onclose = () => {
    console.log('Server WebSocket connection closed. Reconnecting in 3s...');
    isLive = false;
    updateStatusUI();
    setTimeout(connectWebSocket, 3000);
  };

  ws.onerror = (err) => {
    console.error('WS Connection error:', err);
  };
}

// Process Server Payloads
function handleServerMessage(msg) {
  if (msg.type === 'status') {
    isLive = msg.isLive;
    updateStatusUI(msg.metadata);
    if (!isLive && isPlaying) {
      stopPlayback();
    }
  } else if (msg.type === 'listenerCount') {
    listenerCounter.innerText = `${msg.count} Listener${msg.count === 1 ? '' : 's'}`;
  } else if (msg.type === 'chat') {
    appendChatMessage(msg);
  } else if (msg.type === 'chatHistory') {
    chatMessages.innerHTML = '';
    msg.history.forEach(appendChatMessage);
  } else if (msg.type === 'reaction') {
    triggerFloatingReaction(msg.emoji);
  }
}

// Update DOM status indicators
function updateStatusUI(metadata) {
  if (isLive) {
    statusText.innerText = 'LIVE';
    streamStatusBadge.className = 'status-badge live';
    btnPlay.style.opacity = '1';
    btnPlay.style.pointerEvents = 'auto';
    
    if (metadata) {
      nowPlayingTitle.innerText = `${metadata.title} - ${metadata.artist}`;
    }
  } else {
    statusText.innerText = 'OFFLINE';
    streamStatusBadge.className = 'status-badge';
    nowPlayingTitle.innerText = 'Stream Offline';
    btnPlay.style.opacity = '0.6';
    // If stream is offline, stop playing if playing
    if (isPlaying) {
      stopPlayback();
    }
  }
}

// Send Text Message
function sendChatMessage() {
  const text = chatInput.value.trim();
  if (!text) return;

  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      type: 'chat',
      username: nickname,
      text: text
    }));
    chatInput.value = '';
  }
}

// Append Chat item
function appendChatMessage(msg) {
  const isHost = msg.username.includes('HOST');
  const div = document.createElement('div');
  div.className = `chat-message ${isHost ? 'admin-msg' : ''}`;
  
  const time = new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  div.innerHTML = `
    <div class="chat-meta">
      <span class="chat-author">${escapeHtml(msg.username)}</span>
      <span class="chat-time">${time}</span>
    </div>
    <div class="chat-text">${escapeHtml(msg.text)}</div>
  `;

  chatMessages.appendChild(div);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

// Emoji Reaction Click Handler
function sendReaction(emoji) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      type: 'reaction',
      emoji: emoji
    }));
  }
}

// Render floating emojis on screen
function triggerFloatingReaction(emoji) {
  const track = document.getElementById('reactions-track');
  if (!track) return;

  const reaction = document.createElement('div');
  reaction.className = 'floating-reaction';
  reaction.innerText = emoji;

  // Set randomized float drift and spin angles
  const drift = (Math.random() * 80 - 40) + 'px';
  const rotation = (Math.random() * 40 - 20) + 'deg';
  reaction.style.setProperty('--drift-x', drift);
  reaction.style.setProperty('--rot-dir', rotation);
  reaction.style.right = (Math.random() * 60 + 20) + 'px';

  track.appendChild(reaction);
  
  // Clean up element after animation finishes
  setTimeout(() => {
    reaction.remove();
  }, 3000);
}

// Listener Canvas Frequency Visualizer
function drawVisualizer() {
  if (!analyserNode) return;
  requestAnimationFrame(drawVisualizer);

  const canvas = visualizerCanvas;
  const ctx = canvas.getContext('2d');
  const bufferLength = analyserNode.frequencyBinCount;
  const dataArray = new Uint8Array(bufferLength);

  analyserNode.getByteFrequencyData(dataArray);

  const width = canvas.width = canvas.clientWidth;
  const height = canvas.height = canvas.clientHeight;

  ctx.fillStyle = '#080c14';
  ctx.fillRect(0, 0, width, height);

  const barWidth = (width / bufferLength) * 1.6;
  let barHeight;
  let x = 0;

  const gradient = ctx.createLinearGradient(0, height, 0, 0);
  gradient.addColorStop(0, '#00f2fe');
  gradient.addColorStop(0.6, '#7928ca');
  gradient.addColorStop(1, '#ff007f');

  for (let i = 0; i < bufferLength; i++) {
    // scale frequency magnitude to canvas height
    barHeight = (dataArray[i] / 255) * height;

    ctx.fillStyle = gradient;
    ctx.shadowColor = '#ff007f';
    ctx.shadowBlur = dataArray[i] > 180 ? 4 : 0;
    
    // Draw bar block
    ctx.fillRect(x, height - barHeight, barWidth - 3, barHeight);

    x += barWidth;
  }
}

// HTML Escaping Utility
function escapeHtml(str) {
  return str.replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
}

// Event Listeners Configuration
btnPlay.addEventListener('click', togglePlay);

volumeControl.addEventListener('input', () => {
  audioElement.volume = parseFloat(volumeControl.value);
});

// Setup nickname joining
btnJoinChat.addEventListener('click', () => {
  const val = nicknameInput.value.trim();
  if (val) {
    nickname = val;
    localStorage.setItem('radio_nickname', nickname);
    chatJoinForm.style.display = 'none';
    chatActivePanel.style.display = 'flex';
  } else {
    alert('Please enter a nickname first!');
  }
});

nicknameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') btnJoinChat.click();
});

btnChatSend.addEventListener('click', sendChatMessage);
chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') sendChatMessage();
});

// React buttons click delegation
document.querySelectorAll('.btn-react').forEach(btn => {
  btn.addEventListener('click', () => {
    sendReaction(btn.getAttribute('data-emoji'));
  });
});

// Initialize Listener client
window.addEventListener('load', () => {
  // Load cached nickname if exists
  const savedName = localStorage.getItem('radio_nickname');
  if (savedName) {
    nicknameInput.value = savedName;
  }

  connectWebSocket();
});
