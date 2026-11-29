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
    this.winnerId = null;
    this.winningBid = 0;
    this.aiCommentary = null;
  }

  start() {
    this.room.status = 'IN_GAME';
    this.currentRound = 1;
    this.usedItemKeys.clear();
    this.credits.clear();
    this.resetAllScores();
    const db = loadContent('subasta-caotica');
    const startCoins = db.startingCredits || 1000;
    for (const p of this.room.players.values()) {
      this.credits.set(p.id, startCoins);
    }
    this.startHowToPlayPhase(() => this.startRound(), 12);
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

    const [picked] = drawUnusedItems(pool, this.usedItemKeys, 1, item => item.name);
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
    this.timer = 6;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.startBiddingPhase());
  }

  startBiddingPhase() {
    this.clearCountdown();
    this.phase = 'BIDDING';
    this.timer = 18;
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

    this.bids.set(socketId, { amount, timestamp: Date.now() });
    this.notifyStateChange();

    const activePlayers = this.getConnectedPlayers();
    if (this.bids.size >= activePlayers.length) {
      this.scheduleTimeout(450, () => {
        if (this.phase === 'BIDDING') this.resolveAuction();
      });
    }
    return { success: true, amount };
  }

  resolveAuction() {
    this.clearCountdown();
    this.phase = 'REVEAL';
    this.timer = 11;

    const mult = this.currentRound === this.totalRounds ? 2 : 1;
    const validBids = Array.from(this.bids.entries())
      .filter(([, b]) => b.amount > 0)
      .sort((a, b) => (b[1].amount - a[1].amount) || (a[1].timestamp - b[1].timestamp));

    if (validBids.length > 0) {
      const [winId, winData] = validBids[0];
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

      // Clever Spy bluff bonus: if Spy didn't buy a Trap and baited someone else into buying it!
      if (this.currentItem?.isTrap && this.spySocketId && this.spySocketId !== winId) {
        const spy = this.room.players.get(this.spySocketId);
        if (spy) {
          const spyBonus = 200 * mult;
          spy.score = (spy.score || 0) + spyBonus;
          spy.lastRoundGain = spyBonus;
        }
      }

      this.aiCommentary = this.currentItem?.isTrap
        ? `¡BOOM! ${winner?.name || 'Alguien'} pagó $${winData.amount} por "${this.currentItem.name}" y perdió ${Math.abs(ptsDelta)} PTS.`
        : `¡Vendido a ${winner?.name || 'Alguien'} por $${winData.amount}! Se lleva ${ptsDelta} PTS limpios.`;
    } else {
      if (this.currentItem?.isTrap && this.spySocketId) {
        const spy = this.room.players.get(this.spySocketId);
        if (spy) {
          spy.score = (spy.score || 0) + 150;
          spy.lastRoundGain = 150;
        }
      }
      this.aiCommentary = `¡Nadie pujó! El lote "${this.currentItem?.name}" escondía ${this.currentItem?.value >= 0 ? `+${this.currentItem?.value}` : this.currentItem?.value} PTS.`;
    }

    // On Final Round, unspent coins convert into bonus vault points (25% rate)
    if (this.currentRound === this.totalRounds) {
      for (const p of this.room.players.values()) {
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
    if (this.credits.has(oldId)) {
      this.credits.set(newId, this.credits.get(oldId));
      this.credits.delete(oldId);
    }
    if (this.bids.has(oldId)) {
      this.bids.set(newId, this.bids.get(oldId));
      this.bids.delete(oldId);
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
      spyName: spyPlayer?.name || 'Espía',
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
