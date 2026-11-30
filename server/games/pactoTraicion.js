/**
 * Game Module: Pacto y Traición (Anfitrión 3.0)
 * Balanced 3-card psychological matrix (PACTAR / BLINDAR / TRAICIONAR) with zero dominant strategy:
 * - PACTAR vs PACTAR: +60% each (highest mutual payout)
 * - TRAICIONAR vs PACTAR: Betrayer steals +100% of pot, Cooperator gets 0
 * - BLINDAR vs TRAICIONAR: Shield catches thief (+80% pot to Shield, -trapPenalty to Thief!)
 * - BLINDAR vs PACTAR: +25% Shield / +40% Cooperator
 * - BLINDAR vs BLINDAR: +15% each
 * - TRAICIONAR vs TRAICIONAR: Mutual explosion (-trapPenalty each)
 */

import { BasePartyGame } from '../core/BasePartyGame.js';
import { loadContent } from '../core/contentLoader.js';
import { getTutorial, getMobileCTA } from '../rules/gameRulesConfig.js';

function resolvePairwiseScore(myChoice, oppChoice, pot, trapPenalty) {
  const shieldCost = Math.round(pot * 0.2); // Upkeep fee if nobody attacked!
  const betrayFailPenalty = Math.max(trapPenalty, Math.round(pot * 0.35));
  const mutualPenalty = Math.max(200, Math.round(pot * 0.3));

  if (myChoice === 'PACTAR' && oppChoice === 'PACTAR') return Math.round(pot * 0.625);
  if (myChoice === 'PACTAR' && oppChoice === 'BLINDAR') return Math.round(pot * 0.5);
  if (myChoice === 'PACTAR' && oppChoice === 'TRAICIONAR') return 0;

  // BLINDAR catches TRAICIONAR for massive reward, but LOSES shieldCost if nobody betrayed!
  if (myChoice === 'BLINDAR' && oppChoice === 'TRAICIONAR') return Math.round(pot * 0.8);
  if (myChoice === 'BLINDAR' && oppChoice === 'PACTAR') return -shieldCost;
  if (myChoice === 'BLINDAR' && oppChoice === 'BLINDAR') return -shieldCost;

  if (myChoice === 'TRAICIONAR' && oppChoice === 'PACTAR') return pot;
  if (myChoice === 'TRAICIONAR' && oppChoice === 'BLINDAR') return -betrayFailPenalty;
  if (myChoice === 'TRAICIONAR' && oppChoice === 'TRAICIONAR') return -mutualPenalty;
  return 0;
}

function normalizeChoice(raw) {
  const clean = String(raw || '').toUpperCase().trim();
  if (clean === 'COOPERAR' || clean === 'PACTAR') return 'PACTAR';
  if (clean === 'BLINDAR' || clean === 'ESCUDO') return 'BLINDAR';
  if (clean === 'TRAICIONAR') return 'TRAICIONAR';
  return null;
}

export class PactoTraicionGame extends BasePartyGame {
  constructor(room, onStateChange = null, onTimerTick = null, customRounds = null) {
    super('pacto-traicion', 'Pacto y Traición', room, onStateChange, onTimerTick, customRounds || 4);
    this.vault = null;
    this.pairs = [];
    this.karmaStats = new Map();
    this.aiCommentary = null;
  }

  start() {
    this.room.status = 'IN_GAME';
    this.currentRound = 1;
    this.karmaStats.clear();
    this.resetAllScores();
    for (const p of this.room.players.values()) {
      this.karmaStats.set(p.id, { pact: 0, shield: 0, betray: 0 });
    }
    this.startHowToPlayPhase(() => this.startRound(), 14);
  }

  buildPairings(players) {
    const mode = this.getPlayMode();
    const potBase = this.vault?.basePot || 800;
    const rawGroups = [];

    if (mode === 'TEAMS') {
      const reds = players.filter(p => (p.team || 'red') === 'red').sort(() => Math.random() - 0.5);
      const blues = players.filter(p => p.team === 'blue').sort(() => Math.random() - 0.5);
      if (reds.length > 0 && blues.length > 0) {
        const minLen = Math.min(reds.length, blues.length);
        for (let i = 0; i < minLen; i++) {
          rawGroups.push([reds[i].id, blues[i].id]);
        }
        for (let j = minLen; j < reds.length; j++) {
          rawGroups[j % rawGroups.length].push(reds[j].id);
        }
        for (let j = minLen; j < blues.length; j++) {
          rawGroups[j % rawGroups.length].push(blues[j].id);
        }
      }
    }

    if (rawGroups.length === 0) {
      const shuffled = [...players].sort(() => Math.random() - 0.5);
      for (let i = 0; i < shuffled.length; i += 2) {
        if (i + 2 === shuffled.length - 1) {
          rawGroups.push([shuffled[i].id, shuffled[i + 1].id, shuffled[i + 2].id]);
          break;
        } else if (shuffled[i + 1]) {
          rawGroups.push([shuffled[i].id, shuffled[i + 1].id]);
        }
      }
    }

    return rawGroups.map((memberIds, idx) => ({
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
      trapPenalty: 250 + (this.currentRound - 1) * 50,
      flavor: 'Pactar da +60% c/u. Blindar caza al Traidor!'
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
    this.timer = 18;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.resolveDecisions());
  }

  submitChoice(socketId, choice) {
    if (this.phase !== 'DECISION') return { success: false, error: 'Aún no es momento de elegir jugada.' };
    const clean = normalizeChoice(choice);
    if (!clean) {
      return { success: false, error: 'Elige PACTAR, BLINDAR o TRAICIONAR.' };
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
    this.timer = 12;

    const trapPenalty = this.vault?.trapPenalty || 250;
    let totalBetrayals = 0;
    let totalTrapsSprung = 0;

    for (const pair of this.pairs) {
      for (const id of pair.memberIds) {
        if (!pair.choices.has(id)) pair.choices.set(id, 'PACTAR');
        const c = pair.choices.get(id);
        const k = this.karmaStats.get(id) || { pact: 0, shield: 0, betray: 0 };
        if (c === 'PACTAR') k.pact++;
        else if (c === 'BLINDAR') k.shield++;
        else { k.betray++; totalBetrayals++; }
        this.karmaStats.set(id, k);
      }

      for (const id of pair.memberIds) {
        const myChoice = pair.choices.get(id);
        const opps = pair.memberIds.filter(oId => oId !== id);
        let sumDelta = 0;
        for (const oId of opps) {
          const oppChoice = pair.choices.get(oId);
          if (myChoice === 'BLINDAR' && oppChoice === 'TRAICIONAR') totalTrapsSprung++;
          sumDelta += resolvePairwiseScore(myChoice, oppChoice, pair.pot, trapPenalty);
        }
        const avgDelta = opps.length > 0 ? Math.round(sumDelta / opps.length) : 0;
        pair.deltas.set(id, avgDelta);

        const p = this.room.players.get(id);
        if (p) {
          p.score = Math.max(0, (p.score || 0) + avgDelta);
          p.lastRoundGain = avgDelta;
        }
      }

      const choicesArr = pair.memberIds.map(id => pair.choices.get(id));
      const shieldFee = Math.round(pair.pot * 0.2);
      if (choicesArr.every(c => c === 'PACTAR')) {
        pair.outcomeText = `🤝 ¡PACTO DORADO! Confianza mutua: +${Math.round(pair.pot * 0.625)} PTS cada uno.`;
      } else if (choicesArr.every(c => c === 'TRAICIONAR')) {
        pair.outcomeText = `💥 ¡TRAICIÓN MUTUA! Nadie cobró y perdieron -${Math.max(200, Math.round(pair.pot * 0.3))} PTS.`;
      } else if (choicesArr.every(c => c === 'BLINDAR')) {
        pair.outcomeText = `🛡️ ¡PARANOIA TOTAL! Nadie atacó y pagaron -${shieldFee} PTS por el escudo.`;
      } else if (choicesArr.includes('BLINDAR') && choicesArr.includes('TRAICIONAR')) {
        pair.outcomeText = `🛡️ ¡TRAIDOR CAZADO! El Escudo atrapó el puñal y dejó al ladrón en negativo.`;
      } else if (choicesArr.includes('TRAICIONAR')) {
        pair.outcomeText = `🗡️ ¡PUÑALADA EXITOSA! El traidor se llevó el bote completo (+${pair.pot} PTS).`;
      } else {
        pair.outcomeText = `🤝 ¡PACTO LIMPIO VS ESCUDO! El confiado cobró +${Math.round(pair.pot * 0.5)} y el escudo pagó -${shieldFee} PTS.`;
      }
    }

    if (totalTrapsSprung > 0) {
      this.aiCommentary = '🛡️ ¡JUSTICIA EN VIVO! Un escudo cazó al traidor con las manos en la bóveda.';
    } else if (totalBetrayals === 0) {
      this.aiCommentary = '🤝 ¡Mesa limpia! La confianza mutua dejó ganancias máximas.';
    } else {
      this.aiCommentary = '🗡️ ¡Voló la traición por la sala! ¿Quién usará Escudo la próxima ronda?';
    }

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
      const k = this.karmaStats.get(p.id) || { pact: 0, shield: 0, betray: 0 };
      return { pactCount: k.pact, shieldCount: k.shield, betrayCount: k.betray };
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
