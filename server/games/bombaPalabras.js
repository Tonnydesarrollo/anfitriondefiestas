/**
 * Game Module: Bomba de Palabras (Anfitrión 3.0)
 * Extends BasePartyGame, Config-First JSON prompts, Spanish anti-gibberish validation,
 * capped balanced pass scoring (x2 final round), and peer Veto button for open categories!
 */

import { BasePartyGame } from '../core/BasePartyGame.js';
import { loadContent, drawUnusedItems } from '../core/contentLoader.js';
import { isPlausibleSpanishWord, normalizeSpanish } from '../core/contracts.js';
import { getMobileCTA, getTutorial } from '../rules/gameRulesConfig.js';

export class BombaPalabras extends BasePartyGame {
  constructor(room, onStateChange, onTimerTick, customRounds = null) {
    super('bomba-palabras', 'Bomba de Palabras', room, onStateChange, onTimerTick, customRounds || 3);

    this.usedPromptKeys = new Set();
    this.currentPrompt = null;
    this.usedWords = new Set();
    this.activePlayerId = null;
    this.activePlayerName = '';
    this.bombTurnTimer = 10;
    this.bombExplodedOnPlayerId = null;
    this.bombPassCount = 0;
    this.playerRoundDeltas = new Map();

    // Peer Veto tracking for open category prompts
    this.lastAcceptedWord = null;
    this.lastAcceptedById = null;
    this.lastAcceptedByName = null;
    this.lastPassPoints = 0;
    this.vetoVoters = new Set();
  }

  start() {
    this.room.status = 'IN_GAME';
    this.currentRound = 1;
    this.usedPromptKeys.clear();
    this.resetAllScores();
    this.startHowToPlayPhase(() => this.startRound(), 10);
  }

  startRound() {
    this.clearCountdown();
    this.phase = 'INTRO';
    this.usedWords.clear();
    this.bombPassCount = 0;
    this.bombTurnTimer = 10;
    this.bombExplodedOnPlayerId = null;
    this.lastAcceptedWord = null;
    this.lastAcceptedById = null;
    this.lastAcceptedByName = null;
    this.vetoVoters.clear();
    this.playerRoundDeltas.clear();
    this.resetRoundGains();
    for (const p of this.room.players.values()) this.playerRoundDeltas.set(p.id, 0);

    const content = loadContent('bomba-palabras');
    const [picked] = drawUnusedItems(content.prompts || [], this.usedPromptKeys, 1, p => p.id || p.prompt);
    this.currentPrompt = picked;

    const activePlayers = this.getConnectedPlayers();
    const firstPlayer = activePlayers[Math.floor(Math.random() * activePlayers.length)];
    this.activePlayerId = firstPlayer?.id || null;
    this.activePlayerName = firstPlayer?.name || 'Jugador';

    this.timer = 4;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.startTickingPhase());
  }

  startTickingPhase() {
    this.phase = 'TICKING';
    this.clearCountdown();
    const baseMax = this.currentRound === this.totalRounds ? 8 : 10;
    this.bombTurnTimer = Math.max(4, baseMax - Math.floor(this.bombPassCount * 0.7));
    this.timer = this.bombTurnTimer;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.detonateBomb());
  }

  submitWord(socketId, word) {
    if (this.phase !== 'TICKING') return { success: false, error: 'La bomba no está activa.' };
    if (socketId !== this.activePlayerId) return { success: false, error: '¡No es tu turno de tener la bomba!' };

    const check = isPlausibleSpanishWord(word);
    if (!check.valid) return { success: false, error: check.reason };

    const cleanWord = check.normalized;
    if (this.usedWords.has(cleanWord)) return { success: false, error: 'Esa palabra ya se usó en esta ronda.' };
    if (this.currentPrompt?.filter && !cleanWord.includes(normalizeSpanish(this.currentPrompt.filter))) {
      return { success: false, error: `Debe contener "${this.currentPrompt.filter}".` };
    }

    this.usedWords.add(cleanWord);
    this.bombPassCount++;

    const mult = this.currentRound === this.totalRounds ? 2 : 1;
    const passPts = Math.min(200, 80 + this.bombPassCount * 15) * mult;
    const activeP = this.room.players.get(socketId);
    if (activeP) {
      activeP.score += passPts;
      activeP.lastRoundGain = (activeP.lastRoundGain || 0) + passPts;
      this.playerRoundDeltas.set(socketId, (this.playerRoundDeltas.get(socketId) || 0) + passPts);
    }

    this.lastAcceptedWord = cleanWord;
    this.lastAcceptedById = socketId;
    this.lastAcceptedByName = activeP?.name || 'Jugador';
    this.lastPassPoints = passPts;
    this.vetoVoters.clear();

    const others = this.getConnectedPlayers().filter(p => p.id !== socketId);
    const nextPlayer = others.length > 0 ? others[Math.floor(Math.random() * others.length)] : activeP;
    this.activePlayerId = nextPlayer?.id || socketId;
    this.activePlayerName = nextPlayer?.name || 'Jugador';

    this.startTickingPhase();
    return { success: true, message: `¡Bomba pasada a ${this.activePlayerName}!` };
  }

  submitVeto(socketId) {
    if (this.phase !== 'TICKING' || !this.lastAcceptedWord || socketId === this.lastAcceptedById) {
      return { success: false, error: 'No hay palabra para vetar.' };
    }
    this.vetoVoters.add(socketId);
    const eligible = Math.max(1, this.getConnectedPlayers().length - 1);
    const needed = Math.ceil(eligible / 2);

    if (this.vetoVoters.size >= needed) {
      // Revert points + send bomb right back to culprit!
      const offender = this.room.players.get(this.lastAcceptedById);
      if (offender) {
        const penalty = this.lastPassPoints + 100;
        offender.score = Math.max(0, offender.score - penalty);
        this.playerRoundDeltas.set(offender.id, (this.playerRoundDeltas.get(offender.id) || 0) - penalty);
        this.activePlayerId = offender.id;
        this.activePlayerName = offender.name;
      }
      this.lastAcceptedWord = null;
      this.vetoVoters.clear();
      this.timer = Math.max(3, this.timer - 1);
      this.notifyStateChange();
      return { success: true, vetoed: true };
    }

    this.notifyStateChange();
    return { success: true, vetoed: false };
  }

  detonateBomb() {
    this.clearCountdown();
    this.phase = 'EXPLOSION';
    this.bombExplodedOnPlayerId = this.activePlayerId;
    const explodedPlayer = this.room.players.get(this.activePlayerId);
    const mult = this.currentRound === this.totalRounds ? 2 : 1;

    if (explodedPlayer) {
      const loss = 150 * mult;
      explodedPlayer.score = Math.max(0, explodedPlayer.score - loss);
      explodedPlayer.lastRoundGain = (explodedPlayer.lastRoundGain || 0) - loss;
      this.playerRoundDeltas.set(explodedPlayer.id, (this.playerRoundDeltas.get(explodedPlayer.id) || 0) - loss);
    }

    for (const p of this.getConnectedPlayers()) {
      if (p.id !== this.activePlayerId) {
        const bonus = 200 * mult;
        p.score += bonus;
        p.lastRoundGain = (p.lastRoundGain || 0) + bonus;
        this.playerRoundDeltas.set(p.id, (this.playerRoundDeltas.get(p.id) || 0) + bonus);
      }
    }

    this.timer = 6;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.startRoundResults());
  }

  startRoundResults() {
    this.clearCountdown();
    this.phase = 'RESULTS';
    this.timer = 7;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => {
      if (this.currentRound < this.totalRounds) {
        this.currentRound++;
        this.startRound();
      } else {
        this.showPodium();
      }
    });
  }

  skipTimer() {
    this.clearCountdown();
    if (this.phase === 'HOW_TO_PLAY') this.startRound();
    else if (this.phase === 'INTRO') this.startTickingPhase();
    else if (this.phase === 'TICKING') this.detonateBomb();
    else if (this.phase === 'EXPLOSION') this.startRoundResults();
    else if (this.phase === 'RESULTS' || this.phase === 'ROUND_RESULTS') {
      if (this.currentRound < this.totalRounds) {
        this.currentRound++;
        this.startRound();
      } else {
        this.showPodium();
      }
    }
  }

  getPublicState() {
    const sortedPlayers = this.buildLeaderboard(p => ({
      roundDelta: this.playerRoundDeltas.get(p.id) || 0
    }));
    const victim = this.room.players.get(this.bombExplodedOnPlayerId);
    const tut = getTutorial('bomba-palabras');

    return {
      gameId: this.id,
      gameTitle: this.title,
      phase: this.phase,
      currentRound: this.currentRound,
      totalRounds: this.totalRounds,
      isDoublePoints: this.currentRound === this.totalRounds,
      timer: this.timer,
      maxTurnTimer: this.bombTurnTimer,
      prompt: this.currentPrompt?.prompt,
      filter: this.currentPrompt?.filter || null,
      activePlayerName: this.activePlayerName,
      activePlayerId: this.activePlayerId,
      lastAcceptedWord: this.lastAcceptedWord,
      lastAcceptedByName: this.lastAcceptedByName,
      bombPassCount: this.bombPassCount,
      usedWordsCount: this.usedWords.size,
      wordsAccepted: Array.from(this.usedWords),
      explodedPlayerName: victim?.name || null,
      explodedPlayerAvatar: victim?.avatar || null,
      tutorial: this.phase === 'HOW_TO_PLAY' ? tut : null,
      howToPlay: tut,
      cta: getMobileCTA('bomba-palabras', this.phase, {}),
      leaderboard: sortedPlayers,
      podium: this.phase === 'PODIUM' ? sortedPlayers.slice(0, 3) : null
    };
  }

  getPrivateState(socketId) {
    const isMyTurn = socketId === this.activePlayerId;
    const canVeto = this.phase === 'TICKING' && !isMyTurn && Boolean(this.lastAcceptedWord) &&
      socketId !== this.lastAcceptedById && !this.vetoVoters.has(socketId) && !this.currentPrompt?.filter;

    return {
      gameId: this.id,
      gameTitle: this.title,
      phase: this.phase,
      currentRound: this.currentRound,
      totalRounds: this.totalRounds,
      timer: this.timer,
      prompt: this.currentPrompt?.prompt,
      filter: this.currentPrompt?.filter || null,
      isMyTurn,
      activePlayerName: this.activePlayerName,
      lastAcceptedWord: this.lastAcceptedWord,
      lastAcceptedByName: this.lastAcceptedByName,
      canVeto,
      bombPassCount: this.bombPassCount,
      cta: getMobileCTA('bomba-palabras', this.phase, { isMyTurn }),
      ...this.computeRankMeta(socketId)
    };
  }
}
