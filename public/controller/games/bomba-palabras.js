import { escapeHtml } from '/shared/cast.js';
import { partyAudio } from '/shared/audio.js';

export function renderBombaController(g, { stage, socket, shouldSkipRedraw, renderWaitCard }) {
  if (g.phase === 'INTRO') {
    const sig = `INTRO:${g.currentRound}`;
    if (shouldSkipRedraw(sig)) return;
    stage.innerHTML = renderWaitCard('💣 ¡Prepárate!', `Tema de ronda: ${g.prompt || ''}`);
    return;
  }

  if (g.phase === 'EXPLOSION' || g.phase === 'RESULTS' || g.phase === 'ROUND_RESULTS') {
    const sig = `WAIT:${g.phase}:${g.currentRound}`;
    if (shouldSkipRedraw(sig)) return;
    stage.innerHTML = renderWaitCard(
      g.phase === 'EXPLOSION' ? '💥 ¡KABOOM!' : 'Resumen de la ronda',
      'Mira la pantalla principal para ver quién sobrevivió a la explosión.'
    );
    return;
  }

  if (g.phase === 'TICKING' && !g.isMyTurn) {
    const sig = `NOTTURN:${g.currentRound}:${g.activePlayerName}:${g.bombPassCount}:${g.canVeto}:${g.lastAcceptedWord}`;
    if (shouldSkipRedraw(sig)) return;
    stage.innerHTML = `
      <div class="pad-card">
        <span class="pad-kicker">⏳ NO TIENES LA BOMBA</span>
        <h2 class="pad-prompt-title">💣 ${escapeHtml(g.activePlayerName || 'Otro jugador')} está contra el reloj</h2>
        <p class="pad-subtext">Regla activa: ${escapeHtml(g.prompt || '')}</p>
        ${g.canVeto ? `
          <div style="margin-top:6px;padding:10px;background:#fee2e2;border:var(--jb-border-thin);border-radius:12px;">
            <div style="font-size:0.84rem;font-weight:800;margin-bottom:6px;">
              ${escapeHtml(g.lastAcceptedByName)} dijo: <strong>“${escapeHtml(g.lastAcceptedWord)}”</strong>
            </div>
            <button id="bombaVetoBtn" type="button" class="jb-btn jb-btn-crimson" style="width:100%;padding:12px;">🚫 ¡FAROL / NO VALE!</button>
          </div>
        ` : ''}
      </div>
    `;
    const vetoBtn = stage.querySelector('#bombaVetoBtn');
    if (vetoBtn) {
      vetoBtn.addEventListener('click', () => {
        partyAudio.playSfx('gavel');
        vetoBtn.disabled = true;
        vetoBtn.textContent = 'VETO ENVIADO';
        socket.emit('player:bomba_veto', {});
      });
    }
    return;
  }

  const sig = `MYTURN:${g.currentRound}:${g.bombPassCount}:${g.filter || g.prompt}`;
  if (shouldSkipRedraw(sig)) return;

  stage.innerHTML = `
    <form id="bombaForm" class="pad-card" style="background:#fef3c7;border-color:#d97706;">
      <span class="pad-kicker" style="background:#dc2626;color:#fff;">💣 ¡TIENES LA BOMBA EN LAS MANOS!</span>
      <h2 class="pad-prompt-title">${escapeHtml(g.prompt || 'Escribe una palabra')}</h2>
      <input id="bombaWordInput" class="pad-text-input" maxlength="28" placeholder="${g.filter ? `Incluye "${escapeHtml(g.filter)}"...` : 'Escribe tu palabra rápido...'}" autocomplete="off" required />
      <p id="bombaErr" class="join-error hidden"></p>
      <button type="submit" class="jb-btn jb-btn-crimson" style="padding:15px;font-size:1.15rem;">🔥 ¡PASAR LA BOMBA!</button>
    </form>
  `;

  const input = stage.querySelector('#bombaWordInput');
  const errEl = stage.querySelector('#bombaErr');
  input.focus();

  stage.querySelector('#bombaForm').addEventListener('submit', (e) => {
    e.preventDefault();
    errEl.classList.add('hidden');
    const word = input.value.trim();
    if (!word) return;
    socket.emit('player:submit_bomba_word', { word }, (res) => {
      if (res && res.success === false) {
        partyAudio.playSfx('wrong');
        errEl.textContent = res.error || 'Palabra inválida, intenta otra.';
        errEl.classList.remove('hidden');
        input.select();
      } else {
        partyAudio.playSfx('correct');
      }
    });
  });
}
