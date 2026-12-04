/**
 * Game Module: Dilemas Extremos (Anfitrión 3.0)
 * Extends BasePartyGame, loads Config-First JSON dilemmas, fixes 6-arg judgeDuel signature,
 * rebalances Majority (+300) vs AI Match (+150) vs Minority (+100 >=4P), and adds Hot Seat round!
 */

import { BasePartyGame } from '../core/BasePartyGame.js';
import { loadContent, drawUnusedItems } from '../core/contentLoader.js';
import { getTutorial, getMobileCTA } from '../rules/gameRulesConfig.js';
import { judgeDuel } from '../aiHost.js';

export class DilemasExtremos extends BasePartyGame {
  constructor(room, onStateChange, onTimerTick, customRounds = null) {
    super('dilemas-extremos', 'Dilemas Extremos', room, onStateChange, onTimerTick, customRounds || 4);
    this.description = '¿Qué harías en situaciones imposibles? Apuesta qué pensará el grupo y supera al Votómetro.';

    this.usedDilemmaKeys = new Set();
    this.currentDilemma = null;
    this.playerChoices = new Map();
    this.playerPredictions = new Map();
    this.majorityChoice = null;
    this.aiPreferredChoice = null;
    this.hotSeatPlayerId = null;
    this.hotSeatPlayerName = null;
    this.aiCommentary = null;
  }

  start() {
    this.room.status = 'IN_GAME';
    this.currentRound = 1;
    this.usedDilemmaKeys.clear();
    this.resetAllScores();
    this.startHowToPlayPhase(() => this.startRound(), 9);
  }

  startRound() {
    this.clearCountdown();
    this.playerChoices.clear();
    this.playerPredictions.clear();
    this.majorityChoice = null;
    this.aiPreferredChoice = null;
    this.aiCommentary = null;
    this.resetRoundGains();

    const db = loadContent('dilemas-extremos');
    const audience = this.room.audience || 'familia';
    const pool = db[audience] || db.familia || [];
    const [picked] = drawUnusedItems(pool, this.usedDilemmaKeys, 1, d => d.id || d.question, this.getRoomContentHistory(), this.id);
    this.currentDilemma = picked;

    // Final Round triggers "Silla Caliente": predict what ONE spotlight player picks!
    const players = this.getConnectedPlayers();
    if (this.currentRound === this.totalRounds && players.length >= 2) {
      const target = players[Math.floor(Math.random() * players.length)];
      this.hotSeatPlayerId = target.id;
      this.hotSeatPlayerName = target.name;
    } else {
      this.hotSeatPlayerId = null;
      this.hotSeatPlayerName = null;
    }

    this.phase = 'INTRO';
    this.timer = 4;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.startChoicePhase());
  }

  startChoicePhase() {
    this.phase = 'CHOICE';
    this.timer = 30;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.resolveDilemma());
  }

  handlePlayerChoice(socketId, choice, prediction) {
    if (this.phase !== 'CHOICE') return { success: false, error: 'Fuera de tiempo.' };
    if (choice !== 'A' && choice !== 'B') return { success: false, error: 'Elige A o B.' };

    this.playerChoices.set(socketId, choice);
    if (prediction === 'A' || prediction === 'B') {
      this.playerPredictions.set(socketId, prediction);
    }

    const activePlayers = this.getConnectedPlayers();
    if (activePlayers.length > 0 && activePlayers.every(p => this.playerChoices.has(p.id))) {
      this.clearCountdown();
      this.resolveDilemma();
    } else {
      this.notifyStateChange();
    }
    return { success: true };
  }

  async resolveDilemma() {
    this.clearCountdown();
    const token = this.matchToken;

    let votesA = 0;
    let votesB = 0;
    for (const c of this.playerChoices.values()) {
      if (c === 'A') votesA++;
      if (c === 'B') votesB++;
    }

    if (this.hotSeatPlayerId && this.playerChoices.has(this.hotSeatPlayerId)) {
      this.majorityChoice = this.playerChoices.get(this.hotSeatPlayerId);
    } else if (votesA > votesB) {
      this.majorityChoice = 'A';
    } else if (votesB > votesA) {
      this.majorityChoice = 'B';
    } else {
      this.majorityChoice = 'TIE';
    }

    this.phase = 'REVEAL';
    this.timer = 6;
    this.aiPreferredChoice = votesA >= votesB ? 'A' : 'B';
    this.aiCommentary = `El grupo ha hablado: ${votesA} contra ${votesB}. ¡Sus almas están en juego!`;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.applyScoringAndShowResults(votesA, votesB));

    const personality = this.room.hostPersonality || 'FAMILIAR_SARCASTICO';
    judgeDuel(
      `Dilema del grupo: "${this.currentDilemma.question}"`,
      `${this.currentDilemma.optionA} (${votesA} votos)`,
      'Bando A',
      `${this.currentDilemma.optionB} (${votesB} votos)`,
      'Bando B',
      personality
    ).then((aiVerdict) => {
      if (this.destroyed || token !== this.matchToken || this.phase !== 'REVEAL') return;
      if (aiVerdict?.winner === 'A' || aiVerdict?.winner === 'B') {
        this.aiPreferredChoice = aiVerdict.winner;
      }
      if (aiVerdict?.commentary) {
        this.aiCommentary = aiVerdict.commentary;
      }
      this.notifyStateChange();
    }).catch(() => {});
  }

  migratePlayerMaps(oldId, newId) {
    if (this.hotSeatPlayerId === oldId) this.hotSeatPlayerId = newId;
    if (this.playerChoices.has(oldId)) {
      this.playerChoices.set(newId, this.playerChoices.get(oldId));
      this.playerChoices.delete(oldId);
    }
    if (this.playerPredictions.has(oldId)) {
      this.playerPredictions.set(newId, this.playerPredictions.get(oldId));
      this.playerPredictions.delete(oldId);
    }
  }

  applyScoringAndShowResults(votesA, votesB) {
    this.clearCountdown();
    this.phase = 'RESULTS';

    const mult = this.currentRound === this.totalRounds ? 2 : 1;
    const totalCount = votesA + votesB;

    // Rebalanced OpenGame economy: Majority Prediction beats Solo Sheep!
    const majorityBonus = 300 * mult;
    const aiMatchBonus = 150 * mult;
    const loneWolfBonus = 100 * mult; // Only awarded for >= 4 players
    const goldenSplitBonus = 200 * mult;

    for (const [playerId, choice] of this.playerChoices.entries()) {
      const player = this.room.players.get(playerId);
      if (!player) continue;
      let roundGain = 0;

      const prediction = this.playerPredictions.get(playerId);
      if (this.hotSeatPlayerId) {
        if (playerId === this.hotSeatPlayerId) {
          roundGain += 250 * mult;
        } else if (prediction === this.majorityChoice) {
          roundGain += majorityBonus;
        }
      } else {
        if (prediction && prediction === this.majorityChoice) roundGain += majorityBonus;
        if (totalCount >= 4 && ((choice === 'A' && votesA === 1) || (choice === 'B' && votesB === 1))) {
          roundGain += loneWolfBonus;
        }
        if (totalCount >= 4 && this.majorityChoice === 'TIE') roundGain += goldenSplitBonus;
      }

      if (this.aiPreferredChoice && choice === this.aiPreferredChoice) {
        roundGain += aiMatchBonus;
      }

      player.score = (player.score || 0) + roundGain;
      player.lastRoundGain = roundGain;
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

  handlePlayerDisconnect(_socketId) {
    const active = this.getConnectedPlayers();
    if (this.phase === 'CHOICE' && active.length > 0 && active.every(p => this.playerChoices.has(p.id))) {
      this.clearCountdown();
      this.resolveDilemma();
    }
  }

  skipTimer() {
    this.clearCountdown();
    if (this.phase === 'HOW_TO_PLAY') this.startRound();
    else if (this.phase === 'INTRO') this.startChoicePhase();
    else if (this.phase === 'CHOICE') this.resolveDilemma();
    else if (this.phase === 'REVEAL') {
      let votesA = 0, votesB = 0;
      for (const c of this.playerChoices.values()) { if (c === 'A') votesA++; if (c === 'B') votesB++; }
      this.applyScoringAndShowResults(votesA, votesB);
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
    let votesA = 0;
    let votesB = 0;
    const isReveal = ['REVEAL', 'RESULTS', 'PODIUM'].includes(this.phase);
    const playerDetails = [];

    for (const [id, choice] of this.playerChoices.entries()) {
      if (choice === 'A') votesA++;
      if (choice === 'B') votesB++;
      const p = this.room.players.get(id);
      playerDetails.push({
        playerId: id,
        playerName: p?.name,
        avatar: p?.avatar,
        choice: isReveal ? choice : null
      });
    }

    const totalVotes = votesA + votesB;
    const percentA = totalVotes > 0 ? Math.round((votesA / totalVotes) * 100) : 50;
    const percentB = totalVotes > 0 ? (100 - percentA) : 50;
    const sortedPlayers = this.buildLeaderboard();
    const tut = getTutorial('dilemas-extremos');

    return {
      gameId: this.id,
      gameTitle: this.title,
      phase: this.phase,
      currentRound: this.currentRound,
      totalRounds: this.totalRounds,
      isDoublePoints: this.currentRound === this.totalRounds,
      hotSeatPlayerName: this.hotSeatPlayerName,
      timer: this.timer,
      dilemma: this.currentDilemma,
      votesA: isReveal ? votesA : 0,
      votesB: isReveal ? votesB : 0,
      percentA: isReveal ? percentA : 0,
      percentB: isReveal ? percentB : 0,
      majorityChoice: isReveal ? this.majorityChoice : null,
      aiPreferredChoice: isReveal ? this.aiPreferredChoice : null,
      aiCommentary: this.aiCommentary,
      tutorial: this.phase === 'HOW_TO_PLAY' ? tut : null,
      howToPlay: tut,
      cta: getMobileCTA('dilemas-extremos', this.phase, {}),
      players: playerDetails,
      leaderboard: sortedPlayers,
      podium: this.phase === 'PODIUM' ? sortedPlayers.slice(0, 3) : null
    };
  }

  getPrivateState(socketId) {
    const hasChosen = this.playerChoices.has(socketId);
    return {
      gameId: this.id,
      gameTitle: this.title,
      phase: this.phase,
      currentRound: this.currentRound,
      totalRounds: this.totalRounds,
      hotSeatPlayerName: this.hotSeatPlayerName,
      isHotSeat: socketId === this.hotSeatPlayerId,
      timer: this.timer,
      dilemma: this.currentDilemma,
      hasChosen,
      myChoice: this.playerChoices.get(socketId) || null,
      myPrediction: this.playerPredictions.get(socketId) || null,
      cta: getMobileCTA('dilemas-extremos', this.phase, { hasSubmittedChoice: hasChosen }),
      ...this.computeRankMeta(socketId)
    };
  }
}
