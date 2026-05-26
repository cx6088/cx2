import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.164.1/build/three.module.js';
import { CONFIG } from '../shared/config.js';

const gameEl = document.getElementById('game');
const hpBar = document.getElementById('hpBar');
const hpText = document.getElementById('hpText');
const modeText = document.getElementById('modeText');
const weaponText = document.getElementById('weaponText');
const blockText = document.getElementById('blockText');
const pvpText = document.getElementById('pvpText');
const playersText = document.getElementById('playersText');
const deathScreen = document.getElementById('deathScreen');

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x86c9ff);
scene.fog = new THREE.Fog(0x86c9ff, 35, 110);

const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
gameEl.appendChild(renderer.domElement);

const hemi = new THREE.HemisphereLight(0xffffff, 0x335533, 1.4);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(20, 45, 15);
sun.castShadow = true;
scene.add(sun);

const blockMaterials = {
  [CONFIG.BLOCKS.GRASS]: new THREE.MeshLambertMaterial({ color: 0x3ead42 }),
  [CONFIG.BLOCKS.DIRT]: new THREE.MeshLambertMaterial({ color: 0x8a5a2b }),
  [CONFIG.BLOCKS.STONE]: new THREE.MeshLambertMaterial({ color: 0x888888 }),
  [CONFIG.BLOCKS.WOOD]: new THREE.MeshLambertMaterial({ color: 0x8b5a2b }),
  [CONFIG.BLOCKS.LEAF]: new THREE.MeshLambertMaterial({ color: 0x1f8f3a }),
  [CONFIG.BLOCKS.SAND]: new THREE.MeshLambertMaterial({ color: 0xd8c27a })
};
const blockNames = {
  [CONFIG.BLOCKS.GRASS]: 'Grass',
  [CONFIG.BLOCKS.DIRT]: 'Dirt',
  [CONFIG.BLOCKS.STONE]: 'Stone'
};

const cubeGeo = new THREE.BoxGeometry(1, 1, 1);
const playerGeo = new THREE.BoxGeometry(0.7, 1.8, 0.7);
const arrowGeo = new THREE.ConeGeometry(0.08, 0.5, 8);
const playerMat = new THREE.MeshLambertMaterial({ color: 0xff4444 });
const selfMat = new THREE.MeshLambertMaterial({ color: 0x44aaff });
const arrowMat = new THREE.MeshLambertMaterial({ color: 0x222222 });

const blocks = new Map();
const blockMeshes = new Map();
const remotePlayers = new Map();
const arrowMeshes = new Map();
const raycaster = new THREE.Raycaster();

let ws = null;
let multiplayer = false;
let myId = 'singleplayer';
let selectedBlock = CONFIG.BLOCKS.GRASS;
let weapon = 'sword';
let pvp = true;
let hp = CONFIG.MAX_HP;
let alive = true;

const player = {
  pos: new THREE.Vector3(0, CONFIG.RESPAWN_Y, 0),
  vel: new THREE.Vector3(),
  yaw: 0,
  pitch: 0,
  grounded: false
};

const keys = new Set();
let pointerLocked = false;
let lastSend = 0;
let lastSword = 0;
let lastBow = 0;

function key(x, y, z) { return `${x},${y},${z}`; }
function parseKey(k) { return k.split(',').map(Number); }
function getBlock(x, y, z) { return blocks.get(key(x, y, z)) || CONFIG.BLOCKS.AIR; }

function setBlock(x, y, z, type) {
  const k = key(x, y, z);
  if (type === CONFIG.BLOCKS.AIR) {
    blocks.delete(k);
    const mesh = blockMeshes.get(k);
    if (mesh) scene.remove(mesh);
    blockMeshes.delete(k);
    return;
  }
  blocks.set(k, type);
  if (blockMeshes.has(k)) scene.remove(blockMeshes.get(k));
  const mesh = new THREE.Mesh(cubeGeo, blockMaterials[type] || blockMaterials[CONFIG.BLOCKS.DIRT]);
  mesh.position.set(x + 0.5, y + 0.5, z + 0.5);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.block = { x, y, z, type };
  blockMeshes.set(k, mesh);
  scene.add(mesh);
}

function heightAt(x, z) {
  return Math.floor(4 + 2.6 * Math.sin(x * 0.18) + 2.2 * Math.cos(z * 0.15) + 1.4 * Math.sin((x + z) * 0.1));
}

function generateWorld() {
  const S = CONFIG.WORLD_SIZE;
  for (let x = -S; x <= S; x++) {
    for (let z = -S; z <= S; z++) {
      const h = heightAt(x, z);
      for (let y = 0; y <= h; y++) {
        let type = y === h ? CONFIG.BLOCKS.GRASS : (y > h - 3 ? CONFIG.BLOCKS.DIRT : CONFIG.BLOCKS.STONE);
        if (h < 4 && y === h) type = CONFIG.BLOCKS.SAND;
        setBlock(x, y, z, type);
      }
      if (Math.random() < 0.015 && h > 4) makeTree(x, h + 1, z);
    }
  }
}

function makeTree(x, y, z) {
  for (let i = 0; i < 4; i++) setBlock(x, y + i, z, CONFIG.BLOCKS.WOOD);
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) for (let dy = 2; dy <= 4; dy++) {
    if (Math.abs(dx) + Math.abs(dz) + Math.random() < 4.1) setBlock(x + dx, y + dy, z + dz, CONFIG.BLOCKS.LEAF);
  }
}

generateWorld();

const selfBody = new THREE.Mesh(playerGeo, selfMat);
selfBody.visible = false;
scene.add(selfBody);

function connect() {
  try {
    ws = new WebSocket(`ws://${location.host}`);
    ws.onopen = () => { multiplayer = true; modeText.textContent = 'Mode: Multiplayer'; };
    ws.onclose = () => { multiplayer = false; modeText.textContent = 'Mode: Singleplayer/offline'; };
    ws.onerror = () => { multiplayer = false; modeText.textContent = 'Mode: Singleplayer/offline'; };
    ws.onmessage = (ev) => handleServer(JSON.parse(ev.data));
  } catch {
    multiplayer = false;
    modeText.textContent = 'Mode: Singleplayer/offline';
  }
}
connect();

function handleServer(msg) {
  if (msg.type === 'welcome') {
    myId = msg.id;
    for (const p of msg.players) if (p.id !== myId) upsertRemotePlayer(p);
  }
  if (msg.type === 'playerJoined') upsertRemotePlayer(msg.player);
  if (msg.type === 'playerMoved') upsertRemotePlayer(msg.player);
  if (msg.type === 'playerLeft') removeRemotePlayer(msg.id);
  if (msg.type === 'playerPvp') {
    const rp = remotePlayers.get(msg.id);
    if (rp) rp.data.pvp = msg.pvp;
  }
  if (msg.type === 'youDamaged') {
    hp = msg.hp; alive = msg.alive; updateHud();
  }
  if (msg.type === 'playerDamaged') {
    const rp = remotePlayers.get(msg.targetId);
    if (rp) { rp.data.hp = msg.hp; rp.data.alive = msg.alive; rp.mesh.visible = msg.alive; }
  }
  if (msg.type === 'respawned') {
    hp = msg.player.hp; alive = true;
    player.pos.set(msg.player.x, msg.player.y, msg.player.z);
    player.vel.set(0, 0, 0);
    updateHud();
  }
  if (msg.type === 'playerRespawned') upsertRemotePlayer(msg.player);
  if (msg.type === 'arrowSpawn') upsertArrow(msg.arrow);
  if (msg.type === 'arrowsUpdate') for (const a of msg.arrows) upsertArrow(a);
  if (msg.type === 'arrowRemove') removeArrow(msg.id);
}

function upsertRemotePlayer(p) {
  if (p.id === myId) return;
  let rp = remotePlayers.get(p.id);
  if (!rp) {
    const mesh = new THREE.Mesh(playerGeo, playerMat.clone());
    mesh.castShadow = true;
    scene.add(mesh);
    rp = { mesh, data: p };
    remotePlayers.set(p.id, rp);
  }
  rp.data = p;
  rp.mesh.position.set(p.x, p.y + 0.9, p.z);
  rp.mesh.rotation.y = p.yaw;
  rp.mesh.visible = p.alive;
  playersText.textContent = `Players: ${remotePlayers.size + 1}`;
}

function removeRemotePlayer(id) {
  const rp = remotePlayers.get(id);
  if (rp) scene.remove(rp.mesh);
  remotePlayers.delete(id);
  playersText.textContent = `Players: ${remotePlayers.size + 1}`;
}

function upsertArrow(a) {
  let mesh = arrowMeshes.get(a.id);
  if (!mesh) {
    mesh = new THREE.Mesh(arrowGeo, arrowMat);
    scene.add(mesh);
    arrowMeshes.set(a.id, mesh);
  }
  mesh.position.set(a.x, a.y, a.z);
  mesh.lookAt(a.x + a.vx, a.y + a.vy, a.z + a.vz);
}

function removeArrow(id) {
  const m = arrowMeshes.get(id);
  if (m) scene.remove(m);
  arrowMeshes.delete(id);
}

function updateHud() {
  hpBar.style.width = `${Math.max(0, hp)}%`;
  hpText.textContent = `HP: ${hp} / ${CONFIG.MAX_HP}`;
  modeText.textContent = `Mode: ${multiplayer ? 'Multiplayer' : 'Singleplayer/offline'}`;
  weaponText.textContent = `Weapon: ${weapon[0].toUpperCase() + weapon.slice(1)}`;
  blockText.textContent = `Block: ${blockNames[selectedBlock]}`;
  pvpText.textContent = `PvP: ${pvp ? 'ON' : 'OFF'}`;
  deathScreen.classList.toggle('hidden', alive);
}
updateHud();

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

renderer.domElement.addEventListener('click', () => renderer.domElement.requestPointerLock());
document.addEventListener('pointerlockchange', () => pointerLocked = document.pointerLockElement === renderer.domElement);
document.addEventListener('mousemove', (e) => {
  if (!pointerLocked || !alive) return;
  player.yaw -= e.movementX * 0.0022;
  player.pitch -= e.movementY * 0.0022;
  player.pitch = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, player.pitch));
});

document.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'Digit1') selectedBlock = CONFIG.BLOCKS.GRASS;
  if (e.code === 'Digit2') selectedBlock = CONFIG.BLOCKS.DIRT;
  if (e.code === 'Digit3') selectedBlock = CONFIG.BLOCKS.STONE;
  if (e.code === 'KeyQ') weapon = 'sword';
  if (e.code === 'KeyE') weapon = 'bow';
  if (e.code === 'KeyP') {
    pvp = !pvp;
    send({ type: 'togglePvp', pvp });
  }
  if (e.code === 'KeyM') connect();
  if (e.code === 'KeyR' && !alive) respawn();
  updateHud();
});
document.addEventListener('keyup', (e) => keys.delete(e.code));

document.addEventListener('mousedown', (e) => {
  if (!alive || !pointerLocked) return;
  if (e.button === 0) leftAction();
  if (e.button === 2) placeBlock();
});
document.addEventListener('contextmenu', e => e.preventDefault());

function cameraDirection() {
  const dir = new THREE.Vector3(0, 0, -1);
  const euler = new THREE.Euler(player.pitch, player.yaw, 0, 'YXZ');
  dir.applyEuler(euler).normalize();
  return dir;
}

function leftAction() {
  if (weapon === 'sword') swordAttack();
  else bowShot();
  breakBlock();
}

function breakBlock() {
  raycaster.set(camera.position, cameraDirection());
  const hits = raycaster.intersectObjects([...blockMeshes.values()], false);
  if (hits[0] && hits[0].distance < 6) {
    const b = hits[0].object.userData.block;
    setBlock(b.x, b.y, b.z, CONFIG.BLOCKS.AIR);
  }
}

function placeBlock() {
  raycaster.set(camera.position, cameraDirection());
  const hits = raycaster.intersectObjects([...blockMeshes.values()], false);
  if (hits[0] && hits[0].distance < 6) {
    const b = hits[0].object.userData.block;
    const n = hits[0].face.normal;
    const x = b.x + Math.round(n.x), y = b.y + Math.round(n.y), z = b.z + Math.round(n.z);
    if (Math.abs(player.pos.x - (x + 0.5)) < 0.8 && Math.abs(player.pos.z - (z + 0.5)) < 0.8 && Math.abs(player.pos.y - y) < 2.3) return;
    setBlock(x, y, z, selectedBlock);
  }
}

function swordAttack() {
  const now = performance.now();
  if (now - lastSword < CONFIG.SWORD_COOLDOWN_MS) return;
  lastSword = now;
  let best = null, bestDist = Infinity;
  for (const [id, rp] of remotePlayers) {
    const d = rp.mesh.position.distanceTo(camera.position);
    if (d < bestDist) { best = id; bestDist = d; }
  }
  if (best && bestDist <= CONFIG.SWORD_RANGE + 1) send({ type: 'swordAttack', targetId: best });
}

function bowShot() {
  const now = performance.now();
  if (now - lastBow < CONFIG.BOW_COOLDOWN_MS) return;
  lastBow = now;
  const d = cameraDirection().multiplyScalar(CONFIG.ARROW_SPEED);
  if (multiplayer) send({ type: 'bowShot', vx: d.x, vy: d.y, vz: d.z });
  else localArrow(d);
}

function localArrow(v) {
  const id = `local-${Math.random()}`;
  const mesh = new THREE.Mesh(arrowGeo, arrowMat);
  mesh.position.copy(camera.position);
  scene.add(mesh);
  arrowMeshes.set(id, mesh);
  setTimeout(() => removeArrow(id), 1500);
}

function send(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function respawn() {
  if (multiplayer) send({ type: 'respawn' });
  else {
    hp = CONFIG.MAX_HP; alive = true;
    player.pos.set(0, CONFIG.RESPAWN_Y, 0);
    player.vel.set(0, 0, 0);
    updateHud();
  }
}

function blockCollision(pos) {
  const minX = Math.floor(pos.x - CONFIG.PLAYER_RADIUS);
  const maxX = Math.floor(pos.x + CONFIG.PLAYER_RADIUS);
  const minY = Math.floor(pos.y);
  const maxY = Math.floor(pos.y + CONFIG.PLAYER_HEIGHT);
  const minZ = Math.floor(pos.z - CONFIG.PLAYER_RADIUS);
  const maxZ = Math.floor(pos.z + CONFIG.PLAYER_RADIUS);
  for (let x = minX; x <= maxX; x++) for (let y = minY; y <= maxY; y++) for (let z = minZ; z <= maxZ; z++) {
    if (getBlock(x, y, z) !== CONFIG.BLOCKS.AIR) return true;
  }
  return false;
}

function physics(dt) {
  if (!alive) return;
  const speed = keys.has('ShiftLeft') ? CONFIG.SPRINT_SPEED : CONFIG.MOVE_SPEED;
  const forward = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw) * -1);
  const right = new THREE.Vector3(Math.cos(player.yaw), 0, Math.sin(player.yaw));
  const wish = new THREE.Vector3();
  if (keys.has('KeyW')) wish.add(forward);
  if (keys.has('KeyS')) wish.sub(forward);
  if (keys.has('KeyD')) wish.add(right);
  if (keys.has('KeyA')) wish.sub(right);
  if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(speed);

  player.vel.x = wish.x;
  player.vel.z = wish.z;
  player.vel.y -= CONFIG.GRAVITY * dt;
  if (keys.has('Space') && player.grounded) {
    player.vel.y = CONFIG.JUMP_FORCE;
    player.grounded = false;
  }

  const tryX = player.pos.clone(); tryX.x += player.vel.x * dt;
  if (!blockCollision(tryX)) player.pos.x = tryX.x;
  const tryZ = player.pos.clone(); tryZ.z += player.vel.z * dt;
  if (!blockCollision(tryZ)) player.pos.z = tryZ.z;
  const tryY = player.pos.clone(); tryY.y += player.vel.y * dt;
  if (!blockCollision(tryY)) {
    player.pos.y = tryY.y;
    player.grounded = false;
  } else {
    if (player.vel.y < -12) damageSelf(Math.floor((-player.vel.y - 12) * 3), 'fall');
    player.grounded = player.vel.y < 0;
    player.vel.y = 0;
  }

  if (player.pos.y < -20) damageSelf(999, 'void');
}

function damageSelf(amount) {
  hp = Math.max(0, hp - amount);
  if (hp <= 0) alive = false;
  updateHud();
}

function syncNetwork() {
  const now = performance.now();
  if (!multiplayer || now - lastSend < 50) return;
  lastSend = now;
  send({
    type: 'move',
    x: player.pos.x, y: player.pos.y, z: player.pos.z,
    yaw: player.yaw, pitch: player.pitch,
    weapon
  });
}

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  physics(dt);

  camera.position.set(player.pos.x, player.pos.y + 1.62, player.pos.z);
  camera.rotation.order = 'YXZ';
  camera.rotation.y = player.yaw;
  camera.rotation.x = player.pitch;
  selfBody.position.set(player.pos.x, player.pos.y + 0.9, player.pos.z);
  syncNetwork();

  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
