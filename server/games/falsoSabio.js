/**
 * Game Module: Falso Sabio (Anfitrión 3.0)
 * Extends BasePartyGame, Config-First JSON facts, random non-repeating draw,
 * anti-truth/anti-duplicate lie guard, self-vote block, humor likes, and RESULTS phase parity.
 */

import { BasePartyGame } from '../core/BasePartyGame.js';
import { loadContent, drawUnusedItems } from '../core/contentLoader.js';
import { normalizeSpanish, spanishSimilarity } from '../core/contracts.js';
import { getTutorial, getMobileCTA } from '../rules/gameRulesConfig.js';

export class FalsoSabio extends BasePartyGame {
  constructor(room, onStateChange, onTimerTick, customRounds = null) {
    super('falso-sabio', 'Falso Sabio', room, onStateChange, onTimerTick, customRounds || 4);

    this.usedQuestionKeys = new Set();
    this.currentQuestion = null;
    this.playerLies = new Map();
    this.playerVotes = new Map();
    this.playerLikes = new Map(); // voterSocketId -> likedText
    this.truthSpotters = new Set();
    this.mixedOptions = [];
    this.playerRoundDeltas = new Map();
    this.aiCommentary = null;
  }

  start() {
    this.room.status = 'IN_GAME';
    this.currentRound = 1;
    this.usedQuestionKeys.clear();
    this.resetAllScores();
    this.startHowToPlayPhase(() => this.startRound(), 9);
  }

  startRound() {
    this.clearCountdown();
    this.phase = 'LIE_WRITING';
    this.playerLies.clear();
    this.playerVotes.clear();
    this.playerLikes.clear();
    this.truthSpotters.clear();
    this.mixedOptions = [];
    this.aiCommentary = null;
    this.playerRoundDeltas.clear();
    this.resetRoundGains();

    for (const p of this.room.players.values()) this.playerRoundDeltas.set(p.id, 0);

    const content = loadContent('falso-sabio');
    const [picked] = drawUnusedItems(content.questions || [], this.usedQuestionKeys, 1, q => q.fact, this.getRoomContentHistory(), this.id);
    this.currentQuestion = picked;

    this.timer = 45;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.finishLieWriting());
  }

  submitLie(socketId, lieText) {
    if (this.phase !== 'LIE_WRITING') return { success: false, error: 'No es momento de escribir faroles.' };
    const cleanLie = String(lieText || '').trim().slice(0, 70);
    if (cleanLie.length < 3 || !/[A-ZÁÉÍÓÚÜÑ0-9]/i.test(cleanLie)) {
      return { success: false, error: 'Escribe una mentira más convincente (mínimo 3 caracteres).' };
    }

    // 1. Guard against writing or embedding the actual truth!
    const normLie = normalizeSpanish(cleanLie);
    const truthText = this.currentQuestion?.truth || '';
    const normTruth = normalizeSpanish(truthText);
    if (
      spanishSimilarity(cleanLie, truthText) >= 0.80 ||
      (normTruth.length >= 4 && normLie.includes(normTruth)) ||
      (normLie.length >= 4 && normTruth.includes(normLie))
    ) {
      if (!this.truthSpotters.has(socketId)) {
        this.truthSpotters.add(socketId);
        const p = this.room.players.get(socketId);
        if (p) {
          p.score = (p.score || 0) + 100;
          p.lastRoundGain = (p.lastRoundGain || 0) + 100;
          this.playerRoundDeltas.set(socketId, (this.playerRoundDeltas.get(socketId) || 0) + 100);
        }
      }
      return { success: false, error: '¡Demasiado cerca de la verdad! (+100 bono ojo clínico). Inventa un engaño diferente.' };
    }

    // 2. Guard against duplicating another player's lie or built-in decoys
    for (const [otherId, otherLie] of this.playerLies.entries()) {
      if (otherId !== socketId && spanishSimilarity(cleanLie, otherLie) >= 0.85) {
        return { success: false, error: 'Otro jugador ya escribió casi lo mismo. ¡Cambia tu farol!' };
      }
    }

    this.playerLies.set(socketId, cleanLie);
    this.notifyStateChange();

    const activePlayers = this.getConnectedPlayers();
    if (activePlayers.length > 0 && activePlayers.every(p => this.playerLies.has(p.id))) {
      this.clearCountdown();
      this.finishLieWriting();
    }
    return { success: true };
  }

  finishLieWriting() {
    this.clearCountdown();
    this.phase = 'TRUTH_VOTING';

    const options = [{ text: this.currentQuestion.truth, authorId: 'TRUTH', isTruth: true }];
    for (const [pId, lie] of this.playerLies.entries()) {
      options.push({ text: lie, authorId: pId, isTruth: false });
    }

    if (options.length < 4 && Array.isArray(this.currentQuestion.decoys)) {
      for (const d of this.currentQuestion.decoys) {
        if (options.length >= 4) break;
        if (!options.some(o => spanishSimilarity(o.text, d) >= 0.85)) {
          options.push({ text: d, authorId: 'DECOY', isTruth: false });
        }
      }
    }

    this.mixedOptions = options.sort(() => Math.random() - 0.5);
    this.timer = 24;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.revealResults());
  }

  submitVote(voterSocketId, chosenText) {
    if (this.phase !== 'TRUTH_VOTING') return { success: false, error: 'No es la fase de votación.' };
    const matched = this.mixedOptions.find(o => o.text === chosenText);
    if (!matched) return { success: false, error: 'Opción no encontrada.' };
    if (matched.authorId === voterSocketId) return { success: false, error: '¡No puedes votar por tu propia mentira!' };

    this.playerVotes.set(voterSocketId, chosenText);
    this.notifyStateChange();

    const activePlayers = this.getConnectedPlayers();
    if (activePlayers.length > 0 && activePlayers.every(p => this.playerVotes.has(p.id))) {
      this.clearCountdown();
      this.revealResults();
    }
    return { success: true };
  }

  submitLike(voterSocketId, likedText) {
    if (this.phase !== 'TRUTH_VOTING') return { success: false };
    const matched = this.mixedOptions.find(o => o.text === likedText);
    if (!matched || matched.authorId === voterSocketId || matched.isTruth) return { success: false };
    this.playerLikes.set(voterSocketId, likedText);
    return { success: true };
  }

  revealResults() {
    this.clearCountdown();
    this.phase = 'REVEAL';

    const mult = this.currentRound === this.totalRounds ? 2 : 1;
    const truthText = this.currentQuestion.truth;
    let truthFinders = 0;

    for (const [voterId, chosen] of this.playerVotes.entries()) {
      const voter = this.room.players.get(voterId);
      if (!voter) continue;

      if (chosen === truthText) {
        truthFinders++;
        const pts = 500 * mult;
        voter.score += pts;
        voter.lastRoundGain = (voter.lastRoundGain || 0) + pts;
        this.playerRoundDeltas.set(voterId, (this.playerRoundDeltas.get(voterId) || 0) + pts);
      } else {
        const trickedOption = this.mixedOptions.find(o => o.text === chosen);
        if (trickedOption && trickedOption.authorId !== 'TRUTH' && trickedOption.authorId !== 'DECOY') {
          const author = this.room.players.get(trickedOption.authorId);
          const sameTeamBluff = this.getPlayMode() === 'TEAMS' && author?.team && author.team === voter.team;
          if (author && author.id !== voterId && !sameTeamBluff) {
            const pts = 250 * mult;
            author.score += pts;
            author.lastRoundGain = (author.lastRoundGain || 0) + pts;
            this.playerRoundDeltas.set(author.id, (this.playerRoundDeltas.get(author.id) || 0) + pts);
          }
        }
      }
    }

    // Award humor likes (+50 per thumbs-up, no same-team farming)
    for (const [likerId, text] of this.playerLikes.entries()) {
      const liker = this.room.players.get(likerId);
      const liked = this.mixedOptions.find(o => o.text === text);
      if (liked && liked.authorId !== 'TRUTH' && liked.authorId !== 'DECOY' && liked.authorId !== likerId) {
        const author = this.room.players.get(liked.authorId);
        const sameTeamLike = this.getPlayMode() === 'TEAMS' && author?.team && author.team === liker?.team;
        if (author && !sameTeamLike) {
          const bonus = 50 * mult;
          author.score += bonus;
          author.lastRoundGain = (author.lastRoundGain || 0) + bonus;
          this.playerRoundDeltas.set(author.id, (this.playerRoundDeltas.get(author.id) || 0) + bonus);
        }
      }
    }

    this.aiCommentary = truthFinders === 0
      ? `¡Nadie encontró la verdad! La respuesta real era "${truthText}". ¡Qué panda de engañados!`
      : `¡${truthFinders} descubrieron "${truthText}"! Pero los faroleros también hicieron de las suyas.`;

    this.timer = 8;
    this.notifyStateChange();
    this.startCountdown(this.timer, () => this.startRoundResults());
  }

  startRoundResults() {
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
    if (this.truthSpotters.has(oldId)) {
      this.truthSpotters.delete(oldId);
      this.truthSpotters.add(newId);
    }
    for (const m of [this.playerLies, this.playerVotes, this.playerLikes, this.playerRoundDeltas]) {
      if (m.has(oldId)) {
        m.set(newId, m.get(oldId));
        m.delete(oldId);
      }
    }
    for (const opt of this.mixedOptions) {
      if (opt.authorId === oldId) opt.authorId = newId;
    }
  }

  handlePlayerDisconnect(_socketId) {
    const active = this.getConnectedPlayers();
    if (active.length === 0) return;
    if (this.phase === 'LIE_WRITING' && active.every(p => this.playerLies.has(p.id))) {
      this.clearCountdown();
      this.finishLieWriting();
    } else if (this.phase === 'TRUTH_VOTING' && active.every(p => this.playerVotes.has(p.id))) {
      this.clearCountdown();
      this.revealResults();
    }
  }

  skipTimer() {
    this.clearCountdown();
    if (this.phase === 'HOW_TO_PLAY' || this.phase === 'INTRO') this.startRound();
    else if (this.phase === 'LIE_WRITING') this.finishLieWriting();
    else if (this.phase === 'TRUTH_VOTING') this.revealResults();
    else if (this.phase === 'REVEAL') this.startRoundResults();
    else if (this.phase === 'RESULTS' || this.phase === 'ROUND_RESULTS') {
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
    const sortedPlayers = this.buildLeaderboard(p => ({
      roundDelta: this.playerRoundDeltas.get(p.id) || 0,
      hasSubmittedLie: this.playerLies.has(p.id),
      hasVoted: this.playerVotes.has(p.id)
    }));

    const optionsWithVotes = this.mixedOptions.map(opt => {
      const voters = [];
      for (const [vId, text] of this.playerVotes.entries()) {
        if (text === opt.text) {
          const vP = this.room.players.get(vId);
          if (vP) voters.push({ name: vP.name, avatar: vP.avatar });
        }
      }
      let likesCount = 0;
      for (const txt of this.playerLikes.values()) {
        if (txt === opt.text) likesCount++;
      }
      const author = this.room.players.get(opt.authorId);
      return {
        text: opt.text,
        isTruth: isReveal ? opt.isTruth : null,
        authorName: isReveal ? (opt.isTruth ? '¡LA VERDAD!' : (author?.name || 'Farol de la Casa')) : null,
        voters: isReveal ? voters : [],
        likesCount: isReveal ? likesCount : 0
      };
    });

    const tut = getTutorial('falso-sabio');
    return {
      gameId: this.id,
      gameTitle: this.title,
      phase: this.phase,
      playMode: this.getPlayMode(),
      teamStandings: this.getTeamStandings(),
      tutorial: this.phase === 'HOW_TO_PLAY' ? tut : null,
      howToPlay: tut,
      cta: getMobileCTA('falso-sabio', this.phase, {}),
      currentRound: this.currentRound,
      totalRounds: this.totalRounds,
      isDoublePoints: this.currentRound === this.totalRounds,
      timer: this.timer,
      fact: this.currentQuestion?.fact,
      question: this.currentQuestion?.fact,
      truth: isReveal ? this.currentQuestion?.truth : null,
      aiCommentary: this.aiCommentary,
      options: optionsWithVotes,
      choices: optionsWithVotes,
      leaderboard: sortedPlayers,
      podium: this.phase === 'PODIUM' ? sortedPlayers.slice(0, 3) : null
    };
  }

  getPrivateState(socketId) {
    const selectableOptions = this.mixedOptions.filter(o => o.authorId !== socketId).map(o => o.text);
    const hasSubmittedLie = this.playerLies.has(socketId);
    const hasVoted = this.playerVotes.has(socketId);

    return {
      gameId: this.id,
      gameTitle: this.title,
      phase: this.phase,
      currentRound: this.currentRound,
      totalRounds: this.totalRounds,
      timer: this.timer,
      fact: this.currentQuestion?.fact,
      question: this.currentQuestion?.fact,
      truth: this.phase === 'REVEAL' ? this.currentQuestion?.truth : null,
      hasSubmittedLie,
      myLie: this.playerLies.get(socketId) || null,
      selectableOptions,
      choices: selectableOptions.map(t => ({ text: t })),
      hasVoted,
      myVote: this.playerVotes.get(socketId) || null,
      myLike: this.playerLikes.get(socketId) || null,
      cta: getMobileCTA('falso-sabio', this.phase, { hasSubmittedLie, hasVoted }),
      ...this.computeRankMeta(socketId)
    };
  }
}
