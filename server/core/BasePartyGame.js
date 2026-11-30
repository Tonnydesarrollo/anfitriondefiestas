/**
 * OpenGame BasePartyGame
 * Shared Finite State Machine, timer lifecycle, matchToken cancellation guard,
 * player reconnection and leaderboard tie resolution for all 7 games.
 */

import { getTutorial, calculateDynamicRounds } from '../rules/gameRulesConfig.js';

export class BasePartyGame {
  constructor(id, title, room, onStateChange = null, onTimerTick = null, customRounds = null) {
    this.id = id;
    this.title = title;
    this.room = room;
    this.onStateChange = onStateChange;
    this.onTimerTick = onTimerTick;

    const count = Math.max(2, room.players.size || 2);
    const dynamicPacing = calculateDynamicRounds(id, count);
    this.totalRounds = customRounds || dynamicPacing.rounds;

    this.currentRound = 1;
    this.phase = 'HOW_TO_PLAY';
    this.timer = 0;

    // Lifecycle & async cancellation guards
    this.timerInterval = null;
    this.pendingTimeouts = new Set();
    this.matchToken = 1;
    this.destroyed = false;
  }

  getConnectedPlayers() {
    return Array.from(this.room.players.values()).filter(p => p.connected);
  }

  getPlayMode() {
    return this.room?.playMode || 'FFA';
  }

  getTeamPlayers(teamId) {
    return this.getConnectedPlayers().filter(p => (p.team || 'red') === teamId);
  }

  getRoomContentHistory() {
    if (!this.room) return null;
    if (!this.room._usedContentHistory) this.room._usedContentHistory = new Map();
    if (!this.room._usedContentHistory.has(this.id)) {
      this.room._usedContentHistory.set(this.id, new Set());
    }
    return this.room._usedContentHistory.get(this.id);
  }

  getTeamStandings() {
    if (this.getPlayMode() !== 'TEAMS') return null;
    const teams = {
      red: { id: 'red', name: 'Equipo Rojo', emoji: '🔴', color: '#E63946', rawScore: 0, score: 0, roundDelta: 0, members: [] },
      blue: { id: 'blue', name: 'Equipo Azul', emoji: '🔵', color: '#2563EB', rawScore: 0, score: 0, roundDelta: 0, members: [] }
    };
    for (const p of this.room.players.values()) {
      const tid = p.team === 'blue' ? 'blue' : 'red';
      teams[tid].rawScore += (p.score || 0);
      teams[tid].roundDelta += (p.lastRoundGain || 0);
      teams[tid].members.push({ id: p.id, name: p.name, avatar: p.avatar, score: p.score || 0, connected: p.connected });
    }
    // Average per member prevents raw-sum bias in uneven teams (e.g. 3 vs 2)!
    for (const t of [teams.red, teams.blue]) {
      const cnt = Math.max(1, t.members.length);
      t.score = Math.round(t.rawScore / cnt);
      t.roundDelta = Math.round(t.roundDelta / cnt);
    }
    return [teams.red, teams.blue].sort((a, b) => b.score - a.score);
  }

  resetAllScores() {
    for (const p of this.room.players.values()) {
      p.score = 0;
      p.lastRoundGain = 0;
    }
  }

  resetRoundGains() {
    for (const p of this.room.players.values()) {
      p.lastRoundGain = 0;
    }
  }

  /**
   * Starts a 1s countdown interval safely, clearing any previous timer.
   */
  startCountdown(seconds, onComplete) {
    this.clearCountdown();
    if (this.destroyed) return;
    const token = this.matchToken;
    this.timer = Math.max(0, Math.round(seconds));
    this.notifyTimerTick();

    this.timerInterval = setInterval(() => {
      if (this.destroyed || token !== this.matchToken) {
        this.clearCountdown();
        return;
      }
      this.timer--;
      this.notifyTimerTick();
      if (this.timer <= 0) {
        this.clearCountdown();
        if (!this.destroyed && token === this.matchToken && typeof onComplete === 'function') {
          onComplete();
        }
      }
    }, 1000);
  }

  /**
   * Tracked setTimeout that automatically cancels on destroy/restartToLobby.
   */
  scheduleTimeout(ms, fn) {
    if (this.destroyed) return null;
    const token = this.matchToken;
    const handle = setTimeout(() => {
      this.pendingTimeouts.delete(handle);
      if (this.destroyed || token !== this.matchToken) return;
      fn();
    }, ms);
    this.pendingTimeouts.add(handle);
    return handle;
  }

  clearCountdown() {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
    for (const h of this.pendingTimeouts) {
      clearTimeout(h);
    }
    this.pendingTimeouts.clear();
  }

  destroy() {
    this.destroyed = true;
    this.matchToken++;
    this.clearCountdown();
  }

  restartToLobby() {
    this.matchToken++;
    this.clearCountdown();
    this.room.status = 'LOBBY';
    this.room.currentGame = null;
    this.resetAllScores();
    this.notifyStateChange();
  }

  notifyStateChange() {
    if (this.destroyed) return;
    if (typeof this.onStateChange === 'function') {
      this.onStateChange(this.room.code);
    } else if (typeof this.room.syncState === 'function') {
      this.room.syncState();
    }
  }

  notifyTimerTick() {
    if (this.destroyed) return;
    if (typeof this.onTimerTick === 'function') {
      this.onTimerTick(this.room.code, this.timer);
    } else if (typeof this.room.io?.to === 'function') {
      this.room.io.to(this.room.code).emit('host:timer_tick', { timer: this.timer });
    }
  }

  getTutorialPackage() {
    return getTutorial(this.id) || null;
  }

  buildLeaderboard(enrichFn = null) {
    return Array.from(this.room.players.values())
      .map(p => {
        const base = {
          id: p.id,
          name: p.name,
          avatar: p.avatar,
          team: p.team || 'red',
          score: p.score || 0,
          roundDelta: p.lastRoundGain || 0,
          connected: p.connected
        };
        return enrichFn ? { ...base, ...enrichFn(p) } : base;
      })
      .sort((a, b) => b.score - a.score);
  }

  computeRankMeta(socketId) {
    const player = this.room.players.get(socketId) || {};
    const sorted = Array.from(this.room.players.values()).sort((a, b) => (b.score || 0) - (a.score || 0));
    const myScore = player.score || 0;
    const topScore = sorted[0]?.score || 0;
    const myRank = sorted.findIndex(p => (p.score || 0) === myScore) + 1;
    const isTieForFirst = sorted.length > 1 && sorted[0].score === sorted[1].score;
    const isCoChampion = isTieForFirst && myScore === topScore;
    return {
      team: player.team || 'red',
      playMode: this.getPlayMode(),
      teamStandings: this.getTeamStandings(),
      totalScore: myScore,
      roundDelta: player.lastRoundGain || 0,
      rank: isCoChampion ? 1 : myRank,
      isWinner: myRank === 1 && !isTieForFirst && topScore > 0,
      isCoChampion,
      isTie: isTieForFirst
    };
  }

  /**
   * Default reconnect migrates score & notifies; subclasses override migratePlayerMaps(oldId, newId).
   */
  handlePlayerReconnect(oldSocketId, newSocketId) {
    if (typeof this.migratePlayerMaps === 'function') {
      this.migratePlayerMaps(oldSocketId, newSocketId);
    }
    this.notifyStateChange();
  }

  startHowToPlayPhase(onComplete, fallbackSeconds = 12) {
    this.clearCountdown();
    this.phase = 'HOW_TO_PLAY';
    const tut = this.getTutorialPackage();
    this.timer = tut ? tut.durationSeconds : fallbackSeconds;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => {
      if (typeof onComplete === 'function') onComplete();
    });
  }

  showPodium() {
    this.clearCountdown();
    this.phase = 'PODIUM';
    this.timer = 0;
    this.room.status = 'FINISHED';
    this.notifyStateChange();
  }
}
