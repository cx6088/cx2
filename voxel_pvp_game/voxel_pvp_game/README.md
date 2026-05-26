# Voxel PvP Sandbox

A browser-based 3D Minecraft-ish starter game with:

- Singleplayer/offline mode
- Multiplayer WebSocket server
- Voxel block placing and breaking
- Procedural terrain chunks
- First-person movement
- Health points
- Sword melee damage
- Bow projectile damage
- PvP toggle
- Respawn
- Basic inventory block selection
- Simple authoritative multiplayer damage handling

## How to run

1. Install Node.js.
2. Open this folder in a terminal.
3. Run:

```bash
npm install
npm start
```

4. Open:

```text
http://localhost:3000
```

## Controls

- WASD: Move
- Mouse: Look around
- Space: Jump
- Click screen: Lock mouse
- Left click: Break block / attack with weapon
- Right click: Place selected block
- 1 / 2 / 3: Select block type
- Q: Sword
- E: Bow
- P: Toggle PvP
- R: Respawn if dead
- M: Toggle singleplayer/multiplayer connection attempt

## Notes

This is not a full Minecraft clone. It is a serious starter framework you can expand.
For a real released game, you would still need:

- Better chunk meshing
- Database world persistence
- Account system
- Anti-cheat hardening
- Optimized physics
- Better models and animations
- Proper server hosting
- Better UI and mobile controls

## Project Structure

```text
public/index.html      Game page
public/style.css       UI styling
public/client.js       Main game client
server/server.js       Multiplayer server
shared/config.js       Shared settings
```
