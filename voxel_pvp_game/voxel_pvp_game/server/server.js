import express from 'express';
import http from 'http';
import { WebSocketServer } from 'ws';
import path from 'path';
import { fileURLToPath } from 'url';
import { CONFIG } from '../shared/config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

app.use(express.static(path.join(__dirname, '..', 'public')));
app.use('/shared', express.static(path.join(__dirname, '..', 'shared')));

const players = new Map();
const arrows = new Map();
let nextArrowId = 1;

function spawnPoint() {
  return { x: Math.random() * 8 - 4, y: CONFIG.RESPAWN_Y, z: Math.random() * 8 - 4 };
}

function safePlayer(p) {
  return {
    id: p.id,
    name: p.name,
    x: p.x, y: p.y, z: p.z,
    yaw: p.yaw, pitch: p.pitch,
    hp: p.hp,
    alive: p.alive,
    pvp: p.pvp,
    weapon: p.weapon
  };
}

function broadcast(obj, exceptId = null) {
  const data = JSON.stringify(obj);
  for (const [id, p] of players) {
    if (id === exceptId) continue;
    if (p.ws.readyState === 1) p.ws.send(data);
  }
}

function distance(a, b) {
  const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function damagePlayer(attacker, target, amount, reason) {
  if (!attacker || !target || !target.alive) return;
  if (!attacker.pvp || !target.pvp) return;
  if (attacker.id === target.id) return;

  target.hp = Math.max(0, target.hp - amount);
  if (target.hp <= 0) target.alive = false;

  target.ws.send(JSON.stringify({ type: 'youDamaged', amount, reason, hp: target.hp, alive: target.alive }));
  attacker.ws.send(JSON.stringify({ type: 'hitConfirm', targetId: target.id, amount, targetHp: target.hp }));

  broadcast({ type: 'playerDamaged', attackerId: attacker.id, targetId: target.id, amount, reason, hp: target.hp, alive: target.alive });
}

wss.on('connection', (ws) => {
  const id = crypto.randomUUID();
  const sp = spawnPoint();
  const player = {
    id,
    name: `Player-${id.slice(0, 4)}`,
    ws,
    x: sp.x, y: sp.y, z: sp.z,
    yaw: 0, pitch: 0,
    hp: CONFIG.MAX_HP,
    alive: true,
    pvp: true,
    weapon: 'sword',
    lastSword: 0,
    lastBow: 0
  };
  players.set(id, player);

  ws.send(JSON.stringify({
    type: 'welcome',
    id,
    config: CONFIG,
    players: [...players.values()].map(safePlayer)
  }));

  broadcast({ type: 'playerJoined', player: safePlayer(player) }, id);

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    const me = players.get(id);
    if (!me) return;

    if (msg.type === 'move') {
      me.x = Number(msg.x) || me.x;
      me.y = Number(msg.y) || me.y;
      me.z = Number(msg.z) || me.z;
      me.yaw = Number(msg.yaw) || 0;
      me.pitch = Number(msg.pitch) || 0;
      me.weapon = msg.weapon === 'bow' ? 'bow' : 'sword';
      broadcast({ type: 'playerMoved', player: safePlayer(me) }, id);
    }

    if (msg.type === 'togglePvp') {
      me.pvp = Boolean(msg.pvp);
      broadcast({ type: 'playerPvp', id: me.id, pvp: me.pvp });
    }

    if (msg.type === 'swordAttack') {
      const now = Date.now();
      if (now - me.lastSword < CONFIG.SWORD_COOLDOWN_MS || !me.alive) return;
      me.lastSword = now;
      const target = players.get(msg.targetId);
      if (!target) return;
      if (distance(me, target) <= CONFIG.SWORD_RANGE + 0.8) {
        damagePlayer(me, target, CONFIG.SWORD_DAMAGE, 'sword');
      }
    }

    if (msg.type === 'bowShot') {
      const now = Date.now();
      if (now - me.lastBow < CONFIG.BOW_COOLDOWN_MS || !me.alive) return;
      me.lastBow = now;
      const arrow = {
        id: nextArrowId++,
        ownerId: me.id,
        x: me.x, y: me.y + 1.45, z: me.z,
        vx: Number(msg.vx) || 0,
        vy: Number(msg.vy) || 0,
        vz: Number(msg.vz) || 0,
        born: now
      };
      arrows.set(arrow.id, arrow);
      broadcast({ type: 'arrowSpawn', arrow });
    }

    if (msg.type === 'respawn') {
      const sp2 = spawnPoint();
      me.x = sp2.x; me.y = sp2.y; me.z = sp2.z;
      me.hp = CONFIG.MAX_HP;
      me.alive = true;
      ws.send(JSON.stringify({ type: 'respawned', player: safePlayer(me) }));
      broadcast({ type: 'playerRespawned', player: safePlayer(me) });
    }
  });

  ws.on('close', () => {
    players.delete(id);
    broadcast({ type: 'playerLeft', id });
  });
});

setInterval(() => {
  const now = Date.now();
  for (const [id, a] of arrows) {
    a.x += a.vx * 0.05;
    a.y += a.vy * 0.05;
    a.z += a.vz * 0.05;
    a.vy -= CONFIG.GRAVITY * 0.05 * 0.25;

    const owner = players.get(a.ownerId);
    for (const target of players.values()) {
      if (!owner || target.id === owner.id || !target.alive) continue;
      if (distance(a, { x: target.x, y: target.y + 1, z: target.z }) < 0.9) {
        damagePlayer(owner, target, CONFIG.BOW_DAMAGE, 'bow');
        arrows.delete(id);
        broadcast({ type: 'arrowRemove', id });
        break;
      }
    }

    if (now - a.born > 5000 || a.y < -20) {
      arrows.delete(id);
      broadcast({ type: 'arrowRemove', id });
    }
  }
  broadcast({ type: 'arrowsUpdate', arrows: [...arrows.values()] });
}, 50);

server.listen(CONFIG.PORT, () => {
  console.log(`Voxel PvP Sandbox running at http://localhost:${CONFIG.PORT}`);
});
