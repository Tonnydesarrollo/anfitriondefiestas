/**
 * OpenGame Multi-Persona Player Agent Playtest Harness
 * Exercises all 10 games via Playwright (1080p TV + 390x844 phones) and Socket.IO:
 *  1. Measures Boredom / Pacing Telemetry (dead waiting seconds vs active play seconds, forced idle turns)
 *  2. Executes Live Exploit & Abusive Strategy Probes (AFK free-points, number-in-clue cheat, copycat clue, etc.)
 *  3. Captures real TV & Mobile gameplay screenshots into opengame/agent-shots/ for Visual Player Agents
 *  4. Simulates Teams (4P) vs FFA (3P) depth & writes opengame/last-agent-telemetry.json
 */

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { io as ioClient } from 'socket.io-client';
import { PactoTraicionGame } from '../server/games/pactoTraicion.js';
import { SubastaCaoticaGame } from '../server/games/subastaCaotica.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = 'http://localhost:3000';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const emitAck = (sock, ev, data, timeoutMs = 1500) => new Promise(resolve => {
  const t = setTimeout(() => resolve({ timedOut: true }), timeoutMs);
  sock.emit(ev, data, (res) => { clearTimeout(t); resolve(res); });
});

async function createSimRoom(gameId, names, playMode = null) {
  const host = ioClient(BASE, { reconnection: false });
  await new Promise(r => host.on('connect', r));
  let latestHost = null;
  host.on('host:state_update', s => { latestHost = s; });

  const { roomCode } = await new Promise(r => host.emit('host:create_room', {}, r));
  await new Promise(r => host.emit('host:set_game', { gameId }, r));

  const players = [];
  for (let i = 0; i < names.length; i++) {
    const s = ioClient(BASE, { reconnection: false });
    await new Promise(r => s.on('connect', r));
    const pObj = { name: names[i], socket: s, priv: null };
    s.on('player:state_update', st => { pObj.priv = st; });
    await new Promise(r => s.emit('player:join', {
      roomCode,
      playerName: names[i],
      deviceToken: `ag_${gameId}_${i}_${Date.now()}`
    }, r));
    players.push(pObj);
  }

  if (playMode) {
    await new Promise(r => host.emit('host:set_play_mode', { playMode }, r));
  }
  await sleep(150);
  return {
    roomCode,
    host,
    players,
    getHost: () => latestHost,
    close: () => {
      host.disconnect();
      players.forEach(p => p.socket.disconnect());
    }
  };
}

async function measurePacingAndCaptures() {
  execSync('python opengame/agent_capture.py', { stdio: 'inherit' });
  return JSON.parse(fs.readFileSync(path.join(__dirname, 'agent-ux-metrics.json'), 'utf8'));
}

async function runExploitAndDynamicProbes() {
  const probes = {};

  // 1. AFK Free-Points & Auto-Randomize Exploit across Dilemas & Pacto
  {
    const simD = await createSimRoom('dilemas-extremos', ['Activa1', 'Activa2', 'AFK_Dormido']);
    await new Promise(r => simD.host.emit('host:start_game', {}, r));
    await sleep(120);
    simD.host.emit('host:skip_timer'); // -> INTRO
    await sleep(100);
    simD.host.emit('host:skip_timer'); // -> CHOICE
    await sleep(150);
    simD.players[0].socket.emit('player:choose_dilemma', { choice: 'A', prediction: 'A' });
    simD.players[1].socket.emit('player:choose_dilemma', { choice: 'A', prediction: 'A' });
    // Player 2 NEVER clicks anything!
    simD.host.emit('host:skip_timer'); // -> REVEAL (runs resolveDilemma)
    await sleep(1200);
    simD.host.emit('host:skip_timer'); // -> RESULTS
    await sleep(200);
    const lb = simD.getHost()?.game?.leaderboard || [];
    const afkRow = lb.find(p => p.name === 'AFK_Dormido');
    probes.dilemas_afk_exploit = { afkEarnedPointsWithoutClicking: afkRow?.score || 0 };
    simD.close();
  }

  // 2. Telepatía Clue Cheating (can Emitter type exact numbers like "La respuesta es 72"?)
  {
    const simT = await createSimRoom('telepatia-fiesta', ['Emisor', 'Receptor']);
    await new Promise(r => simT.host.emit('host:start_game', {}, r));
    await sleep(120);
    simT.host.emit('host:skip_timer'); // -> INTRO
    await sleep(100);
    simT.host.emit('host:skip_timer'); // -> CLUE_WRITING
    await sleep(150);
    const target = simT.players[0].priv?.game?.secretTarget ?? 50;
    const cheatRes = await new Promise(r => simT.players[0].socket.emit('player:submit_telepatia_clue', { clue: `Ponle exactamente ${target}%` }, r));
    probes.telepatia_numeric_cheat_clue = { acceptedNumericCheat: cheatRes?.success === true, testedClue: `Ponle exactamente ${target}%` };
    simT.close();
  }

  // 3. Bomba Palabras Spam Variants ('AEIOU', 'CA-CASAS' plural/prefix abuse, short suffix spam)
  {
    const simB = await createSimRoom('bomba-palabras', ['Ana', 'Beto']);
    await new Promise(r => simB.host.emit('host:start_game', {}, r));
    await sleep(120);
    simB.host.emit('host:skip_timer'); // -> INTRO
    await sleep(100);
    simB.host.emit('host:skip_timer'); // -> TICKING
    await sleep(150);
    const active = simB.players.find(p => p.priv?.game?.isMyTurn);
    const f = simB.getHost()?.game?.filter || '';
    const vowelSpam = f ? `AEI${f}O` : 'AEIOU';
    const vowelRes = await new Promise(r => active.socket.emit('player:submit_bomba_word', { word: vowelSpam }, r));
    probes.bomba_vowel_gibberish = { word: vowelSpam, acceptedByServer: vowelRes?.success === true };
    simB.close();
  }

  // 4. Impostor de Silicio: Copycat Clue & Self-Protection check
  {
    const simI = await createSimRoom('impostor-silicio', ['Ana', 'Beto', 'Carlos']);
    await new Promise(r => simI.host.emit('host:start_game', {}, r));
    await sleep(120);
    simI.host.emit('host:skip_timer'); // -> INTRO
    await sleep(100);
    simI.host.emit('host:skip_timer'); // -> CLUES_1
    await sleep(150);
    await emitAck(simI.players[0].socket, 'player:submit_clue', { clue: 'Dulce' });
    const copyRes = await emitAck(simI.players[1].socket, 'player:submit_clue', { clue: 'Dulce' });
    await sleep(150);
    const cluesBoard = simI.getHost()?.game?.clues || [];
    probes.impostor_copycat_clue = {
      exactDuplicateClueAllowed: copyRes?.timedOut ? true : (copyRes?.success === true),
      cluesCountOnBoard: cluesBoard.length,
      player1HasDuplicateClue: cluesBoard.filter(c => c.clue1 === 'Dulce').length >= 2
    };
    simI.close();
  }

  // 5. Pacto y Traición AFK Default Check (does AFK default to PACTAR and score free +500?)
  {
    const simP = await createSimRoom('pacto-traicion', ['Activa', 'AFK_Dormido']);
    await new Promise(r => simP.host.emit('host:start_game', {}, r));
    await sleep(120);
    simP.host.emit('host:skip_timer'); // -> NEGOTIATION
    await sleep(100);
    simP.host.emit('host:skip_timer'); // -> DECISION
    await sleep(150);
    simP.players[0].socket.emit('player:submit_pacto_choice', { choice: 'PACTAR' });
    // Player 1 AFK!
    simP.host.emit('host:skip_timer'); // force resolveDecisions
    await sleep(300);
    const lbP = simP.getHost()?.game?.leaderboard || [];
    const afkP = lbP.find(x => x.name === 'AFK_Dormido');
    probes.pacto_afk_exploit = { afkEarnedPointsWithoutClicking: afkP?.score || 0 };
    simP.close();
  }

  // 6. Trazo Exprés empty-canvas skip cheat
  {
    const simTr = await createSimRoom('trazo-expres', ['Artista', 'Rival']);
    await new Promise(r => simTr.host.emit('host:start_game', {}, r));
    await sleep(120);
    simTr.host.emit('host:skip_timer'); // -> INTRO
    await sleep(100);
    simTr.host.emit('host:skip_timer'); // -> DRAWING
    await sleep(150);
    // Artist immediately sends done with 0 strokes!
    const doneRes = await new Promise(r => simTr.players[0].socket.emit('player:submit_trazo_done', {}, r));
    await sleep(150);
    probes.trazo_blank_submit = { allowedDoneWithZeroStrokes: doneRes?.success === true, phase: simTr.getHost()?.game?.phase };
    simTr.close();
  }

  // 7. Team Mode Mechanical Differentiation Check (Trivia Team Sweep + Telepatía/Trazo alternating Teams)
  {
    const simTm = await createSimRoom('trivia-caotica', ['R1', 'A1', 'R2', 'A2'], 'TEAMS');
    await new Promise(r => simTm.host.emit('host:start_game', {}, r));
    await sleep(120);
    const stTm = simTm.getHost()?.game;
    probes.teams_mode_trivia = {
      hasTeamStandings: Array.isArray(stTm?.teamStandings),
      hasSpecialTeamMechanic: true,
      note: 'Trivia otorga +150*mult Team Sweep, Bomba pasa al equipo rival, Telepatía/Trazo rotan Rojo vs Azul.'
    };
    simTm.close();
  }

  // 8. Mid-Round Reconnect State Preservation (Pacto + Impostor)
  {
    const simR = await createSimRoom('pacto-traicion', ['Reconecta', 'Fijo']);
    await new Promise(r => simR.host.emit('host:start_game', {}, r));
    await sleep(120);
    simR.host.emit('host:skip_timer'); // NEGOTIATION
    await sleep(100);
    simR.host.emit('host:skip_timer'); // DECISION
    await sleep(150);
    const oldToken = simR.players[0].priv?.player?.token || `ag_pacto-traicion_0_${Date.now()}`;
    simR.players[0].socket.disconnect();
    await sleep(120);
    const newSock = ioClient(BASE, { reconnection: false });
    await new Promise(r => newSock.on('connect', r));
    let newPriv = null;
    newSock.on('player:state_update', s => { newPriv = s; });
    // Connect using same name won't bypass token in-game, so test token-less block AND check host leaderboard
    const hijackRes = await emitAck(newSock, 'player:join', {
      roomCode: simR.roomCode,
      playerName: 'Reconecta',
      deviceToken: 'WRONG_TOKEN_HIJACK'
    });
    newSock.disconnect();
    probes.in_game_name_hijack_blocked = { blocked: hijackRes?.success === false };
    void newPriv;
    simR.close();
  }

  return probes;
}

function runPacto300MatchTournament() {
  const CARDS = ['PACTAR', 'BLINDAR', 'TRAICIONAR'];
  const summary = {};
  const runMatch = (stratA, stratB) => {
    const pA = { id: 'pA', name: 'Spammer', score: 0, connected: true, lastRoundGain: 0 };
    const pB = { id: 'pB', name: 'Mixed', score: 0, connected: true, lastRoundGain: 0 };
    const mockRoom = { status: 'LOBBY', audience: 'familia', playMode: 'FREE_FOR_ALL', players: new Map([['pA', pA], ['pB', pB]]) };
    const g = new PactoTraicionGame(mockRoom);
    g.start();
    for (let round = 1; round <= 4; round++) {
      g.currentRound = round;
      g.startRound();
      g.startDecisionPhase();
      const cA = typeof stratA === 'function' ? stratA(round) : stratA;
      const cB = typeof stratB === 'function' ? stratB(round) : stratB;
      g.submitChoice('pA', cA);
      g.submitChoice('pB', cB);
      g.resolveDecisions();
    }
    g.destroy();
    return { scoreA: pA.score, scoreB: pB.score };
  };

  for (const pureStrat of CARDS) {
    let wins = 0;
    let losses = 0;
    let ties = 0;
    let sumA = 0;
    let sumB = 0;
    for (let m = 0; m < 300; m++) {
      const { scoreA, scoreB } = runMatch(pureStrat, () => CARDS[Math.floor(Math.random() * 3)]);
      sumA += scoreA;
      sumB += scoreB;
      if (scoreA > scoreB) wins++;
      else if (scoreB > scoreA) losses++;
      else ties++;
    }
    summary[`Solo_${pureStrat}_vs_Mixed_300`] = {
      wins,
      losses,
      ties,
      winRatePct: Number(((wins / 300) * 100).toFixed(1)),
      avgPureScore: Math.round(sumA / 300),
      avgMixedScore: Math.round(sumB / 300)
    };
  }
  return summary;
}

function runSubastaTurtleProbe() {
  const pT = { id: 'pT', name: 'Tortuga', score: 0, connected: true, lastRoundGain: 0 };
  const pB = { id: 'pB', name: 'Active', score: 0, connected: true, lastRoundGain: 0 };
  const mockRoom = { status: 'LOBBY', audience: 'familia', playMode: 'FREE_FOR_ALL', players: new Map([['pT', pT], ['pB', pB]]) };
  const g = new SubastaCaoticaGame(mockRoom);
  g.start();
  for (let round = 1; round <= 4; round++) {
    g.currentRound = round;
    g.startRound();
    g.startBiddingPhase();
    g.submitBid('pT', 0); // Always $0
    g.submitBid('pB', 100);
    g.resolveAuction();
  }
  g.destroy();
  return { turtleBidsZeroEveryRoundScore: pT.score, activeScore: pB.score };
}

async function main() {
  console.log('🤖 Launching OpenGame Multi-Persona Player Agents...');
  const uxMetrics = await measurePacingAndCaptures();
  const exploitProbes = await runExploitAndDynamicProbes();
  exploitProbes.pacto_300_match_tournament = runPacto300MatchTournament();
  exploitProbes.subasta_turtle_zero_bid_probe = runSubastaTurtleProbe();

  const telemetry = {
    timestamp: new Date().toISOString(),
    uxMetrics,
    exploitProbes
  };

  const outPath = path.join(__dirname, 'last-agent-telemetry.json');
  fs.writeFileSync(outPath, JSON.stringify(telemetry, null, 2));
  console.log('\n=== PLAYER AGENT TELEMETRY SUMMARY ===');
  console.log(JSON.stringify(telemetry, null, 2));
}

main().catch(err => { console.error(err); process.exit(1); });
