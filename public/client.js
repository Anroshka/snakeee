const socket = io();

let myId = null;
let roomId = null;
let state = null;
let grid = 20;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const info = document.getElementById('info');
const scores = document.getElementById('scores');
const joinBtn = document.getElementById('join');

joinBtn.onclick = () => {
  socket.emit('join');
  joinBtn.disabled = true;
};

socket.on('connect', () => {
  info.textContent = 'Connected. Click join to enter a room.';
});

socket.on('joined', (data) => {
  myId = data.id;
  roomId = data.room;
  info.textContent = `Joined room ${roomId}`;
});

socket.on('state', (s) => {
  state = s;
  grid = s.grid || grid;
  draw();
  updateScores();
});

socket.on('gameOver', (d) => {
  info.textContent = `Game over! Your score: ${d.score}`;
  joinBtn.disabled = false;
});

function updateScores() {
  if (!state) return;
  scores.innerHTML = '';
  for (const [id, p] of Object.entries(state.players)) {
    const el = document.createElement('div');
    el.textContent = `${id === myId ? 'You' : 'Player'}: ${p.score}`;
    el.style.color = p.color || '#fff';
    scores.appendChild(el);
  }
}

function draw() {
  if (!state) return;
  const size = canvas.width / grid;
  ctx.fillStyle = '#000';
  ctx.fillRect(0,0,canvas.width,canvas.height);

  // draw food
  ctx.fillStyle = 'red';
  ctx.fillRect(state.food.x * size, state.food.y * size, size, size);

  for (const [id, p] of Object.entries(state.players)) {
    ctx.fillStyle = p.color || 'white';
    for (let i = 0; i < p.snake.length; i++) {
      const s = p.snake[i];
      ctx.fillRect(s.x * size, s.y * size, size, size);
    }
    // draw head with border
    const h = p.snake[0];
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 2;
    ctx.strokeRect(h.x*size, h.y*size, size, size);
  }
}

window.addEventListener('keydown', (e) => {
  const map = {
    ArrowLeft: 'left',
    ArrowRight: 'right',
    ArrowUp: 'up',
    ArrowDown: 'down',
    KeyA: 'left',
    KeyD: 'right',
    KeyW: 'up',
    KeyS: 'down',
  };
  const dir = map[e.code];
  if (dir) socket.emit('dir', dir);
});

// auto-draw at 60fps for smoothness
function loop() {
  draw();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
