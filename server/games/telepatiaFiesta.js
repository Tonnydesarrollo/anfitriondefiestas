/**
 * Game Module: Telepatía de Fiesta (Anfitrión 3.0 — Psychic Emitter + Secret Target Edition)
 * Implements true Wavelength/Nonsensory telepathy:
 *   1. HOW_TO_PLAY
 *   2. INTRO -> Shows spectrum, picks rotating Psychic Emitter + Secret Target (10..90%)
 *   3. CLUE_WRITING -> Emitter sees Secret Target on phone & writes a clue to guide everyone
 *   4. SPECTRUM -> Everyone calibrates their 0-100% dial using the Emitter's signal!
 *   5. REVEAL -> Secret Target + pins + accuracy points + Emitter affinity bonus!
 *   6. RESULTS -> Standings -> PODIUM
 * Also supports legacy 2-player direct dual submitValues gracefully!
 */

import { BasePartyGame } from '../core/BasePartyGame.js';
import { loadContent, drawUnusedItems } from '../core/contentLoader.js';
import { containsNumericOrAxisCheat } from '../core/contracts.js';
import { getTutorial, getMobileCTA } from '../rules/gameRulesConfig.js';

export class TelepatiaFiestaGame extends BasePartyGame {
  constructor(room, onStateChange = null, onTimerTick = null, customRounds = null) {
    super('telepatia-fiesta', 'Telepatía de Fiesta', room, onStateChange, onTimerTick, customRounds || 4);

    this.usedPromptKeys = new Set();
    this.currentPrompt = null;
    this.senderId = null;
    this.senderName = '';
    this.secretTarget = 50;
    this.emitterClue = '';
    this.emitterSubmitted = false;
    this.playerValues = new Map();
    this.aiCommentary = null;
    this.duelResult = null;
    this.groupResult = null;
  }

  start() {
    this.room.status = 'IN_GAME';
    this.currentRound = 1;
    this.usedPromptKeys.clear();
    this.resetAllScores();
    this.startHowToPlayPhase(() => this.startRound(), 9);
  }

  startRound() {
    this.clearCountdown();
    this.playerValues.clear();
    this.emitterClue = '';
    this.emitterSubmitted = false;
    this.aiCommentary = null;
    this.duelResult = null;
    this.groupResult = null;
    this.resetRoundGains();

    const content = loadContent('telepatia-fiesta');
    const audience = this.room.audience || 'familia';
    let pool = (content.prompts || []).filter(q => q.audiences.includes(audience) || q.audiences.includes('familia'));
    if (pool.length === 0) pool = content.prompts || [];

    const [randomItem] = drawUnusedItems(pool, this.usedPromptKeys, 1, q => q.topic, this.getRoomContentHistory(), this.id);
    this.currentPrompt = randomItem;

    const players = this.getConnectedPlayers();
    let senderPool = players;
    if (this.getPlayMode() === 'TEAMS') {
      const targetTeam = this.currentRound % 2 === 1 ? 'red' : 'blue';
      const teamPlayers = players.filter(p => (p.team || 'red') === targetTeam);
      if (teamPlayers.length > 0) senderPool = teamPlayers;
    }
    const sender = senderPool[Math.floor((this.currentRound - 1) / (this.getPlayMode() === 'TEAMS' ? 2 : 1)) % Math.max(1, senderPool.length)];
    this.senderId = sender?.id || null;
    this.senderName = sender?.name || 'Psíquico';

    // Generate authentic secret target zone between 8 and 92
    this.secretTarget = Math.floor(8 + Math.random() * 85);

    this.phase = 'INTRO';
    this.timer = 4;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.startClueWritingPhase());
  }

  startClueWritingPhase() {
    this.clearCountdown();
    this.phase = 'CLUE_WRITING';
    this.timer = 14;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => {
      if (!this.emitterClue) this.emitterClue = 'Sin señal psíquica (intuición libre)';
      this.startSpectrumPhase();
    });
  }

  submitClue(socketId, clueText) {
    if (this.phase !== 'CLUE_WRITING' || socketId !== this.senderId) {
      return { success: false, error: 'Solo el Psíquico Emisor envía la señal en esta fase.' };
    }
    const clean = String(clueText || '').trim().slice(0, 60);
    if (clean.length < 2 || !/[A-ZÁÉÍÓÚÜÑ]/i.test(clean)) {
      return { success: false, error: 'Escribe una palabra o frase guía real.' };
    }
    if (containsNumericOrAxisCheat(clean, this.currentPrompt?.leftLabel, this.currentPrompt?.rightLabel)) {
      return { success: false, error: '¡Prohibido usar números, porcentajes ni copiar las palabras de los extremos!' };
    }
    this.emitterClue = clean;
    this.emitterSubmitted = true;
    this.clearCountdown();
    this.startSpectrumPhase();
    return { success: true };
  }

  startSpectrumPhase() {
    this.clearCountdown();
    if (!this.emitterClue) this.emitterClue = 'Sin señal psíquica (intuición libre)';
    this.phase = 'SPECTRUM';
    this.timer = 18;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.finishSpectrumPhase());
  }

  submitValue(socketId, val) {
    if (this.phase !== 'SPECTRUM') return { success: false, error: 'No es momento de calibrar sintonía' };
    if (socketId === this.senderId && this.getConnectedPlayers().length >= 2) {
      return { success: false, error: 'Tú eres el Psíquico Emisor en esta ronda.' };
    }
    if (this.playerValues.has(socketId)) {
      return { success: false, error: 'Ya enviaste tu posición' };
    }

    let num = parseInt(val, 10);
    if (isNaN(num)) num = 50;
    num = Math.max(0, Math.min(100, num));
    this.playerValues.set(socketId, num);
    this.notifyStateChange();

    const listenersNeeded = this.getConnectedPlayers().filter(p => p.id !== this.senderId);
    const allListenersSubmitted = listenersNeeded.every(p => this.playerValues.has(p.id));
    if (allListenersSubmitted && listenersNeeded.length > 0) {
      this.scheduleTimeout(450, () => {
        if (this.phase === 'SPECTRUM') this.finishSpectrumPhase();
      });
    }
    return { success: true };
  }

  finishSpectrumPhase() {
    this.clearCountdown();
    this.phase = 'REVEAL';
    this.timer = 8;

    const roundMultiplier = this.currentRound === this.totalRounds ? 2 : 1;
    const playersList = Array.from(this.room.players.values());
    const listeners = playersList.filter(p => p.id !== this.senderId);
    const activeListeners = listeners.filter(p => this.playerValues.has(p.id));
    const sender = this.room.players.get(this.senderId);
    const isTeamMode = this.getPlayMode() === 'TEAMS';

    let inTargetZoneCount = 0;
    let totalListenerPts = 0;
    const listenerVals = activeListeners.map(p => this.playerValues.get(p.id));

    listeners.forEach(p => {
      if (!this.playerValues.has(p.id)) {
        p.lastRoundGain = 0; // AFK zero-points rule
        return;
      }
      const val = this.playerValues.get(p.id);
      const dist = Math.abs(val - this.secretTarget);
      let gain = 0;
      if (dist <= 5) { gain = 1000 * roundMultiplier; inTargetZoneCount++; }
      else if (dist <= 15) { gain = 700 * roundMultiplier; inTargetZoneCount++; }
      else if (dist <= 28) { gain = 350 * roundMultiplier; }
      else { gain = 75 * roundMultiplier; }

      if (isTeamMode && sender?.team && p.team === sender.team && dist <= 15) {
        gain += Math.round(150 * roundMultiplier); // Sintonía de equipo
      }

      p.score = (p.score || 0) + gain;
      p.lastRoundGain = gain;
      totalListenerPts += gain;
    });

    if (sender) {
      if (this.emitterSubmitted && activeListeners.length > 0) {
        const senderPts = Math.min(900 * roundMultiplier, inTargetZoneCount * 350 * roundMultiplier + 150 * roundMultiplier);
        sender.score = (sender.score || 0) + senderPts;
        sender.lastRoundGain = senderPts;
      } else {
        sender.lastRoundGain = 0;
      }
    }

    const avgGuess = listenerVals.length > 0
      ? Math.round(listenerVals.reduce((a, b) => a + b, 0) / listenerVals.length)
      : this.secretTarget;
    const diff = listenerVals.length > 0 ? Math.abs(avgGuess - this.secretTarget) : 100;
    const affinity = listenerVals.length > 0 ? Math.max(0, 100 - diff) : 0;

    this.duelResult = {
      diff,
      affinityPercent: affinity,
      readerName: activeListeners[0]?.name || 'Salón',
      senderName: sender?.name || 'Psíquico',
      senderValue: this.secretTarget,
      points: totalListenerPts,
      badge: diff <= 10 ? '¡TELEPATÍA CÓSMICA!' : (diff <= 22 ? '¡GRAN SINTONÍA!' : 'Ondas Cruzadas')
    };
    this.groupResult = { median: this.secretTarget, avgGuess };

    this.aiCommentary = `El objetivo secreto de ${sender?.name || 'Psíquico'} era ${this.secretTarget}% con la señal "${this.emitterClue}". ¡${inTargetZoneCount} jugadores clavaron la frecuencia!`;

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
    if (this.senderId === oldId) this.senderId = newId;
    if (this.playerValues.has(oldId)) {
      this.playerValues.set(newId, this.playerValues.get(oldId));
      this.playerValues.delete(oldId);
    }
  }

  skipTimer() {
    this.clearCountdown();
    if (this.phase === 'HOW_TO_PLAY') this.startRound();
    else if (this.phase === 'INTRO') this.startClueWritingPhase();
    else if (this.phase === 'CLUE_WRITING') this.startSpectrumPhase();
    else if (this.phase === 'SPECTRUM') this.finishSpectrumPhase();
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
    const playersDisplay = this.buildLeaderboard(p => ({
      isSender: p.id === this.senderId,
      hasSubmitted: p.id === this.senderId ? this.emitterSubmitted : this.playerValues.has(p.id),
      value: isReveal && p.id !== this.senderId && this.playerValues.has(p.id) ? this.playerValues.get(p.id) : null
    }));

    const tut = getTutorial('telepatia-fiesta');
    return {
      gameId: this.id,
      gameTitle: this.title,
      phase: this.phase,
      playMode: this.getPlayMode(),
      teamStandings: this.getTeamStandings(),
      tutorial: this.phase === 'HOW_TO_PLAY' ? tut : null,
      howToPlay: tut,
      cta: getMobileCTA('telepatia-fiesta', this.phase, {}),
      currentRound: this.currentRound,
      totalRounds: this.totalRounds,
      isDoublePoints: this.currentRound === this.totalRounds,
      isDuelMode: this.room.players.size === 2,
      timer: this.timer,
      senderId: this.senderId,
      senderName: this.senderName,
      emitterClue: this.emitterClue || null,
      secretTarget: isReveal ? this.secretTarget : null,
      topic: this.currentPrompt?.topic || '',
      leftLabel: this.currentPrompt?.leftLabel || '0%',
      rightLabel: this.currentPrompt?.rightLabel || '100%',
      aiCommentary: this.aiCommentary,
      duelResult: this.duelResult,
      groupResult: this.groupResult,
      players: playersDisplay,
      leaderboard: playersDisplay,
      podium: this.phase === 'PODIUM' ? playersDisplay.slice(0, 3) : null
    };
  }

  getPrivateState(socketId) {
    const isSender = socketId === this.senderId;
    const isReveal = ['REVEAL', 'RESULTS', 'PODIUM'].includes(this.phase);
    const hasSubmitted = isSender ? this.emitterSubmitted : this.playerValues.has(socketId);

    return {
      gameId: this.id,
      gameTitle: this.title,
      phase: this.phase,
      tutorial: this.phase === 'HOW_TO_PLAY' ? getTutorial('telepatia-fiesta') : null,
      currentRound: this.currentRound,
      totalRounds: this.totalRounds,
      isDoublePoints: this.currentRound === this.totalRounds,
      isDuelMode: this.room.players.size === 2,
      timer: this.timer,
      isSender,
      senderName: this.senderName,
      emitterClue: this.emitterClue || null,
      secretTarget: (isSender || isReveal) ? this.secretTarget : null,
      topic: this.currentPrompt?.topic,
      leftLabel: this.currentPrompt?.leftLabel,
      rightLabel: this.currentPrompt?.rightLabel,
      hasSubmitted,
      myValue: this.playerValues.get(socketId) ?? 50,
      duelResult: this.duelResult,
      groupResult: this.groupResult,
      cta: getMobileCTA('telepatia-fiesta', this.phase, { isSender, hasSubmitted }),
      ...this.computeRankMeta(socketId)
    };
  }
}
