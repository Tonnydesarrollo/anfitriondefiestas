/**
 * Game Module: Pacto y Traición (Anfitrión 3.0)
 * Split-or-Steal game theory showdown built natively for 1v1, Teams (Rojo vs Azul), and FFA.
 */

import { BasePartyGame } from '../core/BasePartyGame.js';
import { loadContent } from '../core/contentLoader.js';
import { getTutorial, getMobileCTA } from '../rules/gameRulesConfig.js';

export class PactoTraicionGame extends BasePartyGame {
  constructor(room, onStateChange = null, onTimerTick = null, customRounds = null) {
    super('pacto-traicion', 'Pacto y Traición', room, onStateChange, onTimerTick, customRounds || 4);
    this.vault = null;
    this.pairs = []; // Array of { pairId, memberIds, pot, signals: Map, choices: Map, outcomeText, deltas: Map }
    this.karmaStats = new Map(); // socketId -> { coop: 0, betray: 0 }
    this.aiCommentary = null;
  }

  start() {
    this.room.status = 'IN_GAME';
    this.currentRound = 1;
    this.karmaStats.clear();
    this.resetAllScores();
    for (const p of this.room.players.values()) {
      this.karmaStats.set(p.id, { coop: 0, betray: 0 });
    }
    this.startHowToPlayPhase(() => this.startRound(), 12);
  }

  buildPairings(players) {
    const mode = this.getPlayMode();
    const potBase = this.vault?.basePot || 1000;
    const rawPairs = [];

    if (mode === 'TEAMS') {
      const reds = players.filter(p => (p.team || 'red') === 'red');
      const blues = players.filter(p => p.team === 'blue');
      if (reds.length > 0 && blues.length > 0) {
        const count = Math.max(reds.length, blues.length);
        for (let i = 0; i < count; i++) {
          const r = reds[i % reds.length];
          const b = blues[i % blues.length];
          if (!rawPairs.some(pair => pair.includes(r.id) && pair.includes(b.id))) {
            rawPairs.push([r.id, b.id]);
          }
        }
      }
    }

    if (rawPairs.length === 0) {
      const shuffled = [...players].sort(() => Math.random() - 0.5);
      for (let i = 0; i < shuffled.length; i += 2) {
        if (i + 2 === shuffled.length - 1) {
          // Odd player count: final table is a 3-way Pact Triangle so nobody sits out!
          rawPairs.push([shuffled[i].id, shuffled[i + 1].id, shuffled[i + 2].id]);
          break;
        } else if (shuffled[i + 1]) {
          rawPairs.push([shuffled[i].id, shuffled[i + 1].id]);
        }
      }
    }

    return rawPairs.map((memberIds, idx) => ({
      pairId: `mesa_${this.currentRound}_${idx}`,
      memberIds,
      pot: potBase,
      signals: new Map(),
      choices: new Map(),
      outcomeText: '',
      deltas: new Map()
    }));
  }

  startRound() {
    this.clearCountdown();
    this.aiCommentary = null;
    this.resetRoundGains();

    const db = loadContent('pacto-traicion');
    const vaults = db.vaults || [];
    this.vault = vaults[Math.min(this.currentRound - 1, Math.max(0, vaults.length - 1))] || {
      round: this.currentRound,
      title: `Bóveda Ronda ${this.currentRound}`,
      basePot: 800 + (this.currentRound - 1) * 400,
      betrayBonus: 200,
      mutualPenalty: 200,
      flavor: '¿Reparten limpio o se traicionan?'
    };

    const players = this.getConnectedPlayers();
    this.pairs = this.buildPairings(players);

    this.phase = 'NEGOTIATION';
    this.timer = 10;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.startDecisionPhase());
  }

  submitSignal(socketId, signalText) {
    if (this.phase !== 'NEGOTIATION') return { success: false };
    const clean = String(signalText || '').trim().slice(0, 50);
    if (!clean) return { success: false };
    for (const pair of this.pairs) {
      if (pair.memberIds.includes(socketId)) {
        pair.signals.set(socketId, clean);
      }
    }
    this.notifyStateChange();
    return { success: true };
  }

  startDecisionPhase() {
    this.clearCountdown();
    this.phase = 'DECISION';
    this.timer = 16;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.resolveDecisions());
  }

  submitChoice(socketId, choice) {
    if (this.phase !== 'DECISION') return { success: false, error: 'Aún no es momento de votar pacto.' };
    const clean = String(choice || '').toUpperCase();
    if (clean !== 'COOPERAR' && clean !== 'TRAICIONAR') {
      return { success: false, error: 'Elige COOPERAR o TRAICIONAR.' };
    }

    for (const pair of this.pairs) {
      if (pair.memberIds.includes(socketId) && !pair.choices.has(socketId)) {
        pair.choices.set(socketId, clean);
      }
    }
    this.notifyStateChange();

    const allDecided = this.pairs.every(pair => pair.memberIds.every(id => pair.choices.has(id)));
    if (allDecided) {
      this.scheduleTimeout(450, () => {
        if (this.phase === 'DECISION') this.resolveDecisions();
      });
    }
    return { success: true };
  }

  resolveDecisions() {
    this.clearCountdown();
    this.phase = 'REVEAL';
    this.timer = 11;

    const betrayBonus = this.vault?.betrayBonus || 200;
    const mutualPenalty = this.vault?.mutualPenalty || 200;
    let totalBetrayals = 0;

    for (const pair of this.pairs) {
      for (const id of pair.memberIds) {
        if (!pair.choices.has(id)) pair.choices.set(id, 'COOPERAR');
      }
      const cooperators = pair.memberIds.filter(id => pair.choices.get(id) === 'COOPERAR');
      const betrayers = pair.memberIds.filter(id => pair.choices.get(id) === 'TRAICIONAR');
      totalBetrayals += betrayers.length;

      for (const id of cooperators) {
        const k = this.karmaStats.get(id) || { coop: 0, betray: 0 };
        k.coop++;
        this.karmaStats.set(id, k);
      }
      for (const id of betrayers) {
        const k = this.karmaStats.get(id) || { coop: 0, betray: 0 };
        k.betray++;
        this.karmaStats.set(id, k);
      }

      if (betrayers.length === 0) {
        const share = Math.round(pair.pot / cooperators.length);
        pair.outcomeText = `🤝 ¡PACTO CUMPLIDO! Reparten +${share} PTS cada uno.`;
        for (const id of cooperators) {
          pair.deltas.set(id, (pair.deltas.get(id) || 0) + share);
        }
      } else if (cooperators.length === 0) {
        pair.outcomeText = `💥 ¡TRAICIÓN MUTUA! Bóveda destruida (-${mutualPenalty} PTS).`;
        for (const id of betrayers) {
          pair.deltas.set(id, (pair.deltas.get(id) || 0) - mutualPenalty);
        }
      } else {
        const stealEach = Math.round((pair.pot + betrayBonus) / betrayers.length);
        pair.outcomeText = `🗡️ ¡PUÑALADA MAESTRA! Botín completo de +${stealEach} PTS.`;
        for (const id of betrayers) {
          pair.deltas.set(id, (pair.deltas.get(id) || 0) + stealEach);
        }
        for (const id of cooperators) {
          pair.deltas.set(id, (pair.deltas.get(id) || 0) + 0);
        }
      }

      // Apply per-pair delta once per player (in Teams mode if a player anchors 2 pairs, keep best or sum cleanly)
      for (const [id, delta] of pair.deltas.entries()) {
        const p = this.room.players.get(id);
        if (p) {
          p.score = Math.max(0, (p.score || 0) + delta);
          p.lastRoundGain = (p.lastRoundGain || 0) + delta;
        }
      }
    }

    this.aiCommentary = totalBetrayals === 0
      ? '¡Qué sala tan decente! Todos cumplieron su palabra... por ahora.'
      : `¡${totalBetrayals} puñaladas en vivo! La confianza ha muerto en este estudio.`;

    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.finishRound());
  }

  finishRound() {
    this.clearCountdown();
    this.phase = 'RESULTS';
    this.timer = 8;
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
    else if (this.phase === 'NEGOTIATION') this.startDecisionPhase();
    else if (this.phase === 'DECISION') this.resolveDecisions();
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
    if (this.karmaStats.has(oldId)) {
      this.karmaStats.set(newId, this.karmaStats.get(oldId));
      this.karmaStats.delete(oldId);
    }
    for (const pair of this.pairs) {
      pair.memberIds = pair.memberIds.map(id => (id === oldId ? newId : id));
      if (pair.signals.has(oldId)) {
        pair.signals.set(newId, pair.signals.get(oldId));
        pair.signals.delete(oldId);
      }
      if (pair.choices.has(oldId)) {
        pair.choices.set(newId, pair.choices.get(oldId));
        pair.choices.delete(oldId);
      }
    }
  }

  getPublicState() {
    const isReveal = ['REVEAL', 'RESULTS', 'PODIUM'].includes(this.phase);
    const db = loadContent('pacto-traicion');
    const leaderboard = this.buildLeaderboard(p => {
      const k = this.karmaStats.get(p.id) || { coop: 0, betray: 0 };
      return { coopCount: k.coop, betrayCount: k.betray };
    });

    const pairsPublic = this.pairs.map(pair => ({
      pairId: pair.pairId,
      pot: pair.pot,
      outcomeText: isReveal ? pair.outcomeText : '',
      members: pair.memberIds.map(id => {
        const p = this.room.players.get(id);
        return {
          id,
          name: p?.name || 'Jugador',
          avatar: p?.avatar,
          team: p?.team || 'red',
          signal: pair.signals.get(id) || null,
          hasDecided: pair.choices.has(id),
          choice: isReveal ? (pair.choices.get(id) || null) : null,
          delta: isReveal ? (pair.deltas.get(id) ?? 0) : null
        };
      })
    }));

    const tut = getTutorial('pacto-traicion');
    return {
      gameId: this.id,
      gameTitle: this.title,
      phase: this.phase,
      playMode: this.getPlayMode(),
      teamStandings: this.getTeamStandings(),
      tutorial: this.phase === 'HOW_TO_PLAY' ? tut : null,
      howToPlay: tut,
      cta: getMobileCTA('pacto-traicion', this.phase, {}),
      currentRound: this.currentRound,
      totalRounds: this.totalRounds,
      isDoublePoints: this.currentRound === this.totalRounds,
      timer: this.timer,
      vault: this.vault,
      quickSignals: db.quickSignals || [],
      pairs: pairsPublic,
      aiCommentary: this.aiCommentary,
      leaderboard,
      podium: this.phase === 'PODIUM' ? leaderboard.slice(0, 3) : null
    };
  }

  getPrivateState(socketId) {
    const db = loadContent('pacto-traicion');
    const myPair = this.pairs.find(pair => pair.memberIds.includes(socketId)) || null;
    const isReveal = ['REVEAL', 'RESULTS', 'PODIUM'].includes(this.phase);
    const myChoice = myPair?.choices.get(socketId) || null;
    const opponents = (myPair?.memberIds || [])
      .filter(id => id !== socketId)
      .map(id => this.room.players.get(id)?.name || 'Rival');

    return {
      gameId: this.id,
      gameTitle: this.title,
      phase: this.phase,
      currentRound: this.currentRound,
      totalRounds: this.totalRounds,
      timer: this.timer,
      vault: this.vault,
      quickSignals: db.quickSignals || [],
      opponents,
      mySignal: myPair?.signals.get(socketId) || null,
      hasDecided: Boolean(myChoice),
      myChoice,
      roundDelta: isReveal ? (myPair?.deltas.get(socketId) ?? 0) : 0,
      outcomeText: isReveal ? (myPair?.outcomeText || '') : '',
      cta: getMobileCTA('pacto-traicion', this.phase, { hasDecided: Boolean(myChoice) }),
      ...this.computeRankMeta(socketId)
    };
  }
}
