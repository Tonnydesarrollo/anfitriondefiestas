/**
 * OpenGame Deep Mechanics Playtest Probe
 * Exercises edge cases, scoring fairness, pacing, exploits and contract alignment across all 7 games.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { io as ioClient } from 'socket.io-client';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const falsoSabioBank = JSON.parse(fs.readFileSync(path.join(__dirname, '../server/content/falso-sabio.json'), 'utf8'));

const URL = 'http://localhost:3000';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function setupRoom(gameId, names) {
  const host = ioClient(URL, { reconnection: false });
  await new Promise(r => host.on('connect', r));
  let latestHostState = null;
  host.on('host:state_update', s => { latestHostState = s; });

  const created = await new Promise(r => host.emit('host:create_room', {}, r));
  const code = created.roomCode;
  await new Promise(r => host.emit('host:set_game', { gameId }, r));

  const players = [];
  for (const name of names) {
    const s = ioClient(URL, { reconnection: false });
    await new Promise(r => s.on('connect', r));
    const playerObj = { name, socket: s, priv: null };
    s.on('player:state_update', p => { playerObj.priv = p; });
    await new Promise(r => s.emit('player:join', { roomCode: code, playerName: name, deviceToken: `pt_${name}_${Date.now()}` }, r));
    players.push(playerObj);
  }
  await sleep(150);
  return { host, players, getHost: () => latestHostState, close: () => { host.disconnect(); players.forEach(p => p.socket.disconnect()); } };
}

async function runPlaytest() {
  const findings = [];

  // TEST 1: Auto-adaptation by exact player count (2P=1V1 auto, 3P=FFA auto rejecting 1V1 & TEAMS, 4P=FFA+TEAMS rejecting 1V1)
  {
    const sim2 = await setupRoom('pacto-traicion', ['Ana', 'Beto']);
    const modeAt2P = sim2.getHost()?.playMode;
    const rejectTeamsAt2P = await new Promise(r => sim2.host.emit('host:set_play_mode', { playMode: 'TEAMS' }, r));
    sim2.close();

    const sim3 = await setupRoom('pacto-traicion', ['Ana', 'Beto', 'Carlos']);
    const modeAt3P = sim3.getHost()?.playMode;
    const reject1v1At3P = await new Promise(r => sim3.host.emit('host:set_play_mode', { playMode: '1V1' }, r));
    const rejectTeamsAt3P = await new Promise(r => sim3.host.emit('host:set_play_mode', { playMode: 'TEAMS' }, r));
    sim3.close();

    const sim4 = await setupRoom('pacto-traicion', ['Ana', 'Beto', 'Carlos', 'Diana']);
    const reject1v1At4P = await new Promise(r => sim4.host.emit('host:set_play_mode', { playMode: '1V1' }, r));
    const acceptTeamsAt4P = await new Promise(r => sim4.host.emit('host:set_play_mode', { playMode: 'TEAMS' }, r));
    sim4.close();

    const sim3PlusGame = await setupRoom('duelo-ocurrencias', ['Ana', 'Beto']);
    const dueloMin = sim3PlusGame.getHost()?.minPlayers;
    const dueloReject1v1 = await new Promise(r => sim3PlusGame.host.emit('host:set_play_mode', { playMode: '1V1' }, r));
    sim3PlusGame.close();

    findings.push({
      game: 'auto-adapt-mode-by-player-count',
      passed: modeAt2P === '1V1' &&
        rejectTeamsAt2P?.success === false &&
        modeAt3P === 'FFA' &&
        reject1v1At3P?.success === false &&
        rejectTeamsAt3P?.success === false &&
        reject1v1At4P?.success === false &&
        acceptTeamsAt4P?.success === true &&
        dueloMin === 3 &&
        dueloReject1v1?.success === false,
      modeAt2P,
      modeAt3P,
      reject1v1At3P: reject1v1At3P?.success === false,
      rejectTeamsAt3P: rejectTeamsAt3P?.success === false,
      acceptTeamsAt4P: acceptTeamsAt4P?.success === true,
      dueloMin
    });
  }

  // TEST 2: Bomba de Palabras spam exploit ('ASDF' on open category)
  {
    const sim = await setupRoom('bomba-palabras', ['Ana', 'Beto']);
    await new Promise(r => sim.host.emit('host:start_game', {}, r));
    await sleep(120);
    // Find open category round by restarting at most a few skips or testing active turn
    sim.host.emit('host:skip_timer'); // HOW_TO_PLAY -> INTRO
    await sleep(100);
    sim.host.emit('host:skip_timer'); // INTRO -> TICKING
    await sleep(150);
    const st = sim.getHost()?.game;
    const active = sim.players.find(p => p.priv?.game?.isMyTurn);
    const gibberishWord = st?.filter ? `QQQ${st.filter}ZZZ` : 'QQQZZZ';
    const res = await new Promise(r => active.socket.emit('player:submit_bomba_word', { word: gibberishWord }, r));
    const passed = res?.success === false;
    findings.push({
      game: 'bomba-palabras (anti-spam exploit)',
      passed,
      prompt: st?.prompt,
      filter: st?.filter,
      testedGibberish: gibberishWord,
      acceptedByServer: res?.success,
      error: res?.error || null
    });
    sim.close();
  }

  // TEST 3: Falso Sabio exact-truth exploit, duplicate lies, RESULTS phase & randomized non-repeating draw
  {
    const sim1 = await setupRoom('falso-sabio', ['Ana', 'Beto', 'Carlos']);
    await new Promise(r => sim1.host.emit('host:start_game', {}, r));
    await sleep(120);
    sim1.host.emit('host:skip_timer'); // -> LIE_WRITING
    await sleep(180);
    const q1 = sim1.getHost()?.game?.fact;
    const matchedQ = (falsoSabioBank.questions || []).find(f => f.fact === q1);
    const actualTruth = matchedQ?.truth || 'Muerto de un infarto';

    const lieRes = await new Promise(r => sim1.players[0].socket.emit('player:submit_falso_lie', { lie: actualTruth }, r));
    // Now submit valid distinct lie from P0, then attempt identical duplicate from P1
    await new Promise(r => sim1.players[0].socket.emit('player:submit_falso_lie', { lie: 'En secreto comiendo tacos' }, r));
    const dupRes = await new Promise(r => sim1.players[1].socket.emit('player:submit_falso_lie', { lie: 'En secreto comiendo tacos' }, r));
    await new Promise(r => sim1.players[1].socket.emit('player:submit_falso_lie', { lie: 'Mirando el techo' }, r));
    await new Promise(r => sim1.players[2].socket.emit('player:submit_falso_lie', { lie: 'Dormido en el bus' }, r));
    await sleep(250);

    sim1.players.forEach(p => {
      const selectable = p.priv?.game?.choices || [];
      const pick = selectable.find(c => c.text !== p.priv?.game?.myLie)?.text || selectable[0]?.text;
      if (pick) p.socket.emit('player:submit_falso_vote', { choice: pick });
    });
    await sleep(300);
    sim1.host.emit('host:skip_timer'); // REVEAL -> RESULTS
    await sleep(200);
    const roundResPhase = sim1.getHost()?.game?.phase;
    sim1.close();

    // Check non-repeating questions across back-to-back matches on up to 2 samples (bank has 30 items)
    const seenFacts = new Set([q1]);
    for (let k = 0; k < 2; k++) {
      const sim2 = await setupRoom('falso-sabio', ['Ana', 'Beto', 'Carlos']);
      await new Promise(r => sim2.host.emit('host:start_game', {}, r));
      await sleep(100);
      sim2.host.emit('host:skip_timer');
      await sleep(140);
      seenFacts.add(sim2.getHost()?.game?.fact);
      sim2.close();
    }

    const passed = lieRes?.success === false && dupRes?.success === false && roundResPhase === 'RESULTS' && seenFacts.size >= 2;
    findings.push({
      game: 'falso-sabio (replayability & truth/dup guards)',
      passed,
      truthAcceptedAsLie: lieRes?.success,
      duplicateLieAccepted: dupRes?.success,
      uniqueRound1QuestionsAcross3Matches: seenFacts.size,
      roundResultsPhaseEmitted: roundResPhase
    });
  }

  // TEST 4: Dilemas Extremos Majority Winner >= Lone Wolf Payout
  {
    const sim = await setupRoom('dilemas-extremos', ['Ana', 'Beto', 'Carlos']);
    await new Promise(r => sim.host.emit('host:start_game', {}, r));
    await sleep(120);
    sim.host.emit('host:skip_timer'); // HOW_TO_PLAY -> INTRO
    await sleep(120);
    sim.host.emit('host:skip_timer'); // INTRO -> CHOICE
    await sleep(150);
    // Ana & Beto pick A and predict A (winners of majority); Carlos picks B alone and predicts B (wrong!)
    sim.players[0].socket.emit('player:choose_dilemma', { choice: 'A', prediction: 'A' });
    sim.players[1].socket.emit('player:choose_dilemma', { choice: 'A', prediction: 'A' });
    sim.players[2].socket.emit('player:choose_dilemma', { choice: 'B', prediction: 'B' });
    await sleep(300);
    sim.host.emit('host:skip_timer'); // REVEAL -> RESULTS
    await sleep(200);
    const lb = sim.getHost()?.game?.leaderboard || [];
    const anaScore = lb.find(x => x.name === 'Ana')?.score ?? 0;
    const carlosScore = lb.find(x => x.name === 'Carlos')?.score ?? 0;
    const passed = anaScore > carlosScore;
    findings.push({
      game: 'dilemas-extremos (balance 3P)',
      passed,
      majorityWinnerScore: anaScore,
      loneWolfScore: carlosScore
    });
    sim.close();
  }

  // TEST 5: Telepatía Psychic Target Choice + 2P Coop + 3P Anti-Sabotage Zero Score
  {
    const sim2 = await setupRoom('telepatia-fiesta', ['Ana', 'Beto']);
    await new Promise(r => sim2.host.emit('host:start_game', {}, r));
    await sleep(120);
    sim2.host.emit('host:skip_timer'); // HOW_TO_PLAY -> INTRO
    await sleep(120);
    sim2.host.emit('host:skip_timer'); // INTRO -> CLUE_WRITING
    await sleep(180);
    const p0 = sim2.players[0].priv?.game;
    const p1 = sim2.players[1].priv?.game;
    const senderExposed = typeof p0?.isSender === 'boolean' && typeof p1?.isSender === 'boolean' && p0.isSender !== p1.isSender;
    const secretPrivateOnly = typeof p0?.secretTarget === 'number' && p1?.secretTarget === null;
    sim2.players[0].socket.emit('player:submit_telepatia_clue', { clue: 'Café bien cargado', targetValue: 84 });
    await sleep(150);
    sim2.players[1].socket.emit('player:submit_telepatia_value', { value: 82 });
    await sleep(550);
    const lb2 = sim2.getHost()?.game?.leaderboard || [];
    const coopEqual = lb2.length === 2 && lb2[0].score > 0 && lb2[0].score === lb2[1].score;
    sim2.close();

    // Test 3+ anti-sabotage: incoherent clue (target=95, listeners guess 10) -> Psychic earns 0!
    const sim3 = await setupRoom('telepatia-fiesta', ['Ana', 'Beto', 'Carlos']);
    await new Promise(r => sim3.host.emit('host:start_game', {}, r));
    await sleep(120);
    sim3.host.emit('host:skip_timer');
    await sleep(100);
    sim3.host.emit('host:skip_timer');
    await sleep(150);
    sim3.players[0].socket.emit('player:submit_telepatia_clue', { clue: 'Algo incoherente', targetValue: 95 });
    await sleep(150);
    sim3.players[1].socket.emit('player:submit_telepatia_value', { value: 10 });
    sim3.players[2].socket.emit('player:submit_telepatia_value', { value: 12 });
    await sleep(550);
    const lb3 = sim3.getHost()?.game?.leaderboard || [];
    const psychicAfterTroll = lb3.find(x => x.isSender)?.score ?? -1;
    const antiSabotageZero = psychicAfterTroll === 0;
    sim3.close();

    findings.push({
      game: 'telepatia-fiesta (psychic target choice, 2P coop & anti-sabotage)',
      passed: senderExposed && secretPrivateOnly && coopEqual && antiSabotageZero,
      coopScores: lb2.map(x => x.score),
      psychicAfterIncoherentClue: psychicAfterTroll,
      antiSabotageZero
    });
  }

  // TEST 6: Pacto y Traición — true zero-dominance RPS cycle (BLINDAR catches TRAICIONAR, PACTAR beats BLINDAR!)
  {
    const sim = await setupRoom('pacto-traicion', ['Ana', 'Beto']);
    await new Promise(r => sim.host.emit('host:start_game', {}, r));
    await sleep(120);
    sim.host.emit('host:skip_timer'); // -> NEGOTIATION
    await sleep(100);
    sim.host.emit('host:skip_timer'); // -> DECISION
    await sleep(150);
    // Round 1: Ana picks BLINDAR vs Beto TRAICIONAR -> Ana starts 500 + 450 = 950, Beto 500 - 250 = 250!
    sim.players[0].socket.emit('player:submit_pacto_choice', { choice: 'BLINDAR' });
    sim.players[1].socket.emit('player:submit_pacto_choice', { choice: 'TRAICIONAR' });
    await sleep(600);
    const st1 = sim.getHost()?.game;
    const ana1 = (st1?.leaderboard || []).find(x => x.name === 'Ana');
    const beto1 = (st1?.leaderboard || []).find(x => x.name === 'Beto');

    // Round 2: Advance to Round 2 DECISION, test PACTAR vs BLINDAR -> Shield loses upkeep!
    sim.host.emit('host:skip_timer'); // REVEAL -> RESULTS
    await sleep(100);
    sim.host.emit('host:skip_timer'); // RESULTS -> R2 NEGOTIATION
    await sleep(100);
    sim.host.emit('host:skip_timer'); // R2 NEGOTIATION -> R2 DECISION
    await sleep(150);
    sim.players[0].socket.emit('player:submit_pacto_choice', { choice: 'PACTAR' });
    sim.players[1].socket.emit('player:submit_pacto_choice', { choice: 'BLINDAR' });
    await sleep(600);
    const st2 = sim.getHost()?.game;
    const anaR2Delta = (st2?.leaderboard || []).find(x => x.name === 'Ana')?.roundDelta;
    const betoR2Delta = (st2?.leaderboard || []).find(x => x.name === 'Beto')?.roundDelta;

    findings.push({
      game: 'pacto-traicion (zero-dominance RPS matrix)',
      passed: st1?.phase === 'REVEAL' && (ana1?.score || 0) === 950 && (beto1?.score || 0) === 250 && anaR2Delta > 0 && betoR2Delta < 0,
      r1ShieldScore: ana1?.score,
      r1ThiefScore: beto1?.score,
      r2PactDeltaVsShield: anaR2Delta,
      r2ShieldCostVsPact: betoR2Delta
    });
    sim.close();
  }

  // TEST 7: Subasta Trampa Spy secrecy on TV (spyName hidden until REVEAL) & sealed bid credits deduction
  {
    const sim = await setupRoom('subasta-caotica', ['Ana', 'Beto']);
    await new Promise(r => sim.host.emit('host:start_game', {}, r));
    await sleep(120);
    sim.host.emit('host:skip_timer'); // -> PREVIEW
    await sleep(150);
    const tvSpyLeakBeforeReveal = sim.getHost()?.game?.spyName;
    const p0 = sim.players[0].priv?.game;
    const p1 = sim.players[1].priv?.game;
    const spyPrivacyOk = tvSpyLeakBeforeReveal === null && p0?.isSpy === true && typeof p0?.spyClue === 'string' && p1?.isSpy === false && p1?.spyClue === null;
    sim.host.emit('host:skip_timer'); // -> BIDDING
    await sleep(150);
    sim.players[0].socket.emit('player:submit_subasta_bid', { amount: 400 });
    sim.players[1].socket.emit('player:submit_subasta_bid', { amount: 200 });
    await sleep(600);
    const winnerCredits = sim.players[0].priv?.game?.credits;
    findings.push({
      game: 'subasta-caotica (spy privacy on TV & sealed bid)',
      passed: spyPrivacyOk && winnerCredits === 600,
      tvSpyLeakBeforeReveal,
      spyPrivacyOk,
      winnerCreditsLeft: winnerCredits
    });
    sim.close();
  }

  // TEST 8: Cross-match non-repetition in same room across 5 consecutive rematches of Trivia
  {
    const sim = await setupRoom('trivia-caotica', ['Ana', 'Beto']);
    const seenQuestions = new Set();
    for (let m = 0; m < 5; m++) {
      await new Promise(r => sim.host.emit('host:start_game', {}, r));
      await sleep(100);
      sim.host.emit('host:skip_timer'); // HOW_TO_PLAY -> INTRO (round 1 draws question)
      await sleep(150);
      const q = sim.getHost()?.game?.question;
      if (q) seenQuestions.add(q);
      sim.host.emit('host:restart_game');
      await sleep(150);
    }
    findings.push({
      game: 'cross-match-non-repetition (5 rematches same room)',
      passed: seenQuestions.size === 5,
      uniqueRound1QuestionsAcross5Rematches: seenQuestions.size
    });
    sim.close();
  }

  console.log('\n=== OPENGAME PLAYTEST MECHANICS REPORT ===');
  console.log(JSON.stringify(findings, null, 2));
  const failed = findings.filter(f => !f.passed);
  if (failed.length > 0) {
    console.error(`\nFAIL: ${failed.length} mechanics assertion(s) regressed.`);
    process.exit(1);
  }
  console.log(`\nALL ${findings.length} MECHANICS INVARIANTS PASSED.`);
}

runPlaytest().catch(err => { console.error(err); process.exit(1); });
