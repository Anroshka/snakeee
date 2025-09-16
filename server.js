const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));

// Game state management for simple 1v1 rooms
const ROOM_CAP = 2;
const GRID_SIZE = 20;
const TICK_RATE = 100; // ms

function makeId(len = 6) {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

const rooms = new Map();

function createRoom() {
  const id = makeId(5);
  const room = {
    id,
    players: {}, // socketId -> player
    food: null,
    interval: null,
  };
  placeFood(room);
  rooms.set(id, room);
  return room;
}

function placeFood(room) {
  room.food = {
    x: Math.floor(Math.random() * GRID_SIZE),
    y: Math.floor(Math.random() * GRID_SIZE),
  };
}

function startGame(room) {
  if (room.interval) return;
  room.interval = setInterval(() => gameTick(room), TICK_RATE);
}

function stopGame(room) {
  if (room.interval) clearInterval(room.interval);
  room.interval = null;
}

function gameTick(room) {
  const players = Object.values(room.players);
  if (players.length === 0) return;

  // Move snakes
  for (const p of players) {
    const head = { ...p.snake[0] };
    if (p.dir === 'left') head.x -= 1;
    if (p.dir === 'right') head.x += 1;
    if (p.dir === 'up') head.y -= 1;
    if (p.dir === 'down') head.y += 1;

    // Wrap
    if (head.x < 0) head.x = GRID_SIZE - 1;
    if (head.x >= GRID_SIZE) head.x = 0;
    if (head.y < 0) head.y = GRID_SIZE - 1;
    if (head.y >= GRID_SIZE) head.y = 0;

    p.snake.unshift(head);

    // Eat food
    if (head.x === room.food.x && head.y === room.food.y) {
      p.score += 1;
      placeFood(room);
    } else {
      p.snake.pop();
    }
  }

  // Check collisions
  const allHeads = players.map(p => p.snake[0]);
  for (const p of players) {
    const head = p.snake[0];
    // Self collision
    for (let i = 1; i < p.snake.length; i++) {
      if (head.x === p.snake[i].x && head.y === p.snake[i].y) {
        p.alive = false;
      }
    }
    // Collision with other snakes
    for (const q of players) {
      if (q === p) continue;
      for (const seg of q.snake) {
        if (head.x === seg.x && head.y === seg.y) {
          p.alive = false;
        }
      }
    }
  }

  // Remove dead players
  for (const p of players) {
    if (!p.alive) {
      io.to(p.id).emit('gameOver', { score: p.score });
      // remove player from room
      delete room.players[p.id];
    }
  }

  // If 0 or 1 players left, stop game
  const remaining = Object.values(room.players);
  if (remaining.length <= 1) {
    // send final state
    io.to(room.id).emit('state', { players: serializePlayers(room), food: room.food, grid: GRID_SIZE });
    stopGame(room);
    return;
  }

  io.to(room.id).emit('state', { players: serializePlayers(room), food: room.food, grid: GRID_SIZE });
}

function serializePlayers(room) {
  const out = {};
  for (const [sid, p] of Object.entries(room.players)) {
    out[sid] = { snake: p.snake, score: p.score, alive: p.alive, color: p.color };
  }
  return out;
}

function addPlayerToRoom(room, socket) {
  const startPos = Object.keys(room.players).length === 0 ? { x: 2, y: 2 } : { x: GRID_SIZE - 3, y: GRID_SIZE - 3 };
  room.players[socket.id] = {
    id: socket.id,
    snake: [startPos],
    dir: 'right',
    score: 0,
    alive: true,
    color: Object.keys(room.players).length === 0 ? 'green' : 'blue',
  };
  socket.join(room.id);
  socket.emit('joined', { room: room.id, id: socket.id });
  io.to(room.id).emit('state', { players: serializePlayers(room), food: room.food, grid: GRID_SIZE });
  if (Object.keys(room.players).length === ROOM_CAP) startGame(room);
}

function findAvailableRoom() {
  for (const room of rooms.values()) {
    if (Object.keys(room.players).length < ROOM_CAP) return room;
  }
  return createRoom();
}

io.on('connection', (socket) => {
  console.log('client connected', socket.id);

  socket.on('join', () => {
    let room = findAvailableRoom();
    addPlayerToRoom(room, socket);
  });

  socket.on('dir', (dir) => {
    // validate dir
    const roomId = Array.from(socket.rooms).find(r => r !== socket.id);
    if (!roomId) return;
    const room = rooms.get(roomId);
    if (!room) return;
    const player = room.players[socket.id];
    if (!player) return;
    // prevent reverse
    const opposites = { left: 'right', right: 'left', up: 'down', down: 'up' };
    if (opposites[player.dir] === dir) return;
    player.dir = dir;
  });

  socket.on('disconnect', () => {
    console.log('client disconnect', socket.id);
    // remove player from any room
    for (const room of rooms.values()) {
      if (room.players[socket.id]) {
        delete room.players[socket.id];
        io.to(room.id).emit('state', { players: serializePlayers(room), food: room.food, grid: GRID_SIZE });
        if (Object.keys(room.players).length === 0) {
          stopGame(room);
          rooms.delete(room.id);
        }
        break;
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
