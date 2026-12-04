/**
 * Game Module: Trivia Caótica (Anfitrión 3.0)
 * Extends BasePartyGame, Config-First JSON question bank, tracked scheduleTimeout,
 * answer streaks, and Final Round "Muerte Súbita X2" risk penalty!
 */

import { BasePartyGame } from '../core/BasePartyGame.js';
import { loadContent, drawUnusedItems } from '../core/contentLoader.js';
import { getTutorial, getMobileCTA } from '../rules/gameRulesConfig.js';

export class TriviaCaoticaGame extends BasePartyGame {
  constructor(room, onStateChange = null, onTimerTick = null, customRounds = null) {
    super('trivia-caotica', 'Trivia Caótica', room, onStateChange, onTimerTick, customRounds || 5);

    this.usedQuestionKeys = new Set();
    this.currentQuestion = null;
    this.shuffledOptions = [];
    this.correctAnswerIndex = 0;

    this.playerAnswers = new Map();
    this.streaks = new Map();
    this.questionStartTime = 0;
    this.aiCommentary = null;
  }

  start() {
    this.room.status = 'IN_GAME';
    this.currentRound = 1;
    this.usedQuestionKeys.clear();
    this.streaks.clear();
    this.resetAllScores();
    this.startHowToPlayPhase(() => this.startRound(), 8);
  }

  startRound() {
    this.clearCountdown();
    this.playerAnswers.clear();
    this.aiCommentary = null;
    this.resetRoundGains();

    const content = loadContent('trivia-caotica');
    const audience = this.room.audience || 'familia';
    let pool = (content.questions || []).filter(q => q.audiences.includes(audience) || q.audiences.includes('familia'));
    if (pool.length === 0) pool = content.questions || [];

    const [randomItem] = drawUnusedItems(pool, this.usedQuestionKeys, 1, q => q.question, this.getRoomContentHistory(), this.id);
    this.currentQuestion = randomItem;

    const optsWithMeta = randomItem.options.map((text, i) => ({
      text,
      isCorrect: i === randomItem.correctIndex
    })).sort(() => Math.random() - 0.5);

    this.shuffledOptions = optsWithMeta.map(o => o.text);
    this.correctAnswerIndex = optsWithMeta.findIndex(o => o.isCorrect);

    this.phase = 'INTRO';
    this.timer = 4;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.startQuestionPhase());
  }

  startQuestionPhase() {
    this.clearCountdown();
    this.phase = 'QUESTION';
    this.questionStartTime = Date.now();
    this.timer = 22;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.finishQuestionPhase());
  }

  submitAnswer(socketId, choiceIndex) {
    if (this.phase !== 'QUESTION') return { success: false, error: 'No es momento de responder' };
    if (this.playerAnswers.has(socketId)) return { success: false, error: 'Ya enviaste tu respuesta' };

    const idx = parseInt(choiceIndex, 10);
    if (isNaN(idx) || idx < 0 || idx >= this.shuffledOptions.length) {
      return { success: false, error: 'Opción inválida' };
    }

    const elapsed = Date.now() - this.questionStartTime;
    this.playerAnswers.set(socketId, {
      choiceIndex: idx,
      timestamp: elapsed,
      isCorrect: idx === this.correctAnswerIndex
    });

    this.notifyStateChange();

    const activePlayers = this.getConnectedPlayers();
    if (activePlayers.length > 0 && activePlayers.every(p => this.playerAnswers.has(p.id))) {
      this.scheduleTimeout(450, () => {
        if (this.phase === 'QUESTION') this.finishQuestionPhase();
      });
    }
    return { success: true };
  }

  finishQuestionPhase() {
    this.clearCountdown();
    this.phase = 'REVEAL';
    this.timer = 8;

    const isSuddenDeath = this.currentRound === this.totalRounds;
    const roundMultiplier = isSuddenDeath ? 2 : 1;
    const isDuelMode = this.room.players.size === 2;

    const correctPlayers = [];
    const incorrectPlayers = [];
    for (const p of this.room.players.values()) {
      const ans = this.playerAnswers.get(p.id);
      if (ans && ans.isCorrect) correctPlayers.push(p);
      else incorrectPlayers.push(p);
    }

    if (isDuelMode && this.room.players.size === 2) {
      const [p1, p2] = Array.from(this.room.players.values());
      const p1Correct = Boolean(this.playerAnswers.get(p1.id)?.isCorrect);
      const p2Correct = Boolean(this.playerAnswers.get(p2.id)?.isCorrect);

      if (p1Correct && !p2Correct) {
        const pts = Math.round(500 * roundMultiplier);
        const steal = Math.round(150 * roundMultiplier);
        p1.score = (p1.score || 0) + pts + steal;
        p1.lastRoundGain = pts + steal;
        p2.score = Math.max(0, (p2.score || 0) - steal);
        p2.lastRoundGain = -steal;
        this.aiCommentary = `¡ASALTO 1v1! ${p1.name} acertó y le robó ${steal} PTS a ${p2.name}. ¡Duelo directo en la mesa!`;
      } else if (!p1Correct && p2Correct) {
        const pts = Math.round(500 * roundMultiplier);
        const steal = Math.round(150 * roundMultiplier);
        p2.score = (p2.score || 0) + pts + steal;
        p2.lastRoundGain = pts + steal;
        p1.score = Math.max(0, (p1.score || 0) - steal);
        p1.lastRoundGain = -steal;
        this.aiCommentary = `¡ASALTO 1v1! ${p2.name} acertó y le robó ${steal} PTS a ${p1.name}. ¡Impecable!`;
      } else if (p1Correct && p2Correct) {
        const pts = Math.round(400 * roundMultiplier);
        p1.score = (p1.score || 0) + pts; p1.lastRoundGain = pts;
        p2.score = (p2.score || 0) + pts; p2.lastRoundGain = pts;
        this.aiCommentary = `¡EMPATE DE CRÁNEOS! Ambos acertaron que era "${this.shuffledOptions[this.correctAnswerIndex]}".`;
      } else {
        p1.lastRoundGain = 0; p2.lastRoundGain = 0;
        if (isSuddenDeath) {
          p1.score = Math.max(0, p1.score - 150); p1.lastRoundGain = -150;
          p2.score = Math.max(0, p2.score - 150); p2.lastRoundGain = -150;
        }
        this.aiCommentary = `¡DESASTRE TOTAL! Nadie acertó "${this.shuffledOptions[this.correctAnswerIndex]}".`;
      }
    } else {
      correctPlayers.sort((a, b) => (this.playerAnswers.get(a.id)?.timestamp || 999999) - (this.playerAnswers.get(b.id)?.timestamp || 999999));

      correctPlayers.forEach((p, rank) => {
        const prevStreak = this.streaks.get(p.id) || 0;
        this.streaks.set(p.id, prevStreak + 1);
        const speedBonus = rank === 0 ? 250 : (rank === 1 ? 100 : 0);
        const streakBonus = (prevStreak + 1) >= 2 ? 100 : 0;
        const totalGain = Math.round((500 + speedBonus + streakBonus) * roundMultiplier);
        p.score = (p.score || 0) + totalGain;
        p.lastRoundGain = totalGain;
      });

      if (this.getPlayMode() === 'TEAMS') {
        const connected = this.getConnectedPlayers();
        for (const teamId of ['red', 'blue']) {
          const teamMembers = connected.filter(p => (p.team || 'red') === teamId);
          if (teamMembers.length >= 2 && teamMembers.every(m => this.playerAnswers.get(m.id)?.isCorrect)) {
            const sweepPts = Math.round(150 * roundMultiplier);
            teamMembers.forEach(m => {
              m.score = (m.score || 0) + sweepPts;
              m.lastRoundGain = (m.lastRoundGain || 0) + sweepPts;
            });
          }
        }
      }

      incorrectPlayers.forEach(p => {
        this.streaks.set(p.id, 0);
        if (isSuddenDeath) {
          p.score = Math.max(0, (p.score || 0) - 150);
          p.lastRoundGain = -150;
        } else {
          p.lastRoundGain = 0;
        }
      });

      this.aiCommentary = correctPlayers.length === 0
        ? `¡Masacre intelectual! La respuesta correcta era "${this.shuffledOptions[this.correctAnswerIndex]}".`
        : `¡Brillante reflejo de ${correctPlayers[0].name}! Fue el más rápido en acertar.`;
    }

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

  migratePlayerMaps(oldId, newId) {
    if (this.playerAnswers.has(oldId)) {
      this.playerAnswers.set(newId, this.playerAnswers.get(oldId));
      this.playerAnswers.delete(oldId);
    }
    if (this.streaks.has(oldId)) {
      this.streaks.set(newId, this.streaks.get(oldId));
      this.streaks.delete(oldId);
    }
  }

  handlePlayerDisconnect(_socketId) {
    const active = this.getConnectedPlayers();
    if (this.phase === 'QUESTION' && active.length > 0 && active.every(p => this.playerAnswers.has(p.id))) {
      this.scheduleTimeout(350, () => {
        if (this.phase === 'QUESTION') this.finishQuestionPhase();
      });
    }
  }

  skipTimer() {
    this.clearCountdown();
    if (this.phase === 'HOW_TO_PLAY') this.startRound();
    else if (this.phase === 'INTRO') this.startQuestionPhase();
    else if (this.phase === 'QUESTION') this.finishQuestionPhase();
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

  getPublicState() {
    const isReveal = ['REVEAL', 'RESULTS', 'PODIUM'].includes(this.phase);
    const sortedPlayers = this.buildLeaderboard(p => {
      const ans = this.playerAnswers.get(p.id);
      return {
        streak: this.streaks.get(p.id) || 0,
        hasAnswered: this.playerAnswers.has(p.id),
        choiceIndex: isReveal ? (ans ? ans.choiceIndex : null) : null,
        isCorrect: isReveal ? Boolean(ans?.isCorrect) : null
      };
    });

    const tut = getTutorial('trivia-caotica');
    return {
      gameId: this.id,
      gameTitle: this.title,
      phase: this.phase,
      playMode: this.getPlayMode(),
      teamStandings: this.getTeamStandings(),
      tutorial: this.phase === 'HOW_TO_PLAY' ? tut : null,
      howToPlay: tut,
      cta: getMobileCTA('trivia-caotica', this.phase, {}),
      currentRound: this.currentRound,
      totalRounds: this.totalRounds,
      isDoublePoints: this.currentRound === this.totalRounds,
      isSuddenDeath: this.currentRound === this.totalRounds,
      isDuelMode: this.room.players.size === 2,
      timer: this.timer,
      category: this.currentQuestion?.category || 'Cultura Pop',
      question: this.currentQuestion?.question || '',
      options: this.shuffledOptions,
      correctIndex: isReveal ? this.correctAnswerIndex : null,
      explanation: isReveal ? this.currentQuestion?.explanation : null,
      aiCommentary: this.aiCommentary,
      players: sortedPlayers,
      leaderboard: sortedPlayers,
      podium: this.phase === 'PODIUM' ? sortedPlayers.slice(0, 3) : null
    };
  }

  getPrivateState(socketId) {
    const isReveal = ['REVEAL', 'RESULTS', 'PODIUM'].includes(this.phase);
    const myAns = this.playerAnswers.get(socketId);

    return {
      gameId: this.id,
      gameTitle: this.title,
      phase: this.phase,
      tutorial: this.phase === 'HOW_TO_PLAY' ? getTutorial('trivia-caotica') : null,
      currentRound: this.currentRound,
      totalRounds: this.totalRounds,
      isDoublePoints: this.currentRound === this.totalRounds,
      isDuelMode: this.room.players.size === 2,
      timer: this.timer,
      category: this.currentQuestion?.category,
      question: this.currentQuestion?.question,
      options: this.shuffledOptions,
      hasAnswered: Boolean(myAns),
      myChoice: myAns ? myAns.choiceIndex : null,
      streak: this.streaks.get(socketId) || 0,
      correctIndex: isReveal ? this.correctAnswerIndex : null,
      isCorrect: isReveal ? Boolean(myAns?.isCorrect) : null,
      explanation: isReveal ? this.currentQuestion?.explanation : null,
      cta: getMobileCTA('trivia-caotica', this.phase, { hasSubmitted: Boolean(myAns) }),
      ...this.computeRankMeta(socketId)
    };
  }
}
