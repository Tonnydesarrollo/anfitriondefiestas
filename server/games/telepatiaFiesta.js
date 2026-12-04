/**
 * Game Module: Telepatía de Fiesta (Anfitrión 3.0 — Psychic Choice + Anti-Sabotage Coop/Group Edition)
 * Mechanics:
 *   1. HOW_TO_PLAY
 *   2. INTRO -> Rotates Psychic Emitter
 *   3. CLUE_WRITING -> Psychic CHOOSES target percentage (0-100%) AND writes a coherent clue
 *   4. SPECTRUM -> Other players guess the percentage chosen by the Psychic
 *   5. REVEAL -> 2P: pure Cooperative shared accuracy score (0 pts if out of range);
 *                3+: Listeners score by closeness; Psychic earns AVERAGE listener accuracy (0 pts if bad/troll clue!)
 *   6. RESULTS -> Standings -> PODIUM
 */

import { BasePartyGame } from '../core/BasePartyGame.js';
import { loadContent, drawUnusedItems } from '../core/contentLoader.js';
import { containsNumericOrAxisCheat } from '../core/contracts.js';
import { getTutorial, getMobileCTA } from '../rules/gameRulesConfig.js';

function scoreByDistance(dist) {
  if (dist <= 2) return 1000;
  if (dist <= 5) return 900;
  if (dist <= 10) return 750;
  if (dist <= 16) return 550;
  if (dist <= 24) return 350;
  if (dist <= 35) return 150;
  return 0;
}

export class TelepatiaFiestaGame extends BasePartyGame {
  constructor(room, onStateChange = null, onTimerTick = null, customRounds = null) {
    super('telepatia-fiesta', 'Telepatía de Fiesta', room, onStateChange, onTimerTick, customRounds || 4);

    this.usedPromptKeys = new Set();
    this.currentPrompt = null;
    this.senderId = null;
    this.senderName = '';
    this.secretTarget = 50;
    this.targetChosen = false;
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
    this.startHowToPlayPhase(() => this.startRound(), 12);
  }

  startRound() {
    this.clearCountdown();
    this.playerValues.clear();
    this.emitterClue = '';
    this.emitterSubmitted = false;
    this.targetChosen = false;
    this.secretTarget = 50;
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

    this.phase = 'INTRO';
    this.timer = 4;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.startClueWritingPhase());
  }

  startClueWritingPhase() {
    this.clearCountdown();
    this.phase = 'CLUE_WRITING';
    this.timer = 45;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => {
      if (!this.emitterClue) this.emitterClue = 'Sin señal psíquica (intuición libre)';
      this.startSpectrumPhase();
    });
  }

  submitClue(socketId, clueText, targetValue = null) {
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

    if (targetValue !== null && targetValue !== undefined && !Number.isNaN(Number(targetValue))) {
      this.secretTarget = Math.max(0, Math.min(100, Math.round(Number(targetValue))));
      this.targetChosen = true;
    }

    this.emitterClue = clean;
    this.emitterSubmitted = true;
    this.clearCountdown();
    this.startSpectrumPhase();
    return { success: true, target: this.secretTarget };
  }

  startSpectrumPhase() {
    this.clearCountdown();
    if (!this.emitterClue) this.emitterClue = 'Sin señal psíquica (intuición libre)';
    this.phase = 'SPECTRUM';
    this.timer = 28;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.finishSpectrumPhase());
  }

  submitValue(socketId, val) {
    if (this.phase !== 'SPECTRUM') return { success: false, error: 'No es momento de calibrar sintonía' };
    if (socketId === this.senderId && this.getConnectedPlayers().length >= 2) {
      return { success: false, error: 'Tú elegiste el % y diste la pista en esta ronda.' };
    }
    if (this.playerValues.has(socketId)) {
      return { success: false, error: 'Ya enviaste tu porcentaje' };
    }

    let num = parseInt(val, 10);
    if (Number.isNaN(num)) num = 50;
    num = Math.max(0, Math.min(100, num));
    this.playerValues.set(socketId, num);
    this.notifyStateChange();

    this.checkAllListenersSubmitted();
    return { success: true };
  }

  checkAllListenersSubmitted() {
    if (this.phase !== 'SPECTRUM') return;
    const listenersNeeded = this.getConnectedPlayers().filter(p => p.id !== this.senderId);
    if (listenersNeeded.length > 0 && listenersNeeded.every(p => this.playerValues.has(p.id))) {
      this.scheduleTimeout(350, () => {
        if (this.phase === 'SPECTRUM') this.finishSpectrumPhase();
      });
    }
  }

  handlePlayerDisconnect(_socketId) {
    if (this.phase === 'SPECTRUM') {
      this.checkAllListenersSubmitted();
    }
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
    const isCoop2P = playersList.length <= 2;
    const isTeamMode = this.getPlayMode() === 'TEAMS';

    let inTargetZoneCount = 0;
    let totalListenerAccuracyPts = 0;
    let totalAwardedPts = 0;
    const listenerVals = activeListeners.map(p => this.playerValues.get(p.id));

    if (isCoop2P) {
      // 2-Player Cooperative mode: BOTH earn the exact same precision points (0 if incoherent!)
      const partner = activeListeners[0] || listeners[0];
      const partnerVal = partner ? this.playerValues.get(partner.id) : null;
      const dist = partnerVal !== null && partnerVal !== undefined ? Math.abs(partnerVal - this.secretTarget) : 100;
      const basePts = (this.emitterSubmitted && partnerVal !== null && partnerVal !== undefined)
        ? scoreByDistance(dist)
        : 0;
      const sharedGain = Math.round(basePts * roundMultiplier);
      if (dist <= 15 && sharedGain > 0) inTargetZoneCount = 1;

      if (partner) {
        partner.score = (partner.score || 0) + sharedGain;
        partner.lastRoundGain = sharedGain;
      }
      if (sender) {
        sender.score = (sender.score || 0) + sharedGain;
        sender.lastRoundGain = sharedGain;
      }
      totalAwardedPts = sharedGain;
      totalListenerAccuracyPts = sharedGain;
    } else {
      // 3+ Players: Listeners score continuously by closeness; Psychic earns AVERAGE listener accuracy (anti-sabotage!)
      listeners.forEach(p => {
        if (!this.playerValues.has(p.id)) {
          p.lastRoundGain = 0;
          return;
        }
        const val = this.playerValues.get(p.id);
        const dist = Math.abs(val - this.secretTarget);
        const baseAcc = scoreByDistance(dist);
        if (dist <= 15 && baseAcc > 0) inTargetZoneCount++;

        let gain = Math.round(baseAcc * roundMultiplier);
        totalListenerAccuracyPts += gain;

        if (isTeamMode && sender?.team && p.team === sender.team && dist <= 15 && baseAcc > 0) {
          gain += Math.round(120 * roundMultiplier);
        }

        p.score = (p.score || 0) + gain;
        p.lastRoundGain = gain;
        totalAwardedPts += gain;
      });

      if (sender) {
        if (this.emitterSubmitted && activeListeners.length > 0) {
          // Average closeness across guesses -> bad/troll clues give 0 pts to Psychic too!
          const senderPts = Math.round(totalListenerAccuracyPts / activeListeners.length);
          sender.score = (sender.score || 0) + senderPts;
          sender.lastRoundGain = senderPts;
        } else {
          sender.lastRoundGain = 0;
        }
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
      points: totalAwardedPts,
      badge: diff <= 5 ? '¡TELEPATÍA PURA!' : (diff <= 15 ? '¡GRAN SINTONÍA!' : (totalListenerAccuracyPts === 0 ? 'Señal Confusa (0 PTS)' : 'Casi en Onda'))
    };
    this.groupResult = { median: this.secretTarget, avgGuess };

    if (isCoop2P) {
      const pName = activeListeners[0]?.name || 'tu pareja';
      this.aiCommentary = totalAwardedPts > 0
        ? `¡Modo Cooperativo! ${sender?.name || 'Psíquico'} fijó ${this.secretTarget}% y ${pName} adivinó ${avgGuess}% (+${totalAwardedPts} PTS para ambos).`
        : `Ondas perdidas entre ${sender?.name || 'Psíquico'} y ${pName}. El porcentaje elegido era ${this.secretTarget}% (0 PTS).`;
    } else {
      this.aiCommentary = totalListenerAccuracyPts > 0
        ? `${sender?.name || 'Psíquico'} fijó ${this.secretTarget}% con "${this.emitterClue}". ${inTargetZoneCount} adivinaron muy cerca.`
        : `Nadie entendió la pista "${this.emitterClue}" para ${this.secretTarget}%. ¡Cero puntos para el Psíquico por falta de sintonía!`;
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
      isCoopMode: this.room.players.size <= 2,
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
      isCoopMode: this.room.players.size <= 2,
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
