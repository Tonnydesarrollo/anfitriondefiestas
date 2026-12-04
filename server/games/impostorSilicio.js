/**
 * Game Module: El Impostor de Silicio (Anfitrión 3.0)
 * Extends BasePartyGame, Config-First JSON word packs, rotates a fresh Impostor
 * per round with full RESOLUTION -> ESCAPE -> RESULTS payoff every round (3 rounds).
 */

import { BasePartyGame } from '../core/BasePartyGame.js';
import { loadContent, drawUnusedItems } from '../core/contentLoader.js';
import { normalizeSpanish, spanishSimilarity } from '../core/contracts.js';
import { getTutorial, getMobileCTA } from '../rules/gameRulesConfig.js';

export class ImpostorSilicio extends BasePartyGame {
  constructor(room, onStateChange, onTimerTick, customRounds = null) {
    super('impostor-silicio', 'El Impostor de Silicio', room, onStateChange, onTimerTick, customRounds || 3);
    this.description = 'Uno de ustedes no sabe la palabra secreta. Den pistas disimuladas, debatan y cacen al impostor.';

    this.usedWordKeys = new Set();
    this.currentWordData = null;
    this.impostorSocketId = null;
    this.previousImpostorIds = new Set();
    this.playerClues = new Map();
    this.playerVotes = new Map();
    this.accumulatedSuspicion = new Map();
    this.votedOutSocketId = null;
    this.impostorGuessedCorrectly = false;
    this.aiCommentary = null;
  }

  start() {
    this.room.status = 'IN_GAME';
    this.currentRound = 1;
    this.usedWordKeys.clear();
    this.previousImpostorIds.clear();
    this.accumulatedSuspicion.clear();
    this.resetAllScores();
    for (const p of this.room.players.values()) this.accumulatedSuspicion.set(p.id, 0);

    this.startHowToPlayPhase(() => this.startRound(), 9);
  }

  pickNextImpostor(activePlayers) {
    if (activePlayers.length === 0) return null;
    let pool = activePlayers.filter(p => !this.previousImpostorIds.has(p.id));
    if (pool.length === 0) {
      this.previousImpostorIds.clear();
      pool = activePlayers;
    }
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    if (chosen) this.previousImpostorIds.add(chosen.id);
    return chosen?.id || null;
  }

  startRound() {
    this.clearCountdown();
    this.playerClues.clear();
    this.playerVotes.clear();
    this.votedOutSocketId = null;
    this.impostorGuessedCorrectly = false;
    this.aiCommentary = null;
    this.resetRoundGains();

    const db = loadContent('impostor-silicio');
    const audience = this.room.audience || 'familia';
    const pool = db[audience] || db.familia || [];
    const [picked] = drawUnusedItems(pool, this.usedWordKeys, 1, item => item.word, this.getRoomContentHistory(), this.id);
    this.currentWordData = picked || { category: 'Fiesta', word: 'Pizza', hint: 'Comida', decoys: ['Tacos', 'Sushi', 'Pasta'] };

    // Rotate secret Impostor cleanly every round!
    this.impostorSocketId = this.pickNextImpostor(this.getConnectedPlayers());

    this.phase = 'INTRO';
    this.timer = 5;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.startClues1Phase());
  }

  startClues1Phase() {
    this.phase = 'CLUES_1';
    this.timer = 45;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.startCluesReveal1Phase());
  }

  startCluesReveal1Phase() {
    this.phase = 'CLUES_REVEAL_1';
    this.timer = 6;
    this.aiCommentary = 'Primer vistazo al tablero de pistas... ¿Alguien parece fuera de tono?';
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.startClues2Phase());
  }

  startClues2Phase() {
    this.phase = 'CLUES_2';
    this.timer = 40;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.startDebatePhase());
  }

  submitClue(socketId, clueText) {
    if (this.phase !== 'CLUES_1' && this.phase !== 'CLUES_2' && this.phase !== 'CLUES') {
      return { success: false, error: 'No es la fase de pistas.' };
    }
    const cleanClue = String(clueText || '').trim().slice(0, 30);
    if (cleanClue.length < 2 || !/[A-ZÁÉÍÓÚÜÑ]/i.test(cleanClue)) {
      return { success: false, error: 'Escribe una pista real (mínimo 2 letras).' };
    }

    const secretWord = this.currentWordData?.word || '';
    const normSecret = normalizeSpanish(secretWord);
    const normClue = normalizeSpanish(cleanClue);
    if (
      spanishSimilarity(cleanClue, secretWord) >= 0.80 ||
      (normSecret.length >= 3 && normClue.includes(normSecret)) ||
      (normClue.length >= 3 && normSecret.includes(normClue))
    ) {
      return { success: false, error: '¡No reveles la palabra secreta! Da una pista indirecta.' };
    }

    const existing = this.playerClues.get(socketId) || {};
    if (this.phase === 'CLUES_2' && existing.clue1 && spanishSimilarity(cleanClue, existing.clue1) >= 0.85) {
      return { success: false, error: 'Tu segunda pista debe ser distinta a la primera.' };
    }

    for (const [otherId, clues] of this.playerClues.entries()) {
      if (otherId === socketId) continue;
      if ((clues.clue1 && spanishSimilarity(cleanClue, clues.clue1) >= 0.85) ||
          (clues.clue2 && spanishSimilarity(cleanClue, clues.clue2) >= 0.85)) {
        return { success: false, error: '¡Otro jugador ya dio esa pista! Sé original.' };
      }
    }

    if (this.phase === 'CLUES_2') existing.clue2 = cleanClue;
    else existing.clue1 = cleanClue;
    this.playerClues.set(socketId, existing);
    this.notifyStateChange();

    const activePlayers = this.getConnectedPlayers();
    const allSubmitted = activePlayers.length > 0 && activePlayers.every(p => {
      const c = this.playerClues.get(p.id);
      return this.phase === 'CLUES_2' ? Boolean(c?.clue2) : Boolean(c?.clue1);
    });

    if (allSubmitted) {
      this.clearCountdown();
      if (this.phase === 'CLUES_1' || this.phase === 'CLUES') this.startCluesReveal1Phase();
      else this.startDebatePhase();
    }
    return { success: true };
  }

  handlePlayerClue(socketId, clueText) {
    return this.submitClue(socketId, clueText);
  }

  startDebatePhase() {
    this.phase = 'DEBATE';
    this.timer = 25;
    const cluesList = [];
    for (const [id, clues] of this.playerClues.entries()) {
      const p = this.room.players.get(id);
      cluesList.push(`${p?.name || 'Alguien'}: "${clues.clue1 || ''}" / "${clues.clue2 || ''}"`);
    }
    this.aiCommentary = `Atentos al tablero: ${cluesList.slice(0, 4).join(', ')}. ¡Señalen al impostor!`;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.startVotingPhase());
  }

  startVotingPhase() {
    this.phase = 'VOTING';
    this.playerVotes.clear();
    this.timer = 22;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.finishVoting());
  }

  submitVote(voterSocketId, suspectSocketId) {
    if (this.phase !== 'VOTING') return { success: false, error: 'No es la fase de votación.' };
    if (voterSocketId === suspectSocketId) return { success: false, error: 'No puedes votar por ti mismo.' };

    this.playerVotes.set(voterSocketId, suspectSocketId);
    this.notifyStateChange();

    const activePlayers = this.getConnectedPlayers();
    if (activePlayers.length > 0 && activePlayers.every(p => this.playerVotes.has(p.id))) {
      this.clearCountdown();
      this.finishVoting();
    }
    return { success: true };
  }

  handlePlayerVote(socketId, suspectId) {
    return this.submitVote(socketId, suspectId);
  }

  getRoundVotesCount(playerId) {
    let count = 0;
    for (const suspectId of this.playerVotes.values()) {
      if (suspectId === playerId) count++;
    }
    return count;
  }

  finishVoting() {
    this.clearCountdown();

    // Tally current round votes cleanly (self-contained round verdict!)
    const roundCounts = new Map();
    for (const suspectId of this.playerVotes.values()) {
      roundCounts.set(suspectId, (roundCounts.get(suspectId) || 0) + 1);
      this.accumulatedSuspicion.set(suspectId, (this.accumulatedSuspicion.get(suspectId) || 0) + 1);
    }

    let topSuspectId = null;
    let maxVotes = 0;
    let tieCount = 0;
    for (const [pId, count] of roundCounts.entries()) {
      if (count > maxVotes) {
        maxVotes = count;
        topSuspectId = pId;
        tieCount = 1;
      } else if (count === maxVotes && count > 0) {
        tieCount++;
      }
    }

    // On a tied vote, nobody is randomly lynched: Impostor survives unless plurality convicts cleanly!
    this.votedOutSocketId = tieCount === 1 ? topSuspectId : null;
    const isImpostorCaught = Boolean(this.votedOutSocketId) && this.votedOutSocketId === this.impostorSocketId;

    this.phase = 'RESOLUTION';
    this.timer = 7;
    this.notifyStateChange();

    this.startCountdown(this.timer, () => {
      if (isImpostorCaught) {
        this.phase = 'ESCAPE';
        this.timer = 18;
        this.notifyStateChange();
        this.startCountdown(this.timer, () => this.tallyPointsAndFinishRound());
      } else {
        this.tallyPointsAndFinishRound();
      }
    });
  }

  submitImpostorGuess(socketId, guessedWord) {
    if (this.phase !== 'ESCAPE' || socketId !== this.impostorSocketId) {
      return { success: false, error: 'Acción no permitida.' };
    }
    if (normalizeSpanish(guessedWord) === normalizeSpanish(this.currentWordData.word)) {
      this.impostorGuessedCorrectly = true;
    }
    this.clearCountdown();
    this.tallyPointsAndFinishRound();
    return { success: true };
  }

  handleImpostorGuess(socketId, guess) {
    return this.submitImpostorGuess(socketId, guess);
  }

  tallyPointsAndFinishRound() {
    this.clearCountdown();
    this.phase = 'RESULTS';
    const isImpostorCaught = this.votedOutSocketId === this.impostorSocketId;
    const impostorPlayer = this.room.players.get(this.impostorSocketId);
    const votedPlayer = this.room.players.get(this.votedOutSocketId);

    this.resetRoundGains();

    // Baseline clue bonus ONLY for valid clues submitted (still no participation = 0)
    for (const [playerId, clues] of this.playerClues.entries()) {
      const p = this.room.players.get(playerId);
      if (!p) continue;
      const cluePts = (clues.clue1 ? 100 : 0) + (clues.clue2 ? 100 : 0);
      p.score = (p.score || 0) + cluePts;
      p.lastRoundGain = (p.lastRoundGain || 0) + cluePts;
    }

    const roundMultiplier = this.currentRound === this.totalRounds ? 2.0 : 1.0;

    if (this.playerVotes.size === 0) {
      // Total AFK lobby: nobody voted, Impostor does NOT win free +900 points
      this.aiCommentary = `¡Nadie votó en el juicio! Se cancela la recompensa. La palabra era "${this.currentWordData.word}".`;
    } else if (isImpostorCaught && !this.impostorGuessedCorrectly) {
      for (const [voterId, suspectId] of this.playerVotes.entries()) {
        if (suspectId === this.impostorSocketId) {
          const voter = this.room.players.get(voterId);
          if (voter) {
            const gain = Math.round(500 * roundMultiplier);
            voter.score = (voter.score || 0) + gain;
            voter.lastRoundGain = (voter.lastRoundGain || 0) + gain;
          }
        }
      }
      this.aiCommentary = `¡CAZARON AL IMPOSTOR! Era ${impostorPlayer?.name || 'el infiltrado'} y falló al adivinar "${this.currentWordData.word}".`;
    } else if (isImpostorCaught && this.impostorGuessedCorrectly) {
      if (impostorPlayer) {
        const gain = Math.round(800 * roundMultiplier);
        impostorPlayer.score = (impostorPlayer.score || 0) + gain;
        impostorPlayer.lastRoundGain = (impostorPlayer.lastRoundGain || 0) + gain;
      }
      this.aiCommentary = `¡ESCAPE LEGENDARIO! ${impostorPlayer?.name || 'El impostor'} adivinó "${this.currentWordData.word}" y se robó el botín.`;
    } else {
      if (impostorPlayer && (this.playerClues.has(this.impostorSocketId) || this.playerVotes.has(this.impostorSocketId))) {
        const gain = Math.round(900 * roundMultiplier);
        impostorPlayer.score = (impostorPlayer.score || 0) + gain;
        impostorPlayer.lastRoundGain = (impostorPlayer.lastRoundGain || 0) + gain;
      }
      this.aiCommentary = `¡ENGAÑO MAESTRO! Expulsaron a ${votedPlayer?.name || 'nadie'}. El impostor era ${impostorPlayer?.name} (palabra: "${this.currentWordData.word}").`;
    }

    this.timer = 6;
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

  migratePlayerMaps(oldId, newId) {
    if (this.impostorSocketId === oldId) this.impostorSocketId = newId;
    if (this.votedOutSocketId === oldId) this.votedOutSocketId = newId;
    if (this.previousImpostorIds.has(oldId)) {
      this.previousImpostorIds.delete(oldId);
      this.previousImpostorIds.add(newId);
    }
    for (const m of [this.playerClues, this.playerVotes, this.accumulatedSuspicion]) {
      if (m.has(oldId)) {
        m.set(newId, m.get(oldId));
        m.delete(oldId);
      }
    }
    for (const [voterId, suspectId] of this.playerVotes.entries()) {
      if (suspectId === oldId) this.playerVotes.set(voterId, newId);
    }
  }

  handlePlayerDisconnect(_socketId) {
    const active = this.getConnectedPlayers();
    if (active.length === 0) return;
    if ((this.phase === 'CLUES_1' || this.phase === 'CLUES_2' || this.phase === 'CLUES') &&
        active.every(p => this.phase === 'CLUES_2' ? Boolean(this.playerClues.get(p.id)?.clue2) : Boolean(this.playerClues.get(p.id)?.clue1))) {
      this.clearCountdown();
      if (this.phase === 'CLUES_2') this.startDebatePhase();
      else this.startCluesReveal1Phase();
    } else if (this.phase === 'VOTING' && active.every(p => this.playerVotes.has(p.id))) {
      this.clearCountdown();
      this.finishVoting();
    }
  }

  skipTimer() {
    this.clearCountdown();
    if (this.phase === 'HOW_TO_PLAY') this.startRound();
    else if (this.phase === 'INTRO') this.startClues1Phase();
    else if (this.phase === 'CLUES_1' || this.phase === 'CLUES') this.startCluesReveal1Phase();
    else if (this.phase === 'CLUES_REVEAL_1') this.startClues2Phase();
    else if (this.phase === 'CLUES_2') this.startDebatePhase();
    else if (this.phase === 'DEBATE') this.startVotingPhase();
    else if (this.phase === 'VOTING') this.finishVoting();
    else if (this.phase === 'RESOLUTION') {
      if (this.votedOutSocketId === this.impostorSocketId) {
        this.phase = 'ESCAPE';
        this.timer = 18;
        this.notifyStateChange();
        this.startCountdown(this.timer, () => this.tallyPointsAndFinishRound());
      } else {
        this.tallyPointsAndFinishRound();
      }
    } else if (this.phase === 'ESCAPE') {
      this.tallyPointsAndFinishRound();
    } else if (this.phase === 'RESULTS') {
      if (this.currentRound < this.totalRounds) {
        this.currentRound++;
        this.startRound();
      } else {
        this.showPodium();
      }
    }
  }

  getPublicState() {
    const cluesDisplay = Array.from(this.room.players.values()).map(p => {
      const clues = this.playerClues.get(p.id) || {};
      const avatarStr = p.avatar?.emoji || (typeof p.avatar === 'string' ? p.avatar : '👤');
      return {
        playerId: p.id,
        playerName: p.name || 'Jugador',
        avatar: avatarStr,
        avatarObj: p.avatar,
        clue1: clues.clue1 || null,
        clue2: clues.clue2 || null,
        clue: clues.clue2 ? `1: "${clues.clue1}" | 2: "${clues.clue2}"` : (clues.clue1 || '(Escribiendo...)')
      };
    });

    const votedOutPlayer = this.room.players.get(this.votedOutSocketId);
    const impostorPlayer = this.room.players.get(this.impostorSocketId);
    const isRevealPhase = ['RESOLUTION', 'ESCAPE', 'RESULTS', 'PODIUM'].includes(this.phase);

    const sortedPlayers = this.buildLeaderboard();
    const suspicionBoard = Array.from(this.room.players.values()).map(p => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar?.emoji || '👤',
      avatarObj: p.avatar,
      totalSuspicion: this.accumulatedSuspicion.get(p.id) || 0,
      roundVotes: this.getRoundVotesCount(p.id)
    })).sort((a, b) => b.roundVotes - a.roundVotes || b.totalSuspicion - a.totalSuspicion);

    const tut = getTutorial('impostor-silicio');
    return {
      gameId: this.id,
      gameTitle: this.title,
      phase: this.phase,
      currentRound: this.currentRound,
      totalRounds: this.totalRounds,
      isDoublePoints: this.currentRound === this.totalRounds,
      timer: this.timer,
      category: this.currentWordData?.category,
      secretWord: isRevealPhase ? this.currentWordData?.word : null,
      clues: cluesDisplay,
      suspicionBoard,
      leaderboard: sortedPlayers,
      podium: this.phase === 'PODIUM' ? sortedPlayers.slice(0, 3) : null,
      resolution: isRevealPhase ? {
        votedOutName: votedOutPlayer?.name || 'Nadie',
        votedOutAvatar: votedOutPlayer?.avatar?.emoji || '👤',
        votesCount: this.getRoundVotesCount(this.votedOutSocketId),
        wasImpostorCaught: this.votedOutSocketId === this.impostorSocketId,
        realImpostorName: impostorPlayer?.name || 'El Infiltrado',
        realImpostorAvatar: impostorPlayer?.avatar?.emoji || '😈',
        secretWord: this.currentWordData?.word,
        category: this.currentWordData?.category,
        escaped: this.impostorGuessedCorrectly
      } : null,
      votedOutName: votedOutPlayer?.name || null,
      impostorName: isRevealPhase ? impostorPlayer?.name : null,
      aiCommentary: this.aiCommentary,
      tutorial: this.phase === 'HOW_TO_PLAY' ? tut : null,
      howToPlay: tut,
      cta: getMobileCTA('impostor-silicio', this.phase, {})
    };
  }

  getPrivateState(socketId) {
    const isImpostor = socketId === this.impostorSocketId;
    const clues = this.playerClues.get(socketId) || {};
    const hasSubmittedClue = this.phase === 'CLUES_2' ? Boolean(clues.clue2) : Boolean(clues.clue1);
    const hasVoted = this.playerVotes.has(socketId);

    let escapeOptions = [];
    if (isImpostor && this.currentWordData) {
      escapeOptions = [this.currentWordData.word, ...(this.currentWordData.decoys || [])].sort(() => Math.random() - 0.5);
    }

    const candidates = [];
    for (const p of this.room.players.values()) {
      if (p.id !== socketId) {
        const pClues = this.playerClues.get(p.id) || {};
        const clueSummary = (pClues.clue1 && pClues.clue2)
          ? `1: "${pClues.clue1}" • 2: "${pClues.clue2}"`
          : (pClues.clue1 ? `"${pClues.clue1}"` : '(Sin pista)');
        candidates.push({ id: p.id, name: p.name || 'Jugador', avatar: p.avatar?.emoji || '👤', clue: clueSummary });
      }
    }

    const isRevealPhase = ['RESOLUTION', 'ESCAPE', 'RESULTS', 'PODIUM'].includes(this.phase);
    const votedOutPlayer = this.room.players.get(this.votedOutSocketId);
    const impostorPlayer = this.room.players.get(this.impostorSocketId);

    return {
      gameId: this.id,
      gameTitle: this.title,
      phase: this.phase,
      currentRound: this.currentRound,
      totalRounds: this.totalRounds,
      timer: this.timer,
      category: this.currentWordData?.category,
      isImpostor,
      hint: isImpostor ? this.currentWordData?.hint : null,
      secretWord: (isImpostor && !isRevealPhase) ? null : this.currentWordData?.word,
      hasSubmittedClue,
      myClue1: clues.clue1 || null,
      myClue2: clues.clue2 || null,
      candidates,
      hasVoted,
      escapeOptions,
      resolution: isRevealPhase ? {
        votedOutName: votedOutPlayer?.name || 'Nadie',
        wasImpostorCaught: this.votedOutSocketId === this.impostorSocketId,
        realImpostorName: impostorPlayer?.name || 'El Infiltrado',
        secretWord: this.currentWordData?.word,
        escaped: this.impostorGuessedCorrectly
      } : null,
      cta: getMobileCTA('impostor-silicio', this.phase, { isImpostor, hasSubmittedClue, hasVoted }),
      ...this.computeRankMeta(socketId)
    };
  }
}
