import { escapeHtml } from '/shared/cast.js';

export function renderPactoController(g, { stage, socket, shouldSkipRedraw, renderWaitCard }) {
  const rivalsText = (g.opponents || []).join(' y ') || 'tu rival';

  if (g.phase === 'NEGOTIATION') {
    if (shouldSkipRedraw(`NEG:${g.currentRound}:${g.mySignal || ''}`)) return;
    const signals = g.quickSignals || [];
    stage.innerHTML = `
      <div class="ctrl-card">
        <span class="jb-pill" style="background:#10b981;color:#fff;">MESA CON ${escapeHtml(rivalsText)}</span>
        <h2 style="margin-top:6px;">🤝 Manda una señal (o engaño)</h2>
        <div class="ctrl-options-list" style="margin-top:10px;">
          ${signals.map(sig => `
            <button type="button" class="ctrl-choice-btn pacto-sig-btn" data-sig="${escapeHtml(sig)}" style="${g.mySignal === sig ? 'background:var(--jb-gold);' : ''}">
              <span>${escapeHtml(sig)}</span>
            </button>
          `).join('')}
        </div>
      </div>
    `;
    stage.querySelectorAll('.pacto-sig-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        socket.emit('player:submit_pacto_signal', { signal: btn.dataset.sig });
      });
    });
    return;
  }

  if (g.phase === 'DECISION') {
    if (g.hasDecided) {
      if (shouldSkipRedraw(`DEC_DONE:${g.currentRound}:${g.myChoice}`)) return;
      stage.innerHTML = renderWaitCard(
        g.myChoice === 'COOPERAR' ? '🤝 Elegiste COOPERAR' : '🗡️ Elegiste TRAICIONAR',
        'Decisión sellada en secreto. Esperando al resto de tu mesa...'
      );
      return;
    }
    if (shouldSkipRedraw(`DEC:${g.currentRound}`)) return;
    stage.innerHTML = `
      <div class="ctrl-card" style="text-align:center;">
        <span class="jb-pill">BOTE: ${g.vault?.basePot || 1000} PTS vs ${escapeHtml(rivalsText)}</span>
        <h2 style="margin-top:8px;">⚖️ ¿Cuál es tu jugada secreta?</h2>
        <div style="display:grid;grid-template-columns:1fr;gap:12px;margin-top:14px;">
          <button type="button" id="pactoCoopBtn" class="jb-btn" style="background:#10b981;color:#fff;padding:18px;font-size:1.15rem;">
            🤝 COOPERAR (Repartir en paz)
          </button>
          <button type="button" id="pactoBetrayBtn" class="jb-btn" style="background:#ef4444;color:#fff;padding:18px;font-size:1.15rem;">
            🗡️ TRAICIONAR (Robar todo +${g.vault?.betrayBonus || 200})
          </button>
        </div>
      </div>
    `;
    document.getElementById('pactoCoopBtn')?.addEventListener('click', () => {
      socket.emit('player:submit_pacto_choice', { choice: 'COOPERAR' });
    });
    document.getElementById('pactoBetrayBtn')?.addEventListener('click', () => {
      socket.emit('player:submit_pacto_choice', { choice: 'TRAICIONAR' });
    });
    return;
  }

  if (g.phase === 'REVEAL') {
    if (shouldSkipRedraw(`REV:${g.currentRound}:${g.roundDelta}`)) return;
    stage.innerHTML = renderWaitCard(
      g.outcomeText || '💥 Cartas reveladas',
      `Tu balance en esta bóveda: ${g.roundDelta >= 0 ? `+${g.roundDelta}` : g.roundDelta} PTS.`
    );
    return;
  }

  if (g.phase === 'RESULTS') {
    if (shouldSkipRedraw(`RESULTS:${g.currentRound}`)) return;
    stage.innerHTML = renderWaitCard('🏆 Marcador actualizado', 'Observa la clasificación en la TV.');
    return;
  }
  if (shouldSkipRedraw(`RES:${g.phase}:${g.currentRound}`)) return;
  stage.innerHTML = renderWaitCard('🏆 Marcador actualizado', 'Observa la clasificación en la TV.');
}
