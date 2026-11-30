/**
 * Room Manager module for "Anfitrión de Fiestas"
 * Handles room lifecycle, 4-character code generation, player sessions,
 * avatar assignment, and state synchronization (public for Host, private for Players).
 */

import { calculateDynamicRounds } from './rules/gameRulesConfig.js';
import { getGameRuleMeta, resolveRoomPlayMode } from './core/contracts.js';

// Readable characters omitting ambiguous symbols (no '0', 'O', '1', 'I')
const CODE_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 4;

// Sculpted Jackbox-grade character cast pool (no OS emojis as artwork)
export const AVATAR_POOL = [
  { id: 'crimson', image: '/assets/cast/crimson.png', color: '#E63946', accentDark: '#9E1C26', label: 'Brutus Arcilla', emoji: '🟥' },
  { id: 'tangerine', image: '/assets/cast/tangerine.png', color: '#FF7B1C', accentDark: '#B34400', label: 'Chispita Naranja', emoji: '🟧' },
  { id: 'lemon', image: '/assets/cast/lemon.png', color: '#FFD60A', accentDark: '#9E7E00', label: 'Ojo Limón', emoji: '🟨' },
  { id: 'mint', image: '/assets/cast/mint.png', color: '#06D6A0', accentDark: '#047A5B', label: 'Rex Menta', emoji: '🟩' },
  { id: 'cyan', image: '/assets/cast/cyan.png', color: '#00D4FF', accentDark: '#007799', label: 'Cubo Pop', emoji: '🟦' },
  { id: 'cobalt', image: '/assets/cast/cobalt.png', color: '#3B82F6', accentDark: '#1D4ED8', label: 'Dino Azul', emoji: '🔷' },
  { id: 'violet', image: '/assets/cast/violet.png', color: '#9B5DE5', accentDark: '#5B21B6', label: 'Mora Imp', emoji: '🟪' },
  { id: 'magenta', image: '/assets/cast/magenta.png', color: '#FF2E93', accentDark: '#9D174D', label: 'Lila Spark', emoji: '🩷' }
];

export class RoomManager {
  constructor() {
    /** @type {Map<string, Object>} Map<roomCode, RoomData> */
    this.rooms = new Map();
    /** @type {Map<string, { roomCode: string, isHost: boolean }>} Map<socketId, sessionInfo> */
    this.socketMap = new Map();
  }

  /**
   * Generates a unique 4-character room code.
   * @returns {string} 4-character alphanumeric uppercase code
   */
  generateCode() {
    let code = '';
    let attempts = 0;
    const maxAttempts = 1000;

    do {
      code = '';
      for (let i = 0; i < CODE_LENGTH; i++) {
        const randomIndex = Math.floor(Math.random() * CODE_CHARSET.length);
        code += CODE_CHARSET[randomIndex];
      }
      attempts++;
      if (attempts > maxAttempts) {
        throw new Error('Unable to generate unique room code (namespace full)');
      }
    } while (this.rooms.has(code));

    return code;
  }

  /**
   * Selects an avatar for a new player, preferring ones not yet chosen in the room.
   * @param {Object} room 
   * @returns {{ emoji: string, color: string, label: string }}
   */
  assignAvatar(room) {
    const usedIds = new Set(
      Array.from(room.players.values()).map(p => p.avatar?.id || p.avatar?.emoji)
    );
    const available = AVATAR_POOL.filter(a => !usedIds.has(a.id));

    if (available.length > 0) {
      const idx = Math.floor(Math.random() * available.length);
      return { ...available[idx] };
    }
    const idx = Math.floor(Math.random() * AVATAR_POOL.length);
    return { ...AVATAR_POOL[idx] };
  }

  /**
   * Creates a new empty room and assigns the host socket.
   * @param {string} hostSocketId 
   * @returns {Object} Newly created room object
   */
  createRoom(hostSocketId) {
    if (!hostSocketId) {
      throw new Error('hostSocketId is required to create a room');
    }

    const code = this.generateCode();
    const initialMeta = getGameRuleMeta('duelo-ocurrencias');
    const room = {
      code,
      hostSocketId,
      hostConnected: true,
      createdAt: Date.now(),
      status: 'LOBBY', // 'LOBBY' | 'IN_GAME' | 'FINISHED'
      currentGame: null,
      selectedGameId: 'duelo-ocurrencias',
      playMode: 'FFA', // 'FFA' | 'TEAMS' | '1V1'
      allowedModes: initialMeta.modes,
      totalRounds: 3,
      hostPersonality: 'FAMILIAR_SARCASTICO',
      audience: 'familia', // 'familia' | 'cerebritos' | 'parejas' | 'amigos'
      players: new Map(), // socketId -> Player
      minPlayers: initialMeta.minPlayers,
      maxPlayers: initialMeta.maxPlayers
    };

    this.rooms.set(code, room);
    this.socketMap.set(hostSocketId, { roomCode: code, isHost: true });

    console.log(`[RoomManager] Room created: ${code} (Host: ${hostSocketId})`);
    return room;
  }

  reclaimHost(roomCode, newHostSocketId) {
    if (!roomCode || !newHostSocketId) return null;
    const room = this.rooms.get(String(roomCode).toUpperCase().trim());
    if (!room) return null;
    if (room.hostSocketId && room.hostSocketId !== newHostSocketId) {
      this.socketMap.delete(room.hostSocketId);
    }
    room.hostSocketId = newHostSocketId;
    room.hostConnected = true;
    this.socketMap.set(newHostSocketId, { roomCode: room.code, isHost: true });
    console.log(`[RoomManager] Host reclaimed room ${room.code} (New Host: ${newHostSocketId})`);
    return room;
  }

  /**
   * Keeps room.playMode and room.allowedModes synced automatically to game + connected player count.
   */
  syncAutoPlayMode(room) {
    if (!room) return;
    const gameId = room.selectedGameId || 'duelo-ocurrencias';
    const meta = getGameRuleMeta(gameId);
    const activeCount = Array.from(room.players.values()).filter(p => p.connected).length;
    const resolved = resolveRoomPlayMode(gameId, activeCount, room.playMode);
    room.minPlayers = meta.minPlayers;
    room.maxPlayers = meta.maxPlayers;
    room.allowedModes = resolved.allowedModes;
    room.playMode = resolved.playMode;
    this.rebalanceTeamsIfNeeded(room);
  }

  /**
   * Updates selected party game and enforces its honest minPlayers & allowed playModes.
   * @param {string} code 
   * @param {string} gameId 
   * @returns {boolean}
   */
  setSelectedGame(code, gameId) {
    const room = this.getRoom(code);
    if (!room) return false;
    room.selectedGameId = gameId;
    this.syncAutoPlayMode(room);
    const activeCount = Array.from(room.players.values()).filter(p => p.connected).length || 3;
    const pacing = calculateDynamicRounds(gameId, activeCount);
    room.totalRounds = pacing.rounds;
    return true;
  }

  setPlayMode(code, mode) {
    const room = this.getRoom(code);
    if (!room) return false;
    this.syncAutoPlayMode(room);
    const clean = String(mode || '').toUpperCase();
    if (!room.allowedModes.includes(clean)) return false;
    room.playMode = clean;
    this.rebalanceTeamsIfNeeded(room);
    return true;
  }

  rebalanceTeamsIfNeeded(room) {
    const players = Array.from(room.players.values());
    let reds = players.filter(p => p.team === 'red').length;
    let blues = players.filter(p => p.team === 'blue').length;
    for (const p of players) {
      if (p.team !== 'red' && p.team !== 'blue') {
        if (reds <= blues) {
          p.team = 'red';
          reds++;
        } else {
          p.team = 'blue';
          blues++;
        }
      }
    }
  }

  switchPlayerTeam(code, socketId, preferredTeam = null) {
    const room = this.getRoom(code);
    if (!room || room.status !== 'LOBBY') return false;
    const player = room.players.get(socketId);
    if (!player) return false;
    const targetTeam = (preferredTeam === 'red' || preferredTeam === 'blue')
      ? preferredTeam
      : (player.team === 'red' ? 'blue' : 'red');
    if (player.team === targetTeam) return true;

    const allPlayers = Array.from(room.players.values());
    const targetCount = allPlayers.filter(p => p.team === targetTeam).length;
    const maxPerTeam = Math.ceil(allPlayers.length / 2);
    // Prevent leaving an empty team or unbalanced 4v0 / 3v1 lobbies!
    if (allPlayers.length >= 2 && targetCount >= maxPerTeam) {
      return false;
    }
    player.team = targetTeam;
    return true;
  }

  /**
   * Updates total rounds for a room (2, 3 or 4).
   * @param {string} code 
   * @param {number} rounds 
   * @returns {boolean}
   */
  setTotalRounds(code, rounds) {
    const room = this.getRoom(code);
    if (!room) return false;
    const r = parseInt(rounds, 10);
    room.totalRounds = (r >= 2 && r <= 6) ? r : 3;
    return true;
  }

  /**
   * Updates audience / age rating.
   * @param {string} code 
   * @param {string} audience 
   * @returns {boolean}
   */
  setAudience(code, audience) {
    const room = this.getRoom(code);
    if (!room) return false;
    room.audience = audience;
    return true;
  }

  /**
   * Updates host personality for a room.
   * @param {string} code 
   * @param {string} personalityId
   * @returns {boolean}
   */
  setHostPersonality(code, personalityId) {
    const room = this.getRoom(code);
    if (!room) return false;
    room.hostPersonality = personalityId;
    return true;
  }

  /**
   * Finds a room by its 4-character code (case-insensitive).
   * @param {string} code 
   * @returns {Object|null}
   */
  getRoom(code) {
    if (!code) return null;
    const normalized = String(code).trim().toUpperCase();
    return this.rooms.get(normalized) || null;
  }

  /**
   * Retrieves session info by socketId.
   * @param {string} socketId 
   * @returns {{ roomCode: string, isHost: boolean }|null}
   */
  getSession(socketId) {
    return this.socketMap.get(socketId) || null;
  }

  /**
   * Adds a player to a room.
   * Validates code existence, name uniqueness, and lobby status.
   * @param {string} code 
   * @param {string} playerName 
   * @param {string} socketId 
   * @returns {{ success: boolean, error?: string, room?: Object, player?: Object }}
   */
  joinRoom(code, playerName, socketId, options = {}) {
    const room = this.getRoom(code);
    if (!room) {
      return { success: false, error: 'La sala especificada no existe.' };
    }

    const cleanName = (playerName || '').trim();
    const clientIp = options.clientIp || null;
    const deviceToken = options.deviceToken || null;
    const customAvatar = options.customAvatar || null;
    const requestedAvatarId = options.avatarId || customAvatar?.id || null;
    const poolMatch = requestedAvatarId ? AVATAR_POOL.find(a => a.id === requestedAvatarId) : null;
    const resolvedAvatar = poolMatch
      ? { ...poolMatch }
      : (customAvatar && customAvatar.image ? customAvatar : null);

    // 1. Check for reconnection by deviceToken AND name (protects against multi-tab sharing token)
    let existingPlayerEntry = null;
    if (deviceToken && cleanName) {
      existingPlayerEntry = Array.from(room.players.entries()).find(
        ([, p]) => p.deviceToken === deviceToken && p.name.toLowerCase() === cleanName.toLowerCase()
      );
    }

    // 2. Fallback: match by IP address only if player disconnected, name matches, and no hijacked/omitted token
    if (!existingPlayerEntry && clientIp && cleanName) {
      existingPlayerEntry = Array.from(room.players.entries()).find(
        ([, p]) =>
          !p.connected &&
          p.clientIp === clientIp &&
          p.name.toLowerCase() === cleanName.toLowerCase() &&
          ((!p.deviceToken && !deviceToken) || p.deviceToken === deviceToken)
      );
    }

    // 3. Fallback: match by player name ONLY in LOBBY (prevents IN_GAME session/role hijack!)
    if (!existingPlayerEntry && room.status === 'LOBBY' && cleanName) {
      existingPlayerEntry = Array.from(room.players.entries()).find(
        ([, p]) => !p.connected && p.name.toLowerCase() === cleanName.toLowerCase()
      );
    }

    if (existingPlayerEntry) {
      const [oldSocketId, existingPlayer] = existingPlayerEntry;

      // Reconnect player smoothly
      if (!existingPlayer.connected || oldSocketId !== socketId) {
        console.log(`[RoomManager] Player '${existingPlayer.name}' reconnected via deviceToken/IP to socket ${socketId}`);
        room.players.delete(oldSocketId);
        this.socketMap.delete(oldSocketId);

        existingPlayer.id = socketId;
        existingPlayer.connected = true;
        if (clientIp) existingPlayer.clientIp = clientIp;
        if (deviceToken) existingPlayer.deviceToken = deviceToken;
        if (resolvedAvatar) existingPlayer.avatar = resolvedAvatar;
        if (cleanName && cleanName.length >= 2) existingPlayer.name = cleanName;

        room.players.set(socketId, existingPlayer);
        this.socketMap.set(socketId, { roomCode: room.code, isHost: false });

        if (room.currentGame && typeof room.currentGame.handlePlayerReconnect === 'function') {
          room.currentGame.handlePlayerReconnect(oldSocketId, socketId);
        }

        return { success: true, room, player: existingPlayer, reconnected: true };
      }

      return { success: false, error: 'Ya existe un jugador activo con ese nombre en la sala.' };
    }

    if (!cleanName || cleanName.length < 2 || cleanName.length > 16) {
      return { success: false, error: 'El nombre debe tener entre 2 y 16 caracteres.' };
    }

    // Check if room is full
    const activePlayers = Array.from(room.players.values()).filter(p => p.connected);
    if (activePlayers.length >= room.maxPlayers) {
      return { success: false, error: `La sala está llena (máximo ${room.maxPlayers} jugadores).` };
    }

    // New players cannot join while game is actively running
    if (room.status !== 'LOBBY') {
      return { success: false, error: 'El juego ya ha comenzado en esta sala.' };
    }

    const existingList = Array.from(room.players.values());
    const redCount = existingList.filter(p => p.team === 'red').length;
    const blueCount = existingList.filter(p => p.team === 'blue').length;
    const avatar = resolvedAvatar || this.assignAvatar(room);
    const player = {
      id: socketId,
      name: cleanName,
      avatar,
      team: redCount <= blueCount ? 'red' : 'blue',
      score: 0,
      connected: true,
      clientIp,
      deviceToken,
      joinedAt: Date.now()
    };

    room.players.set(socketId, player);
    this.socketMap.set(socketId, { roomCode: room.code, isHost: false });
    if (room.status === 'LOBBY') {
      this.syncAutoPlayMode(room);
    }

    console.log(`[RoomManager] Player '${cleanName}' joined room ${room.code} (${player.avatar?.emoji || '👤'}) [IP: ${clientIp || 'local'}]`);
    return { success: true, room, player, reconnected: false };
  }

  /**
   * Handles player or host disconnect.
   * @param {string} socketId 
   * @returns {{ roomCode: string, isHost: boolean, player?: Object, room?: Object }|null}
   */
  handleDisconnect(socketId) {
    const session = this.socketMap.get(socketId);
    if (!session) return null;

    const { roomCode, isHost } = session;
    const room = this.rooms.get(roomCode);
    if (!room) {
      this.socketMap.delete(socketId);
      return null;
    }

    if (isHost) {
      room.hostConnected = false;
      console.log(`[RoomManager] Host disconnected from room ${roomCode}`);
      // If room is still in lobby and has no players, clean it up immediately
      if (room.status === 'LOBBY' && room.players.size === 0) {
        this.rooms.delete(roomCode);
        this.socketMap.delete(socketId);
        console.log(`[RoomManager] Empty room ${roomCode} destroyed.`);
      }
      return { roomCode, isHost: true, room };
    } else {
      const player = room.players.get(socketId);
      if (player) {
        player.connected = false;
        console.log(`[RoomManager] Player '${player.name}' disconnected from room ${roomCode}`);

        // In LOBBY, remove disconnected players completely to free names and avatars
        if (room.status === 'LOBBY') {
          room.players.delete(socketId);
          this.socketMap.delete(socketId);
          this.syncAutoPlayMode(room);
        }

        if (room.currentGame && typeof room.currentGame.handlePlayerDisconnect === 'function') {
          room.currentGame.handlePlayerDisconnect(socketId);
        }

        return { roomCode, isHost: false, player, room };
      }
    }

    return null;
  }

  /**
   * Explicitly removes a player from a room (e.g. kicked or left voluntarily).
   * @param {string} socketId 
   * @returns {boolean}
   */
  removePlayer(socketId) {
    const session = this.socketMap.get(socketId);
    if (!session || session.isHost) return false;

    const room = this.rooms.get(session.roomCode);
    if (room) {
      room.players.delete(socketId);
      this.socketMap.delete(socketId);
      if (room.status === 'LOBBY') {
        this.syncAutoPlayMode(room);
      }
      if (room.currentGame && typeof room.currentGame.handlePlayerDisconnect === 'function') {
        room.currentGame.handlePlayerDisconnect(socketId);
      }
      return true;
    }
    return false;
  }

  /**
   * Destroys an existing room and cleans up all mapped sockets.
   * @param {string} code 
   */
  destroyRoom(code) {
    const room = this.getRoom(code);
    if (!room) return;

    if (room.hostSocketId) {
      this.socketMap.delete(room.hostSocketId);
    }
    for (const socketId of room.players.keys()) {
      this.socketMap.delete(socketId);
    }

    if (room.currentGame && typeof room.currentGame.destroy === 'function') {
      room.currentGame.destroy();
    }

    this.rooms.delete(room.code);
    console.log(`[RoomManager] Room ${room.code} destroyed.`);
  }

  /**
   * Returns public state intended for the common TV/Host screen.
   * Does NOT reveal private unsubmitted player answers or unvoted choices.
   * @param {string} code 
   * @returns {Object|null}
   */
  getPublicState(code) {
    const room = this.getRoom(code);
    if (!room) return null;

    const playersList = Array.from(room.players.values()).map(p => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      team: p.team || 'red',
      score: p.score,
      connected: p.connected
    }));

    let gameState = null;
    if (room.currentGame && typeof room.currentGame.getPublicState === 'function') {
      gameState = room.currentGame.getPublicState();
    }

    if (room.status === 'LOBBY') {
      this.syncAutoPlayMode(room);
      const activeForPacing = playersList.filter(p => p.connected).length || 3;
      const dynamicPacingReset = calculateDynamicRounds(room.selectedGameId || 'duelo-ocurrencias', activeForPacing);
      room.totalRounds = dynamicPacingReset.rounds;
    }

    const activeCount = playersList.filter(p => p.connected).length || 3;
    const dynamicPacing = calculateDynamicRounds(room.selectedGameId || 'duelo-ocurrencias', activeCount);

    const meta = getGameRuleMeta(room.selectedGameId || 'duelo-ocurrencias');

    return {
      roomCode: room.code,
      status: room.status,
      hostConnected: room.hostConnected,
      selectedGameId: room.selectedGameId || 'duelo-ocurrencias',
      playMode: room.playMode || meta.modes[0] || 'FFA',
      allowedModes: room.allowedModes || meta.modes,
      totalRounds: room.totalRounds || dynamicPacing.rounds,
      dynamicPacing,
      audience: room.audience || 'familia',
      hostPersonality: room.hostPersonality || 'FAMILIAR_SARCASTICO',
      playersCount: playersList.length,
      players: playersList,
      minPlayers: room.minPlayers,
      maxPlayers: room.maxPlayers,
      canStart: playersList.length >= room.minPlayers && room.status === 'LOBBY',
      game: gameState
    };
  }

  /**
   * Returns private state tailored for a specific mobile Player controller.
   * Contains only what that specific player is permitted to see.
   * @param {string} code 
   * @param {string} socketId 
   * @returns {Object|null}
   */
  getPrivateState(code, socketId) {
    const room = this.getRoom(code);
    if (!room) return null;

    const player = room.players.get(socketId);
    if (!player) return null;

    let gamePrivateState = null;
    if (room.currentGame && typeof room.currentGame.getPrivateState === 'function') {
      gamePrivateState = room.currentGame.getPrivateState(socketId);
    }

    return {
      roomCode: room.code,
      status: room.status,
      selectedGameId: room.selectedGameId || 'duelo-ocurrencias',
      playMode: room.playMode || 'FFA',
      allowedModes: room.allowedModes || ['FFA'],
      me: {
        id: player.id,
        name: player.name,
        avatar: player.avatar,
        team: player.team || 'red',
        score: player.score,
        connected: player.connected
      },
      game: gamePrivateState
    };
  }
}

export const roomManager = new RoomManager();
