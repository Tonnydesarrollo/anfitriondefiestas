import { GAME_CATALOG, AUDIENCE_MODES, PLAY_MODES, getGameMeta, resolveCast, renderCastImg, resolveHostByVoice, escapeHtml } from '/shared/cast.js';
import { BACKEND_URL } from '/shared/config.js';
import { partyAudio } from '/shared/audio.js';
import { renderCharacterEmoteSvg } from '/shared/characterEmojis.js';

// Game Stage Renderers (loaded modularly)
import { renderDueloTv } from '/tv/games/duelo-ocurrencias.js';
import { renderImpostorTv } from '/tv/games/impostor-silicio.js';
import { renderDilemasTv } from '/tv/games/dilemas-extremos.js';
import { renderBombaTv } from '/tv/games/bomba-palabras.js';
import { renderFalsoTv } from '/tv/games/falso-sabio.js';
import { renderTriviaTv } from '/tv/games/trivia-caotica.js';
import { renderTelepatiaTv } from '/tv/games/telepatia-fiesta.js';
import { renderTrazoTv } from '/tv/games/trazo-expres.js';
import { renderPactoTv } from '/tv/games/pacto-traicion.js';
import { renderSubastaTv } from '/tv/games/subasta-caotica.js';

const TV_RENDERERS = {
  'duelo-ocurrencias': renderDueloTv,
  'impostor-silicio': renderImpostorTv,
  'dilemas-extremos': renderDilemasTv,
  'bomba-palabras': renderBombaTv,
  'falso-sabio': renderFalsoTv,
  'trivia-caotica': renderTriviaTv,
  'telepatia-fiesta': renderTelepatiaTv,
  'trazo-expres': renderTrazoTv,
  'pacto-traicion': renderPactoTv,
  'subasta-caotica': renderSubastaTv
};

const els = {
  topbarTitle: document.getElementById('topbarGameTitle'),
  topbarRound: document.getElementById('topbarRoundBadge'),
  voiceSelect: document.getElementById('voiceSelect'),
  personalitySelect: document.getElementById('personalitySelect'),
  toggleAudioBtn: document.getElementById('toggleAudioBtn'),
  skipPhaseBtn: document.getElementById('skipPhaseBtn'),
  backLobbyBtn: document.getElementById('backLobbyBtn'),
  compactRoomChip: document.getElementById('compactRoomChip'),
  compactRoomCode: document.getElementById('compactRoomCode'),

  lobbyView: document.getElementById('lobbyView'),
  featuredPosterImg: document.getElementById('featuredPosterImg'),
  featuredGameTag: document.getElementById('featuredGameTag'),
  featuredGameTitle: document.getElementById('featuredGameTitle'),
  featuredGameDesc: document.getElementById('featuredGameDesc'),
  audiencePills: document.getElementById('audiencePills'),
  modePills: document.getElementById('modePills'),
  lobbyMinPlayersHint: document.getElementById('lobbyMinPlayersHint'),
  joinUrlLabel: document.getElementById('joinUrlLabel'),
  lobbyRoomCode: document.getElementById('lobbyRoomCode'),
  lobbyQrImg: document.getElementById('lobbyQrImg'),
  packGrid: document.getElementById('packGrid'),
  playerCounterBadge: document.getElementById('playerCounterBadge'),
  lobbyPlayersGrid: document.getElementById('lobbyPlayersGrid'),
  startShowBtn: document.getElementById('startShowBtn'),

  gameView: document.getElementById('gameView'),
  stageTimerBar: document.getElementById('stageTimerBar'),
  stageTimerNum: document.getElementById('stageTimerNum'),
  gameStageSlot: document.getElementById('gameStageSlot'),

  hostCorner: document.getElementById('hostCorner'),
  hostBubble: document.getElementById('hostBubble'),
  hostSubtitleText: document.getElementById('hostSubtitleText'),
  hostPuppetWrap: document.getElementById('hostPuppetWrap'),
  hostPuppetImg: document.getElementById('hostPuppetImg'),
  hostNameBadge: document.getElementById('hostNameBadge'),
  reactionLayer: document.getElementById('reactionLayer')
};

const state = {
  room: null,
  lastPhaseSignature: '',
  lastPlayerCount: 0,
  lastVoiceKey: '',
  lastSpokenText: '',
  lastSpokenAt: 0,
  lastActiveGameId: '',
  lastInLobby: true
};

// Setup Host Puppet talking animation listener
partyAudio.setSpeakingListener((speaking, subtitle) => {
  els.hostPuppetWrap.classList.toggle('is-talking', speaking);
  els.hostPuppetWrap.classList.toggle('is-idle', !speaking);
  if (speaking && subtitle) {
    els.hostSubtitleText.textContent = subtitle;
    els.hostBubble.classList.remove('hidden');
  } else {
    els.hostSubtitleText.textContent = '';
    els.hostBubble.classList.add('hidden');
  }
});

// Socket.IO connection
const socket = window.io(BACKEND_URL || undefined, { transports: ['websocket', 'polling'] });

function applyHostVoiceAppearance(voiceId, { announce = false } = {}) {
  const profile = (partyAudio.voices || []).find(v => (v.id || v.name) === voiceId) || { id: voiceId };
  const hostMeta = resolveHostByVoice(profile);

  if (els.hostCorner && hostMeta.accentColor) {
    els.hostCorner.style.setProperty('--host-accent', hostMeta.accentColor);
  }
  if (els.hostPuppetImg && hostMeta.hostImage) {
    els.hostPuppetImg.src = hostMeta.hostImage;
    els.hostPuppetImg.alt = hostMeta.displayTitle || 'Anfitrión del Show';
  }
  if (els.hostNameBadge && hostMeta.displayTitle) {
    els.hostNameBadge.textContent = hostMeta.displayTitle;
  }

  if (announce && els.hostPuppetWrap) {
    els.hostPuppetWrap.classList.remove('is-swapping');
    void els.hostPuppetWrap.offsetWidth;
    els.hostPuppetWrap.classList.add('is-swapping');
    setTimeout(() => els.hostPuppetWrap?.classList.remove('is-swapping'), 520);

    partyAudio.unlock();
    partyAudio.playSfx('pop');
    partyAudio.speak(hostMeta.catchphrase, `voice_switch_${hostMeta.id}_${Date.now()}`);
  }
  return hostMeta;
}

async function initVoices() {
  const voices = await partyAudio.loadVoices();
  els.voiceSelect.innerHTML = '';
  if (voices.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Voz Sistema ES';
    els.voiceSelect.appendChild(opt);
    applyHostVoiceAppearance('', { announce: false });
    return;
  }
  for (const v of voices) {
    const id = v.id || v.name;
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = v.name || v.label || id;
    if (id === partyAudio.selectedVoiceId) opt.selected = true;
    els.voiceSelect.appendChild(opt);
  }
  applyHostVoiceAppearance(partyAudio.selectedVoiceId || els.voiceSelect.value, { announce: false });
}

async function fetchQr(code) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/room/${code}/qr`);
    if (!res.ok) return;
    const data = await res.json();
    if (data.qrDataUrl) els.lobbyQrImg.src = data.qrDataUrl;
    if (data.joinUrl) els.joinUrlLabel.textContent = data.joinUrl.replace(/^https?:\/\//, '');
  } catch (_) {}
}

function renderAudiencePills(activeAudience) {
  els.audiencePills.innerHTML = AUDIENCE_MODES.map(m => `
    <button type="button" class="aud-btn ${m.id === activeAudience ? 'active' : ''}" data-aud="${m.id}">
      ${escapeHtml(m.short)}
    </button>
  `).join('');

  els.audiencePills.querySelectorAll('.aud-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      partyAudio.unlock();
      partyAudio.playSfx('pop');
      socket.emit('host:set_audience', { audience: btn.dataset.aud });
    });
  });
}

function renderPackGrid(selectedGameId) {
  els.packGrid.innerHTML = GAME_CATALOG.map(g => `
    <button type="button" class="pack-tile ${g.id === selectedGameId ? 'selected' : ''}" data-game="${g.id}" role="option" aria-selected="${g.id === selectedGameId}">
      <div class="pack-tile-art">
        <img src="${g.poster}" alt="${escapeHtml(g.title)}" />
      </div>
      <div class="pack-tile-label">${escapeHtml(g.title)}</div>
    </button>
  `).join('');

  els.packGrid.querySelectorAll('.pack-tile').forEach(tile => {
    tile.addEventListener('click', () => {
      partyAudio.unlock();
      partyAudio.playSfx('pop');
      const id = tile.dataset.game;
      const meta = getGameMeta(id);
      partyAudio.speak(`${meta.title}. ${meta.tagline}`, `select_${id}_${Date.now()}`);
      socket.emit('host:set_game', { gameId: id });
    });
  });
}

function renderModePills(room) {
  if (!els.modePills) return;
  const activeMode = room.playMode || 'FFA';
  const allowed = room.allowedModes || ['FFA'];
  const n = (room.players || []).filter(p => p.connected !== false).length;

  // When only 1 mode makes sense for current player count/game, show automatic indicator (no pointless buttons!)
  if (allowed.length <= 1) {
    const modeObj = PLAY_MODES.find(m => m.id === activeMode) || PLAY_MODES[0];
    els.modePills.innerHTML = `
      <span class="jb-pill" style="background:#12101d;color:var(--jb-gold);font-size:0.74rem;">
        ${modeObj.icon} AUTOMÁTICO (${n} jug.): ${escapeHtml(modeObj.label)}
      </span>
    `;
    return;
  }

  // At 4+ players on multi-mode games, only show the actually applicable modes (e.g. FFA & EQUIPOS, never 1v1)
  els.modePills.innerHTML = PLAY_MODES.filter(m => allowed.includes(m.id)).map(m => `
    <button type="button" class="mode-btn ${m.id === activeMode ? 'active' : ''}" data-mode="${m.id}">
      ${m.icon} ${escapeHtml(m.short)}
    </button>
  `).join('');

  els.modePills.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      partyAudio.unlock();
      partyAudio.playSfx('pop');
      socket.emit('host:set_play_mode', { playMode: btn.dataset.mode });
    });
  });
}

function renderCastSeats(room) {
  const players = room.players || [];
  const isTeams = room.playMode === 'TEAMS';
  els.playerCounterBadge.textContent = `${players.length} / ${room.maxPlayers || 10} EN ESCENARIO`;

  const cards = players.map(p => {
    const c = resolveCast(p.avatar);
    const teamTag = isTeams
      ? `<span class="team-pill ${p.team === 'blue' ? 'blue' : 'red'}">${p.team === 'blue' ? '🔵 AZUL' : '🔴 ROJO'}</span>`
      : '';
    return `
      <div class="cast-seat-card" style="--seat-color:${c.color}">
        ${renderCastImg(c, 'cast-seat-img')}
        <div class="cast-seat-name">${escapeHtml(p.name)}</div>
        ${teamTag}
      </div>
    `;
  });

  // Add subtle empty studio pedestals up to 4 seats so the lounge feels welcoming
  const emptyCount = Math.max(0, 4 - players.length);
  for (let i = 0; i < emptyCount; i++) {
    cards.push(`<div class="cast-seat-card empty-seat">ASIENTO LIBRE</div>`);
  }

  els.lobbyPlayersGrid.innerHTML = cards.join('');
}

export function renderSharedHowToPlay(tutorial, gameMeta) {
  const rules = (tutorial?.goldenRules || []).map(r => `
    <article class="jb-card howto-rule-card">
      <div class="howto-rule-num">${r.number}</div>
      <div>
        <h3>${escapeHtml(r.title)}</h3>
        <p>${escapeHtml(r.description)}</p>
      </div>
    </article>
  `).join('');

  return `
    <div class="howto-stage">
      <article class="jb-card howto-poster-card">
        <img src="${gameMeta.poster}" alt="${escapeHtml(gameMeta.title)}" />
        <div class="howto-poster-body">
          <span class="jb-pill">CÓMO JUGAR</span>
          <h2>${escapeHtml(tutorial?.title || gameMeta.title)}</h2>
          <p>${escapeHtml(tutorial?.objective || gameMeta.tagline)}</p>
        </div>
      </article>
      <div class="howto-rules-col">${rules}</div>
    </div>
  `;
}

export function renderSharedPodiumOrResults(game) {
  const list = game.leaderboard || game.podium || game.players || [];
  const topScore = list[0]?.score || 0;
  const isTie = list.length > 1 && list[0].score === list[1].score && topScore > 0;
  const playMode = game.playMode || state.room?.playMode || 'FFA';

  // Compute or use backend team standings when in TEAMS mode
  let teamStandings = game.teamStandings || null;
  if (!teamStandings && playMode === 'TEAMS' && list.length > 0) {
    const redSum = list.filter(p => (p.team || 'red') === 'red').reduce((acc, p) => acc + (p.score || 0), 0);
    const blueSum = list.filter(p => p.team === 'blue').reduce((acc, p) => acc + (p.score || 0), 0);
    teamStandings = [
      { id: 'red', name: 'Equipo Rojo', emoji: '🔴', score: redSum },
      { id: 'blue', name: 'Equipo Azul', emoji: '🔵', score: blueSum }
    ].sort((a, b) => b.score - a.score);
  }

  const teamsBannerHtml = (playMode === 'TEAMS' && teamStandings) ? `
    <div class="teams-scoreboard-banner">
      ${teamStandings.map(t => `
        <div class="team-banner-card ${t.id}">
          <span style="font-size:1.15rem;">${t.emoji} ${escapeHtml(t.name.toUpperCase())}</span>
          <strong style="font-family:var(--font-code);font-size:1.45rem;">${(t.score || 0).toLocaleString()} PTS</strong>
        </div>
      `).join('')}
    </div>
  ` : '';

  if (game.phase === 'PODIUM') {
    const top3 = list.slice(0, 3);
    const medals = ['1° LUGAR', '2° LUGAR', '3° LUGAR'];
    const leadTeam = teamStandings?.[0];
    return `
      <div class="podium-stage">
        <div class="podium-banner">${
          playMode === 'TEAMS' && leadTeam
            ? (teamStandings[0].score === teamStandings[1].score ? '🤝 ¡EMPATE ENTRE EQUIPOS!' : `🏆 ¡GANA ${escapeHtml(leadTeam.name.toUpperCase())}!`)
            : (isTie ? '🤝 ¡EMPATE HISTÓRICO EN LA CIMA!' : '👑 ¡PODIO FINAL DEL SHOW!')
        }</div>
        ${teamsBannerHtml}
        <div class="podium-row">
          ${top3.map((p, idx) => {
            const c = resolveCast(p.avatar);
            const rankLabel = (isTie && p.score === topScore) ? 'CO-CAMPEÓN' : (medals[idx] || `#${idx + 1}`);
            return `
              <div class="podium-step ${idx === 0 ? 'first' : ''}" style="--seat-color:${c.color}">
                ${renderCastImg(c, 'podium-cast-img')}
                <div class="podium-pedestal">
                  <div class="podium-rank-tag">${rankLabel}</div>
                  <div class="podium-name">${escapeHtml(p.name)}</div>
                  <div class="podium-score">${(p.score || 0).toLocaleString()} PTS</div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  return `
    <div style="display:flex;flex-direction:column;align-items:center;gap:14px;width:100%;">
      <div class="game-banner-pill">TABLA DE POSICIONES — RONDA ${game.currentRound || 1}/${game.totalRounds || 3}</div>
      ${teamsBannerHtml}
      <div class="scoreboard-grid">
        ${list.map((p, idx) => {
          const c = resolveCast(p.avatar);
          const delta = p.roundDelta ?? p.lastRoundGain ?? 0;
          const teamDot = playMode === 'TEAMS' ? (p.team === 'blue' ? '🔵 ' : '🔴 ') : '';
          return `
            <div class="jb-card score-row-card" style="border-left:10px solid ${c.color};">
              <strong style="font-family:var(--font-display);font-size:1.3rem;">#${idx + 1}</strong>
              ${renderCastImg(c, 'score-row-avatar')}
              <div class="score-row-meta">
                <div class="score-row-name">${teamDot}${escapeHtml(p.name)}</div>
                ${delta > 0 ? `<div class="score-row-delta">+${delta} pts</div>` : (delta < 0 ? `<div class="score-row-delta" style="color:#dc2626;">${delta} pts</div>` : '')}
              </div>
              <div class="score-row-total">${(p.score || 0).toLocaleString()}</div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

function applyThemeClass(gameId) {
  const meta = getGameMeta(gameId);
  for (const g of GAME_CATALOG) document.body.classList.remove(g.stageClass);
  document.body.classList.add(meta.stageClass);
}

function speakHostLines(room) {
  const g = room.game;
  if (!g) return;
  const sig = `${g.gameId}:${g.phase}:${g.currentRound}:${g.currentDuel?.duelIndex || 0}`;
  if (sig === state.lastVoiceKey) return;
  state.lastVoiceKey = sig;

  const tut = g.tutorial || g.howToPlay;
  let line = '';
  if (g.phase === 'HOW_TO_PLAY' && tut?.hostNarration) {
    line = tut.hostNarration;
  } else if (g.phase === 'INTRO' && g.question) {
    line = g.question;
  } else if (g.phase === 'INTRO' && g.topic) {
    line = `Ronda de telepatía. El psíquico es ${g.senderName || 'uno de ustedes'}.`;
  } else if (g.phase === 'SPECTRUM' && g.emitterClue) {
    line = `La señal del psíquico es: ${g.emitterClue}. ¡Calibren sus diales!`;
  } else if (g.phase === 'EXPLOSION' && g.explodedPlayerName) {
    partyAudio.playSfx('boom');
    line = `¡Kaboom! La bomba explotó en manos de ${g.explodedPlayerName}.`;
  } else if (g.phase === 'VOTING' && g.currentDuel?.promptText) {
    line = g.currentDuel.promptText;
  } else if (g.phase === 'AI_JUDGING' && g.currentDuel?.aiJudgement?.commentary) {
    line = g.currentDuel.aiJudgement.commentary;
  } else if (g.phase === 'REVEAL' && g.aiCommentary) {
    line = g.aiCommentary;
  } else if (g.aiCommentary && g.phase !== 'RESULTS') {
    line = g.aiCommentary;
  } else if (g.phase === 'PODIUM') {
    partyAudio.playSfx('fanfare');
    const champ = (g.leaderboard || g.podium || [])[0];
    if (champ) line = `¡Se cierra el telón! ¡Felicidades a ${champ.name} en la cima del podio!`;
  }

  if (line) {
    const cleanLine = String(line).trim();
    // Never repeat the exact same line across consecutive phases (e.g. REVEAL -> RESULTS)
    if (cleanLine === state.lastSpokenText && (Date.now() - state.lastSpokenAt) < 18000) {
      return;
    }
    state.lastSpokenText = cleanLine;
    state.lastSpokenAt = Date.now();
    partyAudio.speak(cleanLine, sig);
  }
  // IMPORTANT: Do NOT call stopSpeech() when entering a silent phase (ANSWERING/CLUES_1/etc.)
  // so the host always finishes their sentence naturally without being chopped mid-word!
}

function renderRoom(room) {
  state.room = room;
  const activeGameId = room.game?.gameId || room.selectedGameId || 'duelo-ocurrencias';
  const meta = getGameMeta(activeGameId);
  applyThemeClass(activeGameId);

  const inLobby = room.status === 'LOBBY' || !room.game;

  // Reset stale host bubble/audio when returning to Lobby or switching games
  if ((inLobby && !state.lastInLobby) || (!inLobby && activeGameId !== state.lastActiveGameId)) {
    state.lastVoiceKey = '';
    state.lastSpokenText = '';
    state.lastSpokenAt = 0;
    partyAudio.stopSpeech();
    els.hostSubtitleText.textContent = '';
    els.hostBubble.classList.add('hidden');
  }
  state.lastInLobby = inLobby;
  state.lastActiveGameId = activeGameId;

  if (room.hostPersonality && els.personalitySelect.value !== room.hostPersonality) {
    const exists = Array.from(els.personalitySelect.options).some(o => o.value === room.hostPersonality);
    if (exists) els.personalitySelect.value = room.hostPersonality;
  }
  els.lobbyView.classList.toggle('hidden', !inLobby);
  els.gameView.classList.toggle('hidden', inLobby);
  els.skipPhaseBtn.classList.toggle('hidden', inLobby);
  els.backLobbyBtn.classList.toggle('hidden', inLobby);
  els.compactRoomChip.classList.toggle('hidden', inLobby);
  els.topbarRound.classList.toggle('hidden', inLobby);
  els.compactRoomCode.textContent = room.roomCode;

  if ((room.players || []).length > state.lastPlayerCount && inLobby) {
    partyAudio.playSfx('join');
  }
  state.lastPlayerCount = (room.players || []).length;

  if (inLobby) {
    els.topbarTitle.textContent = 'ANFITRIÓN DE FIESTAS 3.0';
    els.featuredPosterImg.src = meta.poster;
    els.featuredGameTag.textContent = meta.shortTag;
    els.featuredGameTitle.textContent = meta.title;
    els.featuredGameDesc.textContent = meta.tagline;
    els.lobbyRoomCode.textContent = room.roomCode;
    if (els.lobbyMinPlayersHint) {
      const n = (room.players || []).length;
      if (n > 0 && n < meta.minPlayers) {
        els.lobbyMinPlayersHint.textContent = `⚠️ Faltan jugadores: mínimo ${meta.minPlayers} (actual: ${n}).`;
      } else if (n <= 2 && meta.modes.includes('1V1')) {
        els.lobbyMinPlayersHint.textContent = 'Modo automático 1 vs 1 activo (si entra alguien más cambia solo a Todos vs Todos).';
      } else if (n === 3) {
        els.lobbyMinPlayersHint.textContent = 'Modo automático Todos contra Todos para 3 jugadores (a partir de 4 se desbloquean Equipos).';
      } else {
        els.lobbyMinPlayersHint.textContent = meta.minPlayers >= 3
          ? `Juego grupal (${meta.minPlayers}+ jugadores).`
          : `Adapta 1v1 (2 jug.), FFA (3+ jug.) o Equipos (4+ jug.) automáticamente.`;
      }
    }
    renderAudiencePills(room.audience || 'familia');
    renderModePills(room);
    renderPackGrid(activeGameId);
    renderCastSeats(room);
    els.stageTimerBar.classList.add('hidden');
    return;
  }

  // Active Game
  const g = room.game;
  els.topbarTitle.textContent = meta.title.toUpperCase();
  if (g.currentRound && g.totalRounds) {
    els.topbarRound.textContent = `RONDA ${g.currentRound}/${g.totalRounds}${g.isDoublePoints ? ' • X2' : ''}`;
  }

  const timer = Number(g.timer || 0);
  els.stageTimerBar.classList.toggle('hidden', timer <= 0);
  els.stageTimerBar.classList.toggle('urgent', timer > 0 && timer <= 5);
  els.stageTimerNum.textContent = String(timer).padStart(2, '0');

  if (g.phase === 'HOW_TO_PLAY') {
    els.gameStageSlot.innerHTML = renderSharedHowToPlay(g.tutorial || g.howToPlay, meta);
  } else {
    const renderer = TV_RENDERERS[g.gameId];
    if (renderer) {
      els.gameStageSlot.innerHTML = renderer(g, { renderSharedPodiumOrResults, room });
    }
  }

  speakHostLines(room);
}

let lastReactionSfxAt = 0;

// Spawn floating character sticker reactions from phones
function spawnFloatingReaction({ emoji, emoteId, playerName, avatar }) {
  if (!els.reactionLayer) return;
  const c = resolveCast(avatar);
  const resolvedEmoteId = emoteId || (
    emoji === '😂' ? 'laugh' :
    emoji === '🔥' ? 'fire' :
    emoji === '👏' ? 'clap' :
    emoji === '🤯' ? 'shock' :
    emoji === '💀' ? 'dead' :
    emoji === '🧐' ? 'sus' : 'laugh'
  );

  const node = document.createElement('div');
  node.className = 'floating-reaction';
  node.style.left = `${10 + Math.random() * 74}%`;
  node.style.setProperty('--react-color', c.color || '#ffd60a');
  node.innerHTML = `
    <div class="floating-reaction-sticker">
      ${renderCharacterEmoteSvg(c.id || 'crimson', resolvedEmoteId, 74)}
    </div>
    ${playerName ? `<span class="floating-reaction-sender">${escapeHtml(playerName)}</span>` : ''}
  `;
  els.reactionLayer.appendChild(node);

  const now = Date.now();
  if (now - lastReactionSfxAt > 140) {
    lastReactionSfxAt = now;
    try { partyAudio.playSfx('pop'); } catch (_) {}
  }

  setTimeout(() => node.remove(), 3200);
}

// Button Bindings
function updateAudioButtonUi() {
  if (!partyAudio.ttsEnabled) {
    els.toggleAudioBtn.textContent = '🔇 SILENCIO';
    els.toggleAudioBtn.classList.remove('needs-unlock');
  } else if (partyAudio.autoplayBlocked) {
    els.toggleAudioBtn.textContent = '🔊 ACTIVAR VOZ';
    els.toggleAudioBtn.classList.add('needs-unlock');
  } else {
    els.toggleAudioBtn.textContent = '🔊 VOZ ON';
    els.toggleAudioBtn.classList.remove('needs-unlock');
  }
}

partyAudio.setAutoplayBlockedListener(() => updateAudioButtonUi());

els.toggleAudioBtn.addEventListener('click', () => {
  const wasBlocked = partyAudio.autoplayBlocked;
  partyAudio.unlock();
  if (wasBlocked && partyAudio.ttsEnabled) {
    updateAudioButtonUi();
    return;
  }
  partyAudio.ttsEnabled = !partyAudio.ttsEnabled;
  partyAudio.enabled = partyAudio.ttsEnabled;
  updateAudioButtonUi();
  if (!partyAudio.ttsEnabled) {
    partyAudio.stopSpeech();
  } else {
    const profile = partyAudio.getSelectedVoiceProfile() || { id: els.voiceSelect.value };
    const hostMeta = resolveHostByVoice(profile);
    partyAudio.speak(hostMeta.catchphrase, `unmute_${Date.now()}`);
  }
});

els.voiceSelect.addEventListener('change', () => {
  partyAudio.unlock();
  partyAudio.setSelectedVoice(els.voiceSelect.value);
  applyHostVoiceAppearance(els.voiceSelect.value, { announce: true });
});

els.personalitySelect.addEventListener('change', () => {
  socket.emit('host:set_personality', { personality: els.personalitySelect.value });
});

els.startShowBtn.addEventListener('click', () => {
  partyAudio.unlock();
  partyAudio.playSfx('fanfare');
  socket.emit('host:start_game');
});

els.skipPhaseBtn.addEventListener('click', () => {
  partyAudio.unlock();
  partyAudio.playSfx('pop');
  socket.emit('host:skip_timer');
});

els.backLobbyBtn.addEventListener('click', () => {
  partyAudio.stopSpeech();
  socket.emit('host:restart_game');
});

let activeHostRoomCode = null;

// Socket Listeners
socket.on('connect', () => {
  socket.emit('host:create_room', {
    reclaimCode: activeHostRoomCode,
    frontendOrigin: window.location.origin,
    backendUrl: BACKEND_URL
  }, (res) => {
    if (res?.roomCode) activeHostRoomCode = res.roomCode;
    if (res?.qrCodeDataUrl) els.lobbyQrImg.src = res.qrCodeDataUrl;
    if (res?.joinUrl) els.joinUrlLabel.textContent = res.joinUrl.replace(/^https?:\/\//, '');
    if (res?.state) renderRoom(res.state);
    else if (res?.roomCode) fetchQr(res.roomCode);
  });
});

socket.on('host:state_update', (publicState) => {
  renderRoom(publicState);
});

socket.on('host:timer_tick', ({ timer }) => {
  const n = Number(timer || 0);
  els.stageTimerBar.classList.toggle('hidden', n <= 0);
  els.stageTimerBar.classList.toggle('urgent', n > 0 && n <= 5);
  els.stageTimerNum.textContent = String(n).padStart(2, '0');
  if (n > 0 && n <= 5) partyAudio.playSfx('tick');
});

socket.on('host:player_reaction', (payload) => {
  spawnFloatingReaction(payload);
});

initVoices();
