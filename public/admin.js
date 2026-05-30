// Web Audio API & Media Streaming State
let audioCtx = null;
let micSource = null;
let micGain = null;
let micMonitorGain = null;
let musicSourceNode = null;
let musicGain = null;
let musicMonitorGain = null;
let broadcastDest = null;
let analyserNode = null;
let micStream = null;

let mediaRecorder = null;
let ws = null;
let isBroadcasting = false;
let isMusicMonitoring = true;
let isTalkoverActive = false;
let isMicMuted = false;

// Playlist State
const playlist = [];
let currentTrackIndex = -1;
const musicElement = new Audio();
musicElement.crossOrigin = 'anonymous';

// UI Elements
const btnBroadcastToggle = document.getElementById('btn-broadcast-toggle');
const btnTalkover = document.getElementById('btn-talkover');
const btnMicMute = document.getElementById('btn-mic-mute');
const btnMusicPlay = document.getElementById('btn-music-play');
const btnMusicPause = document.getElementById('btn-music-pause');
const btnMusicMonitor = document.getElementById('btn-music-monitor');
const micGainSlider = document.getElementById('mic-gain');
const musicGainSlider = document.getElementById('music-gain');
const micGainVal = document.getElementById('mic-gain-val');
const musicGainVal = document.getElementById('music-gain-val');
const fileInput = document.getElementById('file-input');
const dropzone = document.getElementById('dropzone');
const playlistEl = document.getElementById('playlist');
const trackCountEl = document.getElementById('track-count');
const nowPlayingPanel = document.getElementById('now-playing-panel');
const nowPlayingTitle = document.getElementById('admin-now-playing-title');
const songTimeCur = document.getElementById('song-time-cur');
const songTimeDur = document.getElementById('song-time-dur');
const songProgressBar = document.getElementById('song-progress-bar');
const songProgressFill = document.getElementById('song-progress-fill');
const chatMessages = document.getElementById('chat-messages');
const chatInput = document.getElementById('chat-input');
const btnChatSend = document.getElementById('btn-chat-send');
const micSelect = document.getElementById('mic-select');
const studioLog = document.getElementById('studio-log');
const statusText = document.getElementById('status-text');
const streamStatusBadge = document.getElementById('stream-status');
const listenerCounter = document.querySelector('#listener-counter span');
const visualizerCanvas = document.getElementById('visualizer');

// Initialize Web Audio API nodes
function initAudio() {
  if (audioCtx) return;

  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  audioCtx = new AudioContextClass();

  // Create gain nodes for mixing and monitoring
  micGain = audioCtx.createGain();
  micMonitorGain = audioCtx.createGain();
  musicGain = audioCtx.createGain();
  musicMonitorGain = audioCtx.createGain();

  // Set default values based on sliders
  micGain.gain.value = isMicMuted ? 0 : parseFloat(micGainSlider.value);
  micMonitorGain.gain.value = 0; // Default: mute own mic locally to prevent feedback
  musicGain.gain.value = parseFloat(musicGainSlider.value);
  musicMonitorGain.gain.value = isMusicMonitoring ? parseFloat(musicGainSlider.value) : 0;

  // Create the stream target for broadcasting
  broadcastDest = audioCtx.createMediaStreamDestination();

  // Create visualizer analyzer node
  analyserNode = audioCtx.createAnalyser();
  analyserNode.fftSize = 256;

  // Route microphone
  micGain.connect(broadcastDest);
  micGain.connect(micMonitorGain);
  micMonitorGain.connect(audioCtx.destination);

  // Route music
  musicGain.connect(broadcastDest);
  musicGain.connect(musicMonitorGain);
  musicMonitorGain.connect(audioCtx.destination);

  // Send combined gain outputs to analyser
  micGain.connect(analyserNode);
  musicGain.connect(analyserNode);

  // Hook up the HTML5 Audio element source to the mixer
  musicSourceNode = audioCtx.createMediaElementSource(musicElement);
  musicSourceNode.connect(musicGain);
  musicSourceNode.connect(musicMonitorGain);

  // Start the visualizer draw loop
  drawVisualizer();
}

// Request and route the microphone
async function initMic() {
  if (micSource) {
    // If mic already exists, clean it up first before re-init
    try {
      micStream.getTracks().forEach(track => track.stop());
    } catch (e) {}
    micSource.disconnect();
    micSource = null;
  }

  const deviceId = micSelect.value;
  const constraints = {
    audio: deviceId ? { deviceId: { exact: deviceId }, echoCancellation: true, noiseSuppression: true } : { echoCancellation: true, noiseSuppression: true }
  };

  try {
    micStream = await navigator.mediaDevices.getUserMedia(constraints);
    if (!audioCtx) initAudio();
    
    micSource = audioCtx.createMediaStreamSource(micStream);
    micSource.connect(micGain);
    micSource.connect(micMonitorGain);
    
    studioLog.innerText = 'Mic Active';
  } catch (err) {
    console.error('Error fetching microphone:', err);
    studioLog.innerText = 'Mic Access Error';
    alert('Could not access microphone. Please verify system permissions.');
  }
}

// Enumerate audio input sources
async function populateMics() {
  try {
    // Request permission first to ensure labels are returned
    await navigator.mediaDevices.getUserMedia({ audio: true });
    const devices = await navigator.mediaDevices.enumerateDevices();
    
    micSelect.innerHTML = '<option value="">Default Microphone</option>';
    const mics = devices.filter(d => d.kind === 'audioinput');
    
    mics.forEach(mic => {
      const opt = document.createElement('option');
      opt.value = mic.deviceId;
      opt.text = mic.label || `Microphone ${micSelect.length}`;
      micSelect.appendChild(opt);
    });
  } catch (err) {
    console.warn('Unable to list audio devices:', err);
  }
}

// Start WebSocket connection and broadcasting
function startBroadcast() {
  if (isBroadcasting) return;

  initAudio();
  
  if (!micSource) {
    initMic().then(proceed);
  } else {
    proceed();
  }

  function proceed() {
    studioLog.innerText = 'Connecting...';
    
    // Connect to WebSocket Server
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${protocol}//${window.location.host}/?role=admin`);

    ws.onopen = () => {
      console.log('Studio WebSocket connection established');
      isBroadcasting = true;
      btnBroadcastToggle.innerHTML = '🟥 Stop Broadcast';
      btnBroadcastToggle.className = 'btn btn-danger';
      
      statusText.innerText = 'LIVE';
      streamStatusBadge.className = 'status-badge live';
      studioLog.innerText = 'On Air';

      // Send initial metadata
      sendTrackMetadata();

      // Configure and start MediaRecorder
      let mimeType = 'audio/webm;codecs=opus';
      if (!MediaRecorder.isTypeSupported(mimeType)) {
        mimeType = 'audio/webm';
      }
      
      mediaRecorder = new MediaRecorder(broadcastDest.stream, {
        mimeType: mimeType,
        audioBitsPerSecond: 128000
      });

      mediaRecorder.ondataavailable = (e) => {
        if (ws && ws.readyState === WebSocket.OPEN && e.data && e.data.size > 0) {
          ws.send(e.data);
        }
      };

      // Feed chunks every 250ms for low latency streaming
      mediaRecorder.start(250);
    };

    ws.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
        handleServerMessage(message);
      } catch (err) {
        console.error('Error processing server event:', err);
      }
    };

    ws.onclose = () => {
      console.log('WebSocket closed');
      stopBroadcast();
    };

    ws.onerror = (err) => {
      console.error('WS Error:', err);
      studioLog.innerText = 'Connection Error';
    };
  }
}

// Stop Broadcasting
function stopBroadcast() {
  if (!isBroadcasting) return;

  isBroadcasting = false;
  btnBroadcastToggle.innerHTML = '🟢 Start Broadcast';
  btnBroadcastToggle.className = 'btn btn-primary';

  statusText.innerText = 'OFFLINE';
  streamStatusBadge.className = 'status-badge';
  studioLog.innerText = 'Ready';

  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    try {
      mediaRecorder.stop();
    } catch (e) {}
  }
  mediaRecorder = null;

  if (ws) {
    try {
      ws.close();
    } catch (e) {}
    ws = null;
  }
}

// Broadcast metadata (e.g. current song name)
function sendTrackMetadata() {
  if (!isBroadcasting || !ws || ws.readyState !== WebSocket.OPEN) return;
  
  let title = 'Mic & Studio Stream';
  let artist = 'Host';

  if (currentTrackIndex >= 0 && currentTrackIndex < playlist.length) {
    title = playlist[currentTrackIndex].name;
    artist = 'Loaded Audio File';
  }

  ws.send(JSON.stringify({
    type: 'metadata',
    title: title,
    artist: artist
  }));
}

// Handle message payloads from server
function handleServerMessage(msg) {
  if (msg.type === 'listenerCount') {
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

// Send chat message to server
function sendChatMessage() {
  const text = chatInput.value.trim();
  if (!text) return;

  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      type: 'chat',
      username: '🎙️ HOST',
      text: text
    }));
    chatInput.value = '';
  } else {
    // If not online, locally log it
    appendChatMessage({
      id: Date.now(),
      username: 'System (Offline)',
      text: 'You must start the broadcast to chat.',
      timestamp: Date.now()
    });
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

// HTML Escaping Utility
function escapeHtml(str) {
  return str.replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
}

// Render floating emojis
function triggerFloatingReaction(emoji) {
  const track = document.getElementById('reactions-track');
  if (!track) return;

  const reaction = document.createElement('div');
  reaction.className = 'floating-reaction';
  reaction.innerText = emoji;

  // Random horizontal variance and initial rotation
  const drift = (Math.random() * 80 - 40) + 'px';
  const rotation = (Math.random() * 40 - 20) + 'deg';
  reaction.style.setProperty('--drift-x', drift);
  reaction.style.setProperty('--rot-dir', rotation);
  reaction.style.right = (Math.random() * 60 + 20) + 'px';

  track.appendChild(reaction);
  
  // Clean up element after animation
  setTimeout(() => {
    reaction.remove();
  }, 3000);
}

// Audio Level Canvas Visualizer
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

  // Draw frequency bars with cyan-to-pink gradient
  const barWidth = (width / bufferLength) * 1.5;
  let barHeight;
  let x = 0;

  const gradient = ctx.createLinearGradient(0, height, 0, 0);
  gradient.addColorStop(0, '#00f2fe');
  gradient.addColorStop(0.5, '#7928ca');
  gradient.addColorStop(1, '#ff007f');

  for (let i = 0; i < bufferLength; i++) {
    barHeight = (dataArray[i] / 255) * height;

    ctx.fillStyle = gradient;
    ctx.shadowColor = '#00f2fe';
    ctx.shadowBlur = dataArray[i] > 150 ? 5 : 0;
    
    // Draw rounded bars
    ctx.fillRect(x, height - barHeight, barWidth - 2, barHeight);

    x += barWidth;
  }
}

// Load and play a specific track from playlist
function loadTrack(index) {
  if (index < 0 || index >= playlist.length) return;
  
  currentTrackIndex = index;
  const track = playlist[index];
  
  // Highlight active item
  const items = playlistEl.querySelectorAll('.song-item');
  items.forEach((item, idx) => {
    if (idx === index) item.classList.add('active');
    else item.classList.remove('active');
  });

  const url = URL.createObjectURL(track);
  musicElement.src = url;
  
  nowPlayingPanel.style.display = 'block';
  nowPlayingTitle.innerText = track.name;
  
  musicElement.play().then(() => {
    btnMusicPlay.style.borderColor = 'var(--accent-cyan)';
    btnMusicPause.style.borderColor = 'var(--border-color)';
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    sendTrackMetadata();
  }).catch(err => {
    console.error('Play failed:', err);
  });
}

// Duck music volume smoothly for voice talkover
function toggleTalkover() {
  initAudio();
  isTalkoverActive = !isTalkoverActive;
  
  if (isTalkoverActive) {
    btnTalkover.style.backgroundColor = 'var(--accent-cyan)';
    btnTalkover.style.color = '#000';
    btnTalkover.style.boxShadow = 'var(--cyan-glow)';
    
    // Duck music channel volume to 10% smoothly
    if (musicGain) {
      musicGain.gain.linearRampToValueAtTime(0.08, audioCtx.currentTime + 0.3);
    }
  } else {
    btnTalkover.style.backgroundColor = 'transparent';
    btnTalkover.style.color = 'var(--text-main)';
    btnTalkover.style.boxShadow = 'none';
    
    // Restore music channel volume smoothly to current slider setting
    if (musicGain) {
      const vol = parseFloat(musicGainSlider.value);
      musicGain.gain.linearRampToValueAtTime(vol, audioCtx.currentTime + 0.3);
    }
  }
}

// Add files to play deck
function addFiles(files) {
  const wasEmpty = playlist.length === 0;
  
  for (let i = 0; i < files.length; i++) {
    playlist.push(files[i]);
  }
  
  trackCountEl.innerText = `${playlist.length} song${playlist.length === 1 ? '' : 's'}`;
  renderPlaylist();
  
  if (wasEmpty && playlist.length > 0) {
    loadTrack(0);
  }
}

// Render the UI playlist
function renderPlaylist() {
  playlistEl.innerHTML = '';
  
  if (playlist.length === 0) {
    playlistEl.innerHTML = `<li class="song-item" style="color: var(--text-muted); text-align: center; justify-content: center; cursor: default;">No songs loaded yet.</li>`;
    return;
  }
  
  playlist.forEach((track, idx) => {
    const li = document.createElement('li');
    li.className = `song-item ${idx === currentTrackIndex ? 'active' : ''}`;
    
    const sizeMB = (track.size / (1024 * 1024)).toFixed(1);
    li.innerHTML = `
      <div style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding-right:1rem;">
        ${idx + 1}. <b>${escapeHtml(track.name)}</b>
      </div>
      <div style="font-size:0.75rem; color: var(--text-muted); flex-shrink: 0;">${sizeMB} MB</div>
    `;
    
    li.onclick = () => loadTrack(idx);
    playlistEl.appendChild(li);
  });
}

// Format seconds into MM:SS
function formatTime(secs) {
  if (isNaN(secs)) return '00:00';
  const m = Math.floor(secs / 60).toString().padStart(2, '0');
  const s = Math.floor(secs % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

// Event Listeners Configuration
btnBroadcastToggle.addEventListener('click', () => {
  if (isBroadcasting) {
    stopBroadcast();
  } else {
    startBroadcast();
  }
});

btnTalkover.addEventListener('click', toggleTalkover);

btnMicMute.addEventListener('click', () => {
  isMicMuted = !isMicMuted;
  if (isMicMuted) {
    btnMicMute.innerText = 'Unmute Mic';
    btnMicMute.style.borderColor = 'var(--accent-pink)';
    btnMicMute.style.color = 'var(--accent-pink)';
    if (micGain) micGain.gain.setValueAtTime(0, audioCtx.currentTime);
  } else {
    btnMicMute.innerText = 'Mute Mic';
    btnMicMute.style.borderColor = 'var(--border-color)';
    btnMicMute.style.color = 'var(--text-main)';
    if (micGain) micGain.gain.setValueAtTime(parseFloat(micGainSlider.value), audioCtx.currentTime);
  }
});

btnMusicPlay.addEventListener('click', () => {
  initAudio();
  musicElement.play();
  btnMusicPlay.style.borderColor = 'var(--accent-cyan)';
  btnMusicPause.style.borderColor = 'var(--border-color)';
});

btnMusicPause.addEventListener('click', () => {
  musicElement.pause();
  btnMusicPlay.style.borderColor = 'var(--border-color)';
  btnMusicPause.style.borderColor = 'var(--accent-pink)';
});

btnMusicMonitor.addEventListener('click', () => {
  initAudio();
  isMusicMonitoring = !isMusicMonitoring;
  if (isMusicMonitoring) {
    btnMusicMonitor.innerText = '🔊 Local Monitor On';
    btnMusicMonitor.style.borderColor = 'var(--accent-cyan)';
    btnMusicMonitor.style.color = 'var(--accent-cyan)';
    if (musicMonitorGain) {
      musicMonitorGain.gain.setValueAtTime(parseFloat(musicGainSlider.value), audioCtx.currentTime);
    }
  } else {
    btnMusicMonitor.innerText = '🔇 Local Monitor Off';
    btnMusicMonitor.style.borderColor = 'var(--border-color)';
    btnMusicMonitor.style.color = 'var(--text-muted)';
    if (musicMonitorGain) {
      musicMonitorGain.gain.setValueAtTime(0, audioCtx.currentTime);
    }
  }
});

micGainSlider.addEventListener('input', () => {
  const vol = parseFloat(micGainSlider.value);
  micGainVal.innerText = `${Math.round(vol * 100)}%`;
  
  if (micGain && !isMicMuted) {
    micGain.gain.setValueAtTime(vol, audioCtx.currentTime);
  }
});

musicGainSlider.addEventListener('input', () => {
  const vol = parseFloat(musicGainSlider.value);
  musicGainVal.innerText = `${Math.round(vol * 100)}%`;
  
  if (musicGain && !isTalkoverActive) {
    musicGain.gain.setValueAtTime(vol, audioCtx.currentTime);
  }
  if (musicMonitorGain && isMusicMonitoring) {
    musicMonitorGain.gain.setValueAtTime(vol, audioCtx.currentTime);
  }
});

// Drag and drop events
dropzone.addEventListener('click', () => fileInput.click());
dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.style.borderColor = 'var(--accent-pink)';
});
dropzone.addEventListener('dragleave', () => {
  dropzone.style.borderColor = 'var(--border-color)';
});
dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.style.borderColor = 'var(--border-color)';
  if (e.dataTransfer.files.length > 0) {
    addFiles(e.dataTransfer.files);
  }
});

fileInput.addEventListener('change', () => {
  if (fileInput.files.length > 0) {
    addFiles(fileInput.files);
  }
});

// Music progress updates
musicElement.addEventListener('timeupdate', () => {
  const cur = musicElement.currentTime;
  const dur = musicElement.duration;
  
  songTimeCur.innerText = formatTime(cur);
  songTimeDur.innerText = formatTime(dur);
  
  if (dur > 0) {
    const pct = (cur / dur) * 100;
    songProgressFill.style.width = `${pct}%`;
  }
});

musicElement.addEventListener('ended', () => {
  // Autoplay next track if available
  if (currentTrackIndex + 1 < playlist.length) {
    loadTrack(currentTrackIndex + 1);
  } else {
    // Loop playlist
    loadTrack(0);
  }
});

songProgressBar.addEventListener('click', (e) => {
  const rect = songProgressBar.getBoundingClientRect();
  const clickX = e.clientX - rect.left;
  const width = rect.width;
  
  if (musicElement.duration > 0) {
    const pct = clickX / width;
    musicElement.currentTime = pct * musicElement.duration;
  }
});

// Chat Send Elements
btnChatSend.addEventListener('click', sendChatMessage);
chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') sendChatMessage();
});

// Microphone device change event
micSelect.addEventListener('change', () => {
  if (micSource) {
    initMic();
  }
});

// Initialize Studio Page
window.addEventListener('load', () => {
  populateMics();
  
  // Listen for media device additions/removals
  navigator.mediaDevices.ondevicechange = populateMics;
});
