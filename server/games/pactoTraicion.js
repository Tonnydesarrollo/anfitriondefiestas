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
import { loadContent, drawUnusedItems } from '../core/contentLoader.js';
import { getTutorial, getMobileCTA } from '../rules/gameRulesConfig.js';

function resolvePairwiseScore(myChoice, oppChoice, pot) {
  // Exact zero-bias symmetric relative differential (±0.875 * pot = ±700 on 800 pot!)
  const pactWin = Math.round(pot * 0.625);   // +500 on 800
  const shieldCost = Math.round(pot * 0.25); // -200 on 800
  const shieldWin = Math.round(pot * 0.5625);// +450 on 800
  const betrayFail = Math.round(pot * 0.3125); // -250 on 800
  const betraySteal = Math.round(pot * 0.875); // +700 on 800
  const mutualBetray = Math.round(pot * 0.375); // -300 on 800

  if (myChoice === 'AFK') return -Math.round(pot * 0.15);
  if (oppChoice === 'AFK') {
    if (myChoice === 'PACTAR') return Math.round(pot * 0.5);
    if (myChoice === 'TRAICIONAR') return betraySteal;
    return 0; // Refund shield against AFK ghost
  }

  if (myChoice === 'PACTAR' && oppChoice === 'PACTAR') return pactWin;
  if (myChoice === 'PACTAR' && oppChoice === 'BLINDAR') return pactWin;
  if (myChoice === 'PACTAR' && oppChoice === 'TRAICIONAR') return 0;

  if (myChoice === 'BLINDAR' && oppChoice === 'TRAICIONAR') return shieldWin;
  if (myChoice === 'BLINDAR' && oppChoice === 'PACTAR') return -shieldCost;
  if (myChoice === 'BLINDAR' && oppChoice === 'BLINDAR') return -shieldCost;

  if (myChoice === 'TRAICIONAR' && oppChoice === 'PACTAR') return betraySteal;
  if (myChoice === 'TRAICIONAR' && oppChoice === 'BLINDAR') return -betrayFail;
  if (myChoice === 'TRAICIONAR' && oppChoice === 'TRAICIONAR') return -mutualBetray;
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
    this.roundSignals = [];
    this.usedVaultKeys = new Set();
    this.usedSignalKeys = new Set();
    this.pairs = [];
    this.karmaStats = new Map();
    this.aiCommentary = null;
  }

  start() {
    this.room.status = 'IN_GAME';
    this.currentRound = 1;
    this.karmaStats.clear();
    this.usedVaultKeys.clear();
    this.usedSignalKeys.clear();
    this.resetAllScores();
    // Starting vault fund prevents Round-1 zero-floor shielding from absorbing Blindar costs
    for (const p of this.room.players.values()) {
      p.score = 500;
      this.karmaStats.set(p.id, { pact: 0, shield: 0, betray: 0 });
    }
    this.startHowToPlayPhase(() => this.startRound(), 9);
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
    const allVaults = db.vaults || [];
    const tierVaults = allVaults.filter(v => v.round === Math.min(4, this.currentRound));
    const [pickedVault] = drawUnusedItems(
      tierVaults.length > 0 ? tierVaults : allVaults,
      this.usedVaultKeys,
      1,
      v => v.title,
      this.getRoomContentHistory(),
      'pacto-traicion-vaults'
    );
    this.vault = pickedVault || {
      round: this.currentRound,
      title: `Bóveda Ronda ${this.currentRound}`,
      basePot: 800 + (this.currentRound - 1) * 400,
      trapPenalty: 250 + (this.currentRound - 1) * 50,
      flavor: 'Pactar da +62.5%. Blindar caza al Traidor.'
    };
    this.roundSignals = drawUnusedItems(db.quickSignals || [], this.usedSignalKeys, 5, s => s, null, 'pacto-traicion-signals');

    const players = this.getConnectedPlayers();
    this.pairs = this.buildPairings(players);

    this.phase = 'NEGOTIATION';
    this.timer = 14;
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

    const allSignaled = this.pairs.every(pair =>
      pair.memberIds.every(id => {
        const p = this.room.players.get(id);
        return !p?.connected || pair.signals.has(id);
      })
    );
    if (allSignaled && this.pairs.length > 0) {
      this.scheduleTimeout(400, () => {
        if (this.phase === 'NEGOTIATION') this.startDecisionPhase();
      });
    }
    return { success: true };
  }

  startDecisionPhase() {
    this.clearCountdown();
    this.phase = 'DECISION';
    this.timer = 28;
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

    const allDecided = this.pairs.every(pair =>
      pair.memberIds.every(id => {
        const p = this.room.players.get(id);
        return !p?.connected || pair.choices.has(id);
      })
    );
    if (allDecided) {
      this.scheduleTimeout(400, () => {
        if (this.phase === 'DECISION') this.resolveDecisions();
      });
    }
    return { success: true };
  }

  resolveDecisions() {
    this.clearCountdown();
    this.phase = 'REVEAL';
    this.timer = 9;

    let totalBetrayals = 0;
    let totalTrapsSprung = 0;

    for (const pair of this.pairs) {
      for (const id of pair.memberIds) {
        if (!pair.choices.has(id)) pair.choices.set(id, 'AFK');
        const c = pair.choices.get(id);
        const k = this.karmaStats.get(id) || { pact: 0, shield: 0, betray: 0 };
        if (c === 'PACTAR') k.pact++;
        else if (c === 'BLINDAR') k.shield++;
        else if (c === 'TRAICIONAR') { k.betray++; totalBetrayals++; }
        this.karmaStats.set(id, k);
      }

      for (const id of pair.memberIds) {
        const myChoice = pair.choices.get(id);
        const opps = pair.memberIds.filter(oId => oId !== id);
        let sumDelta = 0;
        for (const oId of opps) {
          const oppChoice = pair.choices.get(oId);
          if (myChoice === 'BLINDAR' && oppChoice === 'TRAICIONAR') totalTrapsSprung++;
          sumDelta += resolvePairwiseScore(myChoice, oppChoice, pair.pot);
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
      const shieldFee = Math.round(pair.pot * 0.25);
      if (choicesArr.includes('AFK')) {
        pair.outcomeText = '💤 Un jugador quedó AFK y fue penalizado sin robar el pacto.';
      } else if (choicesArr.every(c => c === 'PACTAR')) {
        pair.outcomeText = `🤝 ¡PACTO DORADO! Confianza mutua: +${Math.round(pair.pot * 0.625)} PTS cada uno.`;
      } else if (choicesArr.every(c => c === 'TRAICIONAR')) {
        pair.outcomeText = `💥 ¡TRAICIÓN MUTUA! Nadie cobró y perdieron -${Math.round(pair.pot * 0.375)} PTS.`;
      } else if (choicesArr.every(c => c === 'BLINDAR')) {
        pair.outcomeText = `🛡️ ¡PARANOIA TOTAL! Nadie atacó y pagaron -${shieldFee} PTS por el escudo.`;
      } else if (choicesArr.includes('BLINDAR') && choicesArr.includes('TRAICIONAR')) {
        pair.outcomeText = `🛡️ ¡TRAIDOR CAZADO! El Escudo cobró +${Math.round(pair.pot * 0.5625)} y multó al ladrón.`;
      } else if (choicesArr.includes('TRAICIONAR')) {
        pair.outcomeText = `🗡️ ¡PUÑALADA EXITOSA! El traidor robó +${Math.round(pair.pot * 0.875)} PTS.`;
      } else {
        pair.outcomeText = `🤝 ¡PACTO VS ESCUDO! El confiado ganó +${Math.round(pair.pot * 0.625)} y el escudo pagó -${shieldFee} PTS.`;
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

  handlePlayerDisconnect(_socketId) {
    if (this.phase === 'NEGOTIATION') {
      const allSignaled = this.pairs.every(pair =>
        pair.memberIds.every(id => !this.room.players.get(id)?.connected || pair.signals.has(id))
      );
      if (allSignaled && this.pairs.length > 0) {
        this.scheduleTimeout(350, () => { if (this.phase === 'NEGOTIATION') this.startDecisionPhase(); });
      }
    } else if (this.phase === 'DECISION') {
      const allDecided = this.pairs.every(pair =>
        pair.memberIds.every(id => !this.room.players.get(id)?.connected || pair.choices.has(id))
      );
      if (allDecided && this.pairs.length > 0) {
        this.scheduleTimeout(350, () => { if (this.phase === 'DECISION') this.resolveDecisions(); });
      }
    }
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
      if (pair.deltas.has(oldId)) {
        pair.deltas.set(newId, pair.deltas.get(oldId));
        pair.deltas.delete(oldId);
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
      quickSignals: this.roundSignals,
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
      quickSignals: this.roundSignals,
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
