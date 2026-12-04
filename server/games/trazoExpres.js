/**
 * Game Module: Trazo Exprés (Anfitrión 3.0)
 * Live collaborative drawing on mobile Canvas -> TV 1080p stream.
 * Supports 1v1, Teams (Rojo vs Azul), and Free-For-All cleanly.
 */

import { BasePartyGame } from '../core/BasePartyGame.js';
import { loadContent, drawUnusedItems } from '../core/contentLoader.js';
import { normalizeSpanish, spanishSimilarity } from '../core/contracts.js';
import { getTutorial, getMobileCTA } from '../rules/gameRulesConfig.js';

export class TrazoExpresGame extends BasePartyGame {
  constructor(room, onStateChange = null, onTimerTick = null, customRounds = null) {
    super('trazo-expres', 'Trazo Exprés', room, onStateChange, onTimerTick, customRounds || 4);
    this.usedPromptKeys = new Set();
    this.currentPrompt = null;
    this.drawerId = null;
    this.drawerName = '';
    this.strokes = []; // Array of { points: [{x, y}], color, width }
    this.guessChoices = []; // 4 mixed options (1 correct + 3 decoys)
    this.playerGuesses = new Map(); // socketId -> { guess, isCorrect, timestamp }
    this.guessPhaseStart = 0;
    this.aiCommentary = null;
  }

  start() {
    this.room.status = 'IN_GAME';
    this.currentRound = 1;
    this.usedPromptKeys.clear();
    this.resetAllScores();
    this.startHowToPlayPhase(() => this.startRound(), 8);
  }

  startRound() {
    this.clearCountdown();
    this.strokes = [];
    this.playerGuesses.clear();
    this.guessChoices = [];
    this.aiCommentary = null;
    this.resetRoundGains();

    const content = loadContent('trazo-expres');
    const audience = this.room.audience || 'familia';
    let pool = (content.prompts || []).filter(p => (p.audiences || []).includes(audience));
    if (pool.length === 0) pool = content.prompts || [];

    const [picked] = drawUnusedItems(pool, this.usedPromptKeys, 1, p => p.word, this.getRoomContentHistory(), this.id);
    this.currentPrompt = picked || { word: 'Gato con sombrero', category: 'Animales', decoys: ['Perro', 'Zorro', 'Ratón'] };

    const players = this.getConnectedPlayers();
    let drawerPool = players;
    if (this.getPlayMode() === 'TEAMS') {
      const targetTeam = this.currentRound % 2 === 1 ? 'red' : 'blue';
      const teamPlayers = players.filter(p => (p.team || 'red') === targetTeam);
      if (teamPlayers.length > 0) drawerPool = teamPlayers;
    }
    const drawer = drawerPool[Math.floor((this.currentRound - 1) / (this.getPlayMode() === 'TEAMS' ? 2 : 1)) % Math.max(1, drawerPool.length)];
    this.drawerId = drawer?.id || null;
    this.drawerName = drawer?.name || 'Artista';

    const decoys = Array.isArray(this.currentPrompt.decoys) ? this.currentPrompt.decoys.slice(0, 3) : [];
    this.guessChoices = [this.currentPrompt.word, ...decoys].sort(() => Math.random() - 0.5);

    this.phase = 'INTRO';
    this.timer = 4;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.startDrawingPhase());
  }

  startDrawingPhase() {
    this.clearCountdown();
    this.phase = 'DRAWING';
    this.timer = 45;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.startGuessingPhase());
  }

  getEligibleGuessers() {
    const players = this.getConnectedPlayers();
    const drawer = this.room.players.get(this.drawerId);
    if (this.getPlayMode() === 'TEAMS' && drawer) {
      const teammates = players.filter(p => p.id !== this.drawerId && p.team === drawer.team);
      if (teammates.length > 0) return teammates;
    }
    return players.filter(p => p.id !== this.drawerId);
  }

  submitStroke(socketId, strokeData) {
    if (this.phase !== 'DRAWING' || socketId !== this.drawerId) {
      return { success: false, error: 'Solo el dibujante activo puede trazar ahora.' };
    }
    if (strokeData?.clear) {
      this.strokes = [];
      this.notifyStateChange();
      return { success: true };
    }
    if (strokeData?.undo) {
      this.strokes.pop();
      this.notifyStateChange();
      return { success: true };
    }
    const pts = Array.isArray(strokeData?.points) ? strokeData.points.slice(0, 80) : [];
    if (pts.length === 0) return { success: false };

    const safePoints = pts.map(pt => ({
      x: Math.max(0, Math.min(1, Number(pt.x) || 0)),
      y: Math.max(0, Math.min(1, Number(pt.y) || 0))
    }));

    if (this.strokes.length < 140) {
      this.strokes.push({
        points: safePoints,
        color: String(strokeData.color || '#12101d').slice(0, 16),
        width: Math.max(2, Math.min(14, Number(strokeData.width) || 5))
      });
    }
    this.notifyStateChange();
    return { success: true };
  }

  finishDrawingEarly(socketId) {
    if (this.phase !== 'DRAWING' || socketId !== this.drawerId) return { success: false };
    const allPts = this.strokes.flatMap(s => s.points || []);
    const xs = allPts.map(p => p.x);
    const ys = allPts.map(p => p.y);
    const span = allPts.length > 0 ? Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) : 0;
    if (this.strokes.length === 0 || allPts.length < 2 || span < 0.03) {
      return { success: false, error: '¡Dibuja al menos un trazo real en el lienzo antes de enviar!' };
    }
    this.clearCountdown();
    this.startGuessingPhase();
    return { success: true };
  }

  startGuessingPhase() {
    this.clearCountdown();
    this.phase = 'GUESSING';
    this.guessPhaseStart = Date.now();
    this.timer = 22;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.finishGuessingPhase());
  }

  submitGuess(socketId, guessText) {
    if (this.phase !== 'GUESSING') return { success: false, error: 'Aún no es momento de adivinar.' };
    if (socketId === this.drawerId) return { success: false, error: 'El dibujante no adivina su propia obra.' };

    const eligible = this.getEligibleGuessers();
    if (!eligible.some(p => p.id === socketId)) {
      return { success: false, error: 'En Modo Equipos adivina el bando del dibujante.' };
    }
    if (this.playerGuesses.has(socketId)) {
      return { success: false, error: 'Ya enviaste tu respuesta.' };
    }

    const clean = String(guessText || '').trim().slice(0, 60);
    if (!clean) return { success: false, error: 'Selecciona o escribe tu respuesta.' };

    const target = this.currentPrompt?.word || '';
    const isCorrect = normalizeSpanish(clean) === normalizeSpanish(target) || spanishSimilarity(clean, target) >= 0.86;
    this.playerGuesses.set(socketId, {
      guess: clean,
      isCorrect,
      timestamp: Date.now() - this.guessPhaseStart
    });
    this.notifyStateChange();

    if (eligible.every(p => this.playerGuesses.has(p.id))) {
      this.scheduleTimeout(450, () => {
        if (this.phase === 'GUESSING') this.finishGuessingPhase();
      });
    }
    return { success: true, isCorrect };
  }

  finishGuessingPhase() {
    this.clearCountdown();
    this.phase = 'REVEAL';
    this.timer = 7;

    const mult = this.currentRound === this.totalRounds ? 2 : 1;
    const correctEntries = Array.from(this.playerGuesses.entries())
      .filter(([, g]) => g.isCorrect)
      .sort((a, b) => a[1].timestamp - b[1].timestamp);

    correctEntries.forEach(([pId], rank) => {
      const p = this.room.players.get(pId);
      if (p) {
        const gain = (450 + (rank === 0 ? 200 : 50)) * mult;
        p.score = (p.score || 0) + gain;
        p.lastRoundGain = gain;
      }
    });

    const drawer = this.room.players.get(this.drawerId);
    if (drawer && correctEntries.length > 0) {
      const artistPts = Math.min(800 * mult, (250 + correctEntries.length * 150) * mult);
      drawer.score = (drawer.score || 0) + artistPts;
      drawer.lastRoundGain = artistPts;
    }

    this.aiCommentary = correctEntries.length > 0
      ? `¡Obra maestra de ${this.drawerName}! Era "${this.currentPrompt?.word}". ¡${correctEntries.length} acierto(s)!`
      : `¡Arte demasiado abstracto! Era "${this.currentPrompt?.word}" y nadie lo descifró.`;

    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.finishRound());
  }

  finishRound() {
    this.clearCountdown();
    this.phase = 'RESULTS';
    this.timer = 5;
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

  handlePlayerDisconnect(socketId) {
    if (this.phase === 'DRAWING' && socketId === this.drawerId) {
      this.clearCountdown();
      this.startGuessingPhase();
    } else if (this.phase === 'GUESSING') {
      const eligible = this.getEligibleGuessers();
      if (eligible.length > 0 && eligible.every(p => this.playerGuesses.has(p.id))) {
        this.scheduleTimeout(350, () => {
          if (this.phase === 'GUESSING') this.finishGuessingPhase();
        });
      }
    }
  }

  skipTimer() {
    this.clearCountdown();
    if (this.phase === 'HOW_TO_PLAY') this.startRound();
    else if (this.phase === 'INTRO') this.startDrawingPhase();
    else if (this.phase === 'DRAWING') this.startGuessingPhase();
    else if (this.phase === 'GUESSING') this.finishGuessingPhase();
    else if (this.phase === 'REVEAL') this.finishRound();
    else if (this.phase === 'RESULTS') {
      if (this.currentRound < this.totalRounds) {
        this.currentRound++;
        this.startRound();
      } else {
        this.showPodium();
      }
    }
  }

  migratePlayerMaps(oldId, newId) {
    if (this.drawerId === oldId) this.drawerId = newId;
    if (this.playerGuesses.has(oldId)) {
      this.playerGuesses.set(newId, this.playerGuesses.get(oldId));
      this.playerGuesses.delete(oldId);
    }
  }

  getPublicState() {
    const isReveal = ['REVEAL', 'RESULTS', 'PODIUM'].includes(this.phase);
    const eligibleIds = new Set(this.getEligibleGuessers().map(p => p.id));
    const leaderboard = this.buildLeaderboard(p => {
      const g = this.playerGuesses.get(p.id);
      return {
        isDrawer: p.id === this.drawerId,
        isEligibleGuesser: eligibleIds.has(p.id),
        hasGuessed: Boolean(g),
        guessedCorrectly: isReveal && g ? g.isCorrect : null
      };
    });

    const tut = getTutorial('trazo-expres');
    return {
      gameId: this.id,
      gameTitle: this.title,
      phase: this.phase,
      playMode: this.getPlayMode(),
      teamStandings: this.getTeamStandings(),
      tutorial: this.phase === 'HOW_TO_PLAY' ? tut : null,
      howToPlay: tut,
      cta: getMobileCTA('trazo-expres', this.phase, {}),
      currentRound: this.currentRound,
      totalRounds: this.totalRounds,
      isDoublePoints: this.currentRound === this.totalRounds,
      timer: this.timer,
      drawerId: this.drawerId,
      drawerName: this.drawerName,
      category: this.currentPrompt?.category || 'Arte',
      strokes: this.strokes,
      secretWord: isReveal ? this.currentPrompt?.word : null,
      aiCommentary: this.aiCommentary,
      leaderboard,
      podium: this.phase === 'PODIUM' ? leaderboard.slice(0, 3) : null
    };
  }

  getPrivateState(socketId) {
    const isDrawer = socketId === this.drawerId;
    const eligible = this.getEligibleGuessers().some(p => p.id === socketId);
    const myGuess = this.playerGuesses.get(socketId) || null;
    const isReveal = ['REVEAL', 'RESULTS', 'PODIUM'].includes(this.phase);

    return {
      gameId: this.id,
      gameTitle: this.title,
      phase: this.phase,
      currentRound: this.currentRound,
      totalRounds: this.totalRounds,
      timer: this.timer,
      isDrawer,
      drawerName: this.drawerName,
      isEligibleGuesser: eligible,
      category: this.currentPrompt?.category || 'Arte',
      secretWord: (isDrawer || isReveal) ? this.currentPrompt?.word : null,
      choices: (!isDrawer && eligible && this.phase === 'GUESSING') ? this.guessChoices : [],
      hasGuessed: Boolean(myGuess),
      myGuess: myGuess?.guess || null,
      guessedCorrectly: isReveal ? Boolean(myGuess?.isCorrect) : null,
      cta: getMobileCTA('trazo-expres', this.phase, { isDrawer, eligible, hasGuessed: Boolean(myGuess) }),
      ...this.computeRankMeta(socketId)
    };
  }
}
