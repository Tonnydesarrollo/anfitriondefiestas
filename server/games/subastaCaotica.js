/**
 * Game Module: Subasta Trampa (Anfitrión 3.0)
 * Sealed-bid bluffing auction with secret Spy intel and disguised explosive traps.
 * Supports 1v1, Teams (Rojo vs Azul), and Free-For-All cleanly.
 */

import { BasePartyGame } from '../core/BasePartyGame.js';
import { loadContent, drawUnusedItems } from '../core/contentLoader.js';
import { getTutorial, getMobileCTA } from '../rules/gameRulesConfig.js';

export class SubastaCaoticaGame extends BasePartyGame {
  constructor(room, onStateChange = null, onTimerTick = null, customRounds = null) {
    super('subasta-caotica', 'Subasta Trampa', room, onStateChange, onTimerTick, customRounds || 4);
    this.usedItemKeys = new Set();
    this.currentItem = null;
    this.spySocketId = null;
    this.credits = new Map(); // socketId -> available bid coins
    this.bids = new Map();    // socketId -> { amount, timestamp }
    this.positiveBidCount = new Map(); // socketId -> number of rounds with bid > 0
    this.winnerId = null;
    this.winningBid = 0;
    this.aiCommentary = null;
  }

  start() {
    this.room.status = 'IN_GAME';
    this.currentRound = 1;
    this.usedItemKeys.clear();
    this.credits.clear();
    this.positiveBidCount.clear();
    this.resetAllScores();
    const db = loadContent('subasta-caotica');
    const startCoins = db.startingCredits || 1000;
    for (const p of this.room.players.values()) {
      this.credits.set(p.id, startCoins);
      this.positiveBidCount.set(p.id, 0);
    }
    this.startHowToPlayPhase(() => this.startRound(), 9);
  }

  startRound() {
    this.clearCountdown();
    this.bids.clear();
    this.winnerId = null;
    this.winningBid = 0;
    this.aiCommentary = null;
    this.resetRoundGains();

    const db = loadContent('subasta-caotica');
    const audience = this.room.audience || 'familia';
    let pool = (db.items || []).filter(i => (i.audiences || []).includes(audience));
    if (pool.length === 0) pool = db.items || [];

    const [picked] = drawUnusedItems(pool, this.usedItemKeys, 1, item => item.name, this.getRoomContentHistory(), this.id);
    this.currentItem = picked || {
      name: 'Cofre del Anfitrión',
      emoji: '💼',
      value: 700,
      isTrap: false,
      spyClue: 'Parece oro auténtico.',
      publicRange: '-300 a +900 PTS'
    };

    const players = this.getConnectedPlayers();
    const spy = players[(this.currentRound - 1) % Math.max(1, players.length)];
    this.spySocketId = spy?.id || null;

    this.phase = 'PREVIEW';
    this.timer = 5;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.startBiddingPhase());
  }

  startBiddingPhase() {
    this.clearCountdown();
    this.phase = 'BIDDING';
    this.timer = 25;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.resolveAuction());
  }

  submitBid(socketId, rawAmount) {
    if (this.phase !== 'BIDDING') return { success: false, error: 'La subasta no está abierta.' };
    if (this.bids.has(socketId)) return { success: false, error: 'Tu oferta cerrada ya fue sellada.' };

    const myCredits = this.credits.get(socketId) ?? 0;
    let amount = parseInt(rawAmount, 10);
    if (isNaN(amount)) amount = 0;
    amount = Math.max(0, Math.min(myCredits, amount));
    if (amount > 0 && amount !== myCredits) {
      // Snap sub-$50 offers to $50 multiples to prevent $1/$51 snipes
      amount = Math.max(myCredits >= 50 ? 50 : myCredits, Math.round(amount / 50) * 50);
      amount = Math.min(myCredits, amount);
    }

    this.bids.set(socketId, { amount, timestamp: Date.now() });
    if (amount > 0) {
      this.positiveBidCount.set(socketId, (this.positiveBidCount.get(socketId) || 0) + 1);
    }
    this.notifyStateChange();

    const activePlayers = this.getConnectedPlayers();
    if (activePlayers.length > 0 && activePlayers.every(p => this.bids.has(p.id))) {
      this.scheduleTimeout(450, () => {
        if (this.phase === 'BIDDING') this.resolveAuction();
      });
    }
    return { success: true, amount };
  }

  resolveAuction() {
    this.clearCountdown();
    this.phase = 'REVEAL';
    this.timer = 8;

    const mult = this.currentRound === this.totalRounds ? 2 : 1;
    const rawPositive = Array.from(this.bids.entries()).filter(([, b]) => b.amount > 0);
    // Fair random tie-break on identical highest bids (instead of network ping!)
    const maxBid = rawPositive.reduce((m, [, b]) => Math.max(m, b.amount), 0);
    const tiedTop = rawPositive.filter(([, b]) => b.amount === maxBid);
    const pickedTop = tiedTop.length > 0 ? tiedTop[Math.floor(Math.random() * tiedTop.length)] : null;

    if (pickedTop) {
      const [winId, winData] = pickedTop;
      this.winnerId = winId;
      this.winningBid = winData.amount;
      const curCoins = this.credits.get(winId) ?? 0;
      this.credits.set(winId, Math.max(0, curCoins - winData.amount));

      const winner = this.room.players.get(winId);
      const ptsDelta = (this.currentItem?.value || 0) * mult;
      if (winner) {
        winner.score = Math.max(0, (winner.score || 0) + ptsDelta);
        winner.lastRoundGain = ptsDelta;
      }

      // Clever Spy bluff bonus: awarded if active Spy placed a sealed bid and baited a rival into buying a Trap
      const spy = this.room.players.get(this.spySocketId);
      const isRivalVictim = !(this.getPlayMode() === 'TEAMS' && spy?.team && spy.team === winner?.team);
      if (this.currentItem?.isTrap && spy && this.spySocketId !== winId && isRivalVictim && this.bids.has(this.spySocketId)) {
        const spyBonus = 250 * mult;
        spy.score = (spy.score || 0) + spyBonus;
        spy.lastRoundGain = spyBonus;
      }

      this.aiCommentary = this.currentItem?.isTrap
        ? `¡BOOM! ${winner?.name || 'Alguien'} pagó $${winData.amount} por "${this.currentItem.name}" y perdió ${Math.abs(ptsDelta)} PTS.`
        : `¡Vendido a ${winner?.name || 'Alguien'} por $${winData.amount}! Se lleva ${ptsDelta} PTS limpios.`;
    } else {
      this.aiCommentary = `¡Lote desierto! Nadie pujó por "${this.currentItem?.name}" (${this.currentItem?.value >= 0 ? `+${this.currentItem?.value}` : this.currentItem?.value} PTS).`;
    }

    // On Final Round, convert leftover coins ONLY for players who actually participated in >= 1 auction
    if (this.currentRound === this.totalRounds) {
      for (const p of this.room.players.values()) {
        if ((this.positiveBidCount.get(p.id) || 0) === 0) continue;
        const left = this.credits.get(p.id) || 0;
        const cashOut = Math.floor(left * 0.25);
        if (cashOut > 0) {
          p.score = (p.score || 0) + cashOut;
          p.lastRoundGain = (p.lastRoundGain || 0) + cashOut;
        }
      }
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

  handlePlayerDisconnect(_socketId) {
    const active = this.getConnectedPlayers();
    if (this.phase === 'BIDDING' && active.length > 0 && active.every(p => this.bids.has(p.id))) {
      this.scheduleTimeout(350, () => {
        if (this.phase === 'BIDDING') this.resolveAuction();
      });
    }
  }

  skipTimer() {
    this.clearCountdown();
    if (this.phase === 'HOW_TO_PLAY') this.startRound();
    else if (this.phase === 'PREVIEW') this.startBiddingPhase();
    else if (this.phase === 'BIDDING') this.resolveAuction();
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
    if (this.spySocketId === oldId) this.spySocketId = newId;
    if (this.winnerId === oldId) this.winnerId = newId;
    for (const m of [this.credits, this.bids, this.positiveBidCount]) {
      if (m.has(oldId)) {
        m.set(newId, m.get(oldId));
        m.delete(oldId);
      }
    }
  }

  getPublicState() {
    const isReveal = ['REVEAL', 'RESULTS', 'PODIUM'].includes(this.phase);
    const leaderboard = this.buildLeaderboard(p => ({
      credits: this.credits.get(p.id) ?? 0,
      hasBid: this.bids.has(p.id),
      bidAmount: isReveal ? (this.bids.get(p.id)?.amount ?? 0) : null,
      isWinnerOfLot: isReveal && p.id === this.winnerId
    }));

    const spyPlayer = this.room.players.get(this.spySocketId);
    const tut = getTutorial('subasta-caotica');
    return {
      gameId: this.id,
      gameTitle: this.title,
      phase: this.phase,
      playMode: this.getPlayMode(),
      teamStandings: this.getTeamStandings(),
      tutorial: this.phase === 'HOW_TO_PLAY' ? tut : null,
      howToPlay: tut,
      cta: getMobileCTA('subasta-caotica', this.phase, {}),
      currentRound: this.currentRound,
      totalRounds: this.totalRounds,
      isDoublePoints: this.currentRound === this.totalRounds,
      timer: this.timer,
      spyName: isReveal ? (spyPlayer?.name || 'Espía') : null,
      item: {
        name: this.currentItem?.name,
        emoji: this.currentItem?.emoji || '💼',
        publicRange: this.currentItem?.publicRange || '-300 a +900 PTS',
        value: isReveal ? this.currentItem?.value : null,
        isTrap: isReveal ? Boolean(this.currentItem?.isTrap) : null
      },
      winnerId: isReveal ? this.winnerId : null,
      winningBid: isReveal ? this.winningBid : 0,
      aiCommentary: this.aiCommentary,
      leaderboard,
      podium: this.phase === 'PODIUM' ? leaderboard.slice(0, 3) : null
    };
  }

  getPrivateState(socketId) {
    const isSpy = socketId === this.spySocketId;
    const isReveal = ['REVEAL', 'RESULTS', 'PODIUM'].includes(this.phase);
    const myBid = this.bids.get(socketId)?.amount ?? null;
    const myCredits = this.credits.get(socketId) ?? 0;

    return {
      gameId: this.id,
      gameTitle: this.title,
      phase: this.phase,
      currentRound: this.currentRound,
      totalRounds: this.totalRounds,
      timer: this.timer,
      credits: myCredits,
      isSpy,
      spyClue: isSpy ? this.currentItem?.spyClue : null,
      itemName: this.currentItem?.name,
      itemEmoji: this.currentItem?.emoji || '💼',
      publicRange: this.currentItem?.publicRange,
      revealedValue: isReveal ? this.currentItem?.value : null,
      hasBid: this.bids.has(socketId),
      myBid,
      isWinnerOfLot: isReveal && socketId === this.winnerId,
      cta: getMobileCTA('subasta-caotica', this.phase, { isSpy, hasBid: this.bids.has(socketId) }),
      ...this.computeRankMeta(socketId)
    };
  }
}
