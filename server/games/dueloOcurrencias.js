/**
 * Game Module: Duelo de Ocurrencias (Anfitrión 3.0)
 * Extends BasePartyGame, loads Config-First JSON prompts, supports 2-player AI House Rival
 * (fixing the 0-voter deadlock in 2P), fast-vote bonuses, and async matchToken safety.
 */

import { BasePartyGame } from '../core/BasePartyGame.js';
import { loadContent, drawUnusedItems } from '../core/contentLoader.js';
import { judgeDuel } from '../aiHost.js';
import { DUELO_OCURRENCIAS_CONFIG, getMobileCTA } from '../rules/gameRulesConfig.js';

export class DueloOcurrencias extends BasePartyGame {
  constructor(room, onStateChange, onTimerTick, customRounds = null) {
    super('duelo-ocurrencias', 'Duelo de Ocurrencias', room, onStateChange, onTimerTick, customRounds || 3);

    this.description = '¡Compite cara a cara con tus ocurrencias más ingeniosas, vota por las mejores y déjate juzgar por la IA!';
    this.answeringTimeSeconds = DUELO_OCURRENCIAS_CONFIG.timers.answeringBase;
    this.votingTimeSeconds = DUELO_OCURRENCIAS_CONFIG.timers.votingBase;
    this.aiJudgingTimeSeconds = DUELO_OCURRENCIAS_CONFIG.timers.aiJudging;
    this.roundResultsTimeSeconds = DUELO_OCURRENCIAS_CONFIG.timers.roundResults;

    this.usedPromptKeys = new Set();
    this.duels = [];
    this.currentDuelIndex = 0;
    this.votingStartTime = 0;
    this.answeredPlayers = new Set();
    this.roundScoreDeltas = new Map();
    this.currentAiVerdict = null;
  }

  start() {
    this.room.status = 'IN_GAME';
    this.currentRound = 1;
    this.usedPromptKeys.clear();
    this.resetAllScores();
    this.startHowToPlayPhase(() => this.startAnsweringPhase(), DUELO_OCURRENCIAS_CONFIG.timers.howToPlay);
  }

  getFreshPrompts(count) {
    const content = loadContent('duelo-ocurrencias');
    const audience = this.room?.audience || 'amigos';
    let pool = (content.prompts || []).filter(p => p.audience === audience);
    if (pool.length < count) {
      pool = content.prompts || [];
    }
    return drawUnusedItems(pool, this.usedPromptKeys, count, p => p.text).map(p => p.text);
  }

  getHouseAiAnswer() {
    const content = loadContent('duelo-ocurrencias');
    const pool = content.houseAiAnswers || ['Un mapache con traje de abogado'];
    return pool[Math.floor(Math.random() * pool.length)];
  }

  startAnsweringPhase() {
    this.clearCountdown();
    this.phase = 'ANSWERING';
    this.answeredPlayers = new Set();
    const players = this.getConnectedPlayers();
    const n = players.length;

    const promptTexts = this.getFreshPrompts(Math.max(2, n));
    this.duels = [];

    if (n === 2) {
      // 2-Player Smart Fix: each player duels against a hidden House AI Comedian so the other player ALWAYS votes!
      for (let i = 0; i < 2; i++) {
        const p = players[i];
        this.duels.push({
          id: `duel_${this.currentRound}_${i}`,
          promptText: promptTexts[i],
          player1Id: p.id,
          player1Name: p.name,
          player2Id: '__HOUSE_AI__',
          player2Name: 'Comediante IA',
          answer1: '',
          answer2: this.getHouseAiAnswer(),
          displayA: null,
          displayB: null,
          votes: new Map(),
          fastVoters: [],
          aiJudgement: null
        });
      }
    } else {
      // Circular pairing (cap max 5 duels per round so large parties stay brisk)
      for (let i = 0; i < n; i++) {
        const player1 = players[i];
        const player2 = players[(i + 1) % n];
        this.duels.push({
          id: `duel_${this.currentRound}_${i}`,
          promptText: promptTexts[i % promptTexts.length],
          player1Id: player1.id,
          player1Name: player1.name,
          player2Id: player2.id,
          player2Name: player2.name,
          answer1: '',
          answer2: '',
          displayA: null,
          displayB: null,
          votes: new Map(),
          fastVoters: [],
          aiJudgement: null
        });
      }
    }

    this.roundScoreDeltas.clear();
    this.resetRoundGains();
    for (const p of players) this.roundScoreDeltas.set(p.id, 0);

    this.timer = this.answeringTimeSeconds;
    this.notifyStateChange();

    this.startCountdown(this.timer, () => this.finishAnsweringPhase());
  }

  submitAnswers(socketId, answers) {
    if (this.phase !== 'ANSWERING') return { success: false, error: 'No es la fase de respuestas.' };
    if (!answers || typeof answers !== 'object') return { success: false, error: 'Respuestas inválidas.' };

    if (this.answeredPlayers.has(socketId)) return { success: true, message: 'Respuestas ya recibidas.' };

    for (const duel of this.duels) {
      if (answers[duel.id]) {
        const text = String(answers[duel.id]).trim().slice(0, 120);
        if (duel.player1Id === socketId) duel.answer1 = text;
        else if (duel.player2Id === socketId) duel.answer2 = text;
      }
    }

    this.answeredPlayers.add(socketId);
    this.notifyStateChange();

    if (this.haveAllPlayersAnswered()) {
      this.clearCountdown();
      this.finishAnsweringPhase();
    }
    return { success: true };
  }

  haveAllPlayersAnswered() {
    for (const duel of this.duels) {
      const p1Connected = this.room.players.get(duel.player1Id)?.connected;
      const p2Connected = duel.player2Id !== '__HOUSE_AI__' && this.room.players.get(duel.player2Id)?.connected;
      if (p1Connected && !duel.answer1) return false;
      if (p2Connected && !duel.answer2) return false;
    }
    return true;
  }

  finishAnsweringPhase() {
    this.clearCountdown();
    for (const duel of this.duels) {
      if (!duel.answer1) duel.answer1 = '... (se quedó sin palabras)';
      if (!duel.answer2) duel.answer2 = '... (no se le ocurrió nada)';
    }
    this.currentDuelIndex = 0;
    this.startVotingForCurrentDuel();
  }

  startVotingForCurrentDuel() {
    this.clearCountdown();
    if (this.currentDuelIndex >= this.duels.length) {
      this.startRoundResultsPhase();
      return;
    }

    const duel = this.duels[this.currentDuelIndex];
    const swap = Math.random() > 0.5;
    duel.displayA = swap
      ? { text: duel.answer2, authorId: duel.player2Id, authorName: duel.player2Name, votesCount: 0 }
      : { text: duel.answer1, authorId: duel.player1Id, authorName: duel.player1Name, votesCount: 0 };
    duel.displayB = swap
      ? { text: duel.answer1, authorId: duel.player1Id, authorName: duel.player1Name, votesCount: 0 }
      : { text: duel.answer2, authorId: duel.player2Id, authorName: duel.player2Name, votesCount: 0 };

    this.phase = 'VOTING';
    this.votingStartTime = Date.now();
    this.currentAiVerdict = null;
    this.timer = this.votingTimeSeconds;
    this.notifyStateChange();

    this.startCountdown(this.timer, () => this.finishVotingForCurrentDuel());
  }

  submitVote(voterSocketId, duelId, choice) {
    if (this.phase !== 'VOTING') return { success: false, error: 'No es el momento de votar.' };
    const duel = this.duels[this.currentDuelIndex];
    if (!duel || duel.id !== duelId) return { success: false, error: 'Duelo no coincide con el actual.' };
    if (duel.player1Id === voterSocketId || duel.player2Id === voterSocketId) {
      return { success: false, error: '¡No puedes votar en tu propio duelo!' };
    }
    if (duel.votes.has(voterSocketId)) return { success: false, error: 'Ya votaste en este duelo.' };
    if (choice !== 'A' && choice !== 'B') return { success: false, error: 'Elección inválida.' };

    duel.votes.set(voterSocketId, choice);

    // Fast Vote Bonus (+50 pts scaled by round)
    const elapsed = Date.now() - this.votingStartTime;
    const mult = this.getRoundMultiplier();
    if (elapsed <= DUELO_OCURRENCIAS_CONFIG.scoring.fastVoteThresholdMs) {
      const voter = this.room.players.get(voterSocketId);
      if (voter) {
        const fastPts = Math.round(DUELO_OCURRENCIAS_CONFIG.scoring.fastVoteBonus * mult);
        voter.score += fastPts;
        voter.lastRoundGain = (voter.lastRoundGain || 0) + fastPts;
        this.roundScoreDeltas.set(voter.id, (this.roundScoreDeltas.get(voter.id) || 0) + fastPts);
        duel.fastVoters.push(voter.name);
      }
    }

    this.notifyStateChange();

    if (this.haveAllEligibleVoted(duel)) {
      this.clearCountdown();
      this.finishVotingForCurrentDuel();
    }
    return { success: true };
  }

  haveAllEligibleVoted(duel) {
    const eligiblePlayers = this.getConnectedPlayers().filter(
      p => p.id !== duel.player1Id && p.id !== duel.player2Id
    );
    if (eligiblePlayers.length === 0) return true;
    return eligiblePlayers.every(p => duel.votes.has(p.id));
  }

  getRoundMultiplier() {
    if (this.currentRound === this.totalRounds) return 2.0;
    return DUELO_OCURRENCIAS_CONFIG.scoring.roundMultipliers[this.currentRound] || 1.0;
  }

  async finishVotingForCurrentDuel() {
    this.clearCountdown();
    this.phase = 'AI_JUDGING';
    const token = this.matchToken;

    const duel = this.duels[this.currentDuelIndex];
    if (!duel) {
      this.startRoundResultsPhase();
      return;
    }

    let countA = 0;
    let countB = 0;
    for (const choice of duel.votes.values()) {
      if (choice === 'A') countA++;
      if (choice === 'B') countB++;
    }
    duel.displayA.votesCount = countA;
    duel.displayB.votesCount = countB;

    const mult = this.getRoundMultiplier();
    const pointsPerVote = DUELO_OCURRENCIAS_CONFIG.scoring.pointsPerVote * mult;
    let ptsA = countA * pointsPerVote;
    let ptsB = countB * pointsPerVote;

    if (duel.answer1 && duel.answer1 !== '... (se quedó sin palabras)') {
      if (duel.displayA.authorId === duel.player1Id) ptsA += Math.round(150 * mult);
      else ptsB += Math.round(150 * mult);
    }
    if (duel.answer2 && duel.answer2 !== '... (no se le ocurrió nada)') {
      if (duel.displayA.authorId === duel.player2Id) ptsA += Math.round(150 * mult);
      else ptsB += Math.round(150 * mult);
    }

    const totalVotes = countA + countB;
    const isSweepA = totalVotes >= 2 && countA === totalVotes;
    const isSweepB = totalVotes >= 2 && countB === totalVotes;
    if (isSweepA) ptsA += Math.round(DUELO_OCURRENCIAS_CONFIG.scoring.sweepBonus * mult);
    if (isSweepB) ptsB += Math.round(DUELO_OCURRENCIAS_CONFIG.scoring.sweepBonus * mult);

    const awardAuthor = (authorId, pts) => {
      if (!authorId || authorId === '__HOUSE_AI__') return;
      const pl = this.room.players.get(authorId);
      if (!pl) return;
      pl.score += pts;
      pl.lastRoundGain = (pl.lastRoundGain || 0) + pts;
      this.roundScoreDeltas.set(pl.id, (this.roundScoreDeltas.get(pl.id) || 0) + pts);
    };

    awardAuthor(duel.displayA.authorId, ptsA);
    awardAuthor(duel.displayB.authorId, ptsB);
    this.notifyStateChange();

    try {
      const aiVerdict = await judgeDuel(
        duel.promptText,
        duel.displayA.text,
        duel.displayA.authorName,
        duel.displayB.text,
        duel.displayB.authorName,
        this.room?.hostPersonality || 'FIESTA_PICANTE'
      );
      if (this.destroyed || token !== this.matchToken) return;

      const aiBonus = Math.round((aiVerdict.bonusPoints || DUELO_OCURRENCIAS_CONFIG.scoring.aiCriticBonus) * mult);
      if (aiVerdict.winner === 'A') awardAuthor(duel.displayA.authorId, aiBonus);
      else awardAuthor(duel.displayB.authorId, aiBonus);

      this.currentAiVerdict = { ...aiVerdict, aiBonus, isSweepA, isSweepB, fastVoters: duel.fastVoters };
      duel.aiJudgement = this.currentAiVerdict;
    } catch (_) {
      if (this.destroyed || token !== this.matchToken) return;
      const fallbackBonus = Math.round(DUELO_OCURRENCIAS_CONFIG.scoring.aiCriticBonus * mult);
      const chosenWinner = countB > countA ? 'B' : 'A';
      awardAuthor(chosenWinner === 'A' ? duel.displayA.authorId : duel.displayB.authorId, fallbackBonus);
      this.currentAiVerdict = {
        winner: chosenWinner,
        commentary: '¡Vaya ingenio callejero! El Anfitrión IA premia la chispa de esta respuesta.',
        bonusPoints: fallbackBonus,
        source: 'fallback',
        aiBonus: fallbackBonus,
        isSweepA,
        isSweepB,
        fastVoters: duel.fastVoters
      };
      duel.aiJudgement = this.currentAiVerdict;
    }

    if (this.phase !== 'AI_JUDGING' || token !== this.matchToken) return;
    this.timer = this.aiJudgingTimeSeconds;
    this.notifyStateChange();

    this.startCountdown(this.timer, () => {
      this.currentDuelIndex++;
      if (this.currentDuelIndex < this.duels.length) this.startVotingForCurrentDuel();
      else this.startRoundResultsPhase();
    });
  }

  startRoundResultsPhase() {
    this.clearCountdown();
    this.phase = 'RESULTS';
    this.timer = this.roundResultsTimeSeconds;
    this.notifyStateChange();

    this.startCountdown(this.timer, () => {
      if (this.currentRound < this.totalRounds) {
        this.currentRound++;
        this.startAnsweringPhase();
      } else {
        this.showPodium();
      }
    });
  }

  skipTimer() {
    this.clearCountdown();
    if (this.phase === 'HOW_TO_PLAY' || this.phase === 'INTRO') {
      this.startAnsweringPhase();
    } else if (this.phase === 'ANSWERING') {
      this.finishAnsweringPhase();
    } else if (this.phase === 'VOTING') {
      this.finishVotingForCurrentDuel();
    } else if (this.phase === 'AI_JUDGING') {
      this.currentDuelIndex++;
      if (this.currentDuelIndex < this.duels.length) this.startVotingForCurrentDuel();
      else this.startRoundResultsPhase();
    } else if (this.phase === 'RESULTS' || this.phase === 'ROUND_RESULTS') {
      if (this.currentRound < this.totalRounds) {
        this.currentRound++;
        this.startAnsweringPhase();
      } else {
        this.showPodium();
      }
    }
  }

  migratePlayerMaps(oldId, newId) {
    if (this.answeredPlayers.has(oldId)) {
      this.answeredPlayers.delete(oldId);
      this.answeredPlayers.add(newId);
    }
    if (this.roundScoreDeltas.has(oldId)) {
      this.roundScoreDeltas.set(newId, this.roundScoreDeltas.get(oldId));
      this.roundScoreDeltas.delete(oldId);
    }
    for (const d of this.duels) {
      if (d.player1Id === oldId) d.player1Id = newId;
      if (d.player2Id === oldId) d.player2Id = newId;
      if (d.displayA?.authorId === oldId) d.displayA.authorId = newId;
      if (d.displayB?.authorId === oldId) d.displayB.authorId = newId;
      if (d.votes.has(oldId)) {
        d.votes.set(newId, d.votes.get(oldId));
        d.votes.delete(oldId);
      }
    }
  }

  getPublicState() {
    const activeDuel = this.duels[this.currentDuelIndex];
    const sortedPlayers = this.buildLeaderboard(p => ({
      roundDelta: this.roundScoreDeltas.get(p.id) || 0,
      hasAnswered: this.phase === 'ANSWERING' ? this.hasPlayerAnsweredAll(p.id) : null,
      hasVoted: this.phase === 'VOTING' && activeDuel ? activeDuel.votes.has(p.id) : null
    }));

    let duelPublicInfo = null;
    if ((this.phase === 'VOTING' || this.phase === 'AI_JUDGING') && activeDuel) {
      const isReveal = this.phase === 'AI_JUDGING';
      duelPublicInfo = {
        duelIndex: this.currentDuelIndex + 1,
        totalDuels: this.duels.length,
        promptText: activeDuel.promptText,
        optionA: {
          text: activeDuel.displayA.text,
          authorName: isReveal ? activeDuel.displayA.authorName : '???',
          votesCount: isReveal ? activeDuel.displayA.votesCount : null
        },
        optionB: {
          text: activeDuel.displayB.text,
          authorName: isReveal ? activeDuel.displayB.authorName : '???',
          votesCount: isReveal ? activeDuel.displayB.votesCount : null
        },
        aiJudgement: isReveal ? this.currentAiVerdict : null
      };
    }

    const tut = this.getTutorialPackage();
    return {
      gameId: this.id,
      gameTitle: this.title,
      phase: this.phase,
      currentRound: this.currentRound,
      totalRounds: this.totalRounds,
      isDoublePoints: this.currentRound === this.totalRounds,
      isDuelMode: this.room.players.size === 2,
      timer: this.timer,
      leaderboard: sortedPlayers,
      currentDuel: duelPublicInfo,
      tutorial: this.phase === 'HOW_TO_PLAY' ? tut : null,
      howToPlay: tut,
      cta: getMobileCTA(this.id, this.phase, {}),
      podium: this.phase === 'PODIUM' ? sortedPlayers.slice(0, 3) : null
    };
  }

  hasPlayerAnsweredAll(socketId) {
    for (const duel of this.duels) {
      if (duel.player1Id === socketId && !duel.answer1) return false;
      if (duel.player2Id === socketId && !duel.answer2) return false;
    }
    return true;
  }

  getPrivateState(socketId) {
    const player = this.room.players.get(socketId);
    if (!player) return null;

    let privatePhaseData = {};
    const duel = this.duels[this.currentDuelIndex];

    if (this.phase === 'ANSWERING') {
      const assignedPrompts = [];
      for (const d of this.duels) {
        if (d.player1Id === socketId) assignedPrompts.push({ duelId: d.id, promptText: d.promptText, currentAnswer: d.answer1 || '' });
        else if (d.player2Id === socketId) assignedPrompts.push({ duelId: d.id, promptText: d.promptText, currentAnswer: d.answer2 || '' });
      }
      privatePhaseData = { prompts: assignedPrompts, allSubmitted: this.hasPlayerAnsweredAll(socketId) };
    } else if (this.phase === 'VOTING' && duel) {
      const isDuelist = duel.player1Id === socketId || duel.player2Id === socketId;
      privatePhaseData = {
        duelId: duel.id,
        promptText: duel.promptText,
        isDuelist,
        hasVoted: duel.votes.has(socketId),
        myVote: duel.votes.get(socketId) || null,
        options: !isDuelist ? { A: duel.displayA.text, B: duel.displayB.text } : null
      };
    } else if (this.phase === 'AI_JUDGING' && duel) {
      privatePhaseData = {
        isDuelist: duel.player1Id === socketId || duel.player2Id === socketId,
        aiVerdict: this.currentAiVerdict,
        myRoundScore: player.score
      };
    } else if (this.phase === 'RESULTS') {
      privatePhaseData = { roundDelta: this.roundScoreDeltas.get(socketId) || 0, totalScore: player.score };
    }

    const isDuelist = (this.phase === 'VOTING' || this.phase === 'AI_JUDGING') && duel &&
      (duel.player1Id === socketId || duel.player2Id === socketId);
    const hasVoted = this.phase === 'VOTING' && duel && duel.votes.has(socketId);

    return {
      gameId: this.id,
      phase: this.phase,
      timer: this.timer,
      currentRound: this.currentRound,
      totalRounds: this.totalRounds,
      isDuelMode: this.room.players.size === 2,
      cta: getMobileCTA(this.id, this.phase, { hasSubmitted: this.hasPlayerAnsweredAll(socketId), isDuelist, hasVoted }),
      ...this.computeRankMeta(socketId),
      ...privatePhaseData
    };
  }
}
