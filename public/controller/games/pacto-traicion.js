import { escapeHtml } from '/shared/cast.js';

export function renderPactoController(g, { stage, socket, shouldSkipRedraw, renderWaitCard }) {
  const rivalsText = (g.opponents || []).join(' y ') || 'tu rival';
  const pot = g.vault?.basePot || 800;
  const pactWin = Math.round(pot * 0.625);
  const shieldWin = Math.round(pot * 0.5625);
  const shieldCost = Math.round(pot * 0.25);
  const betraySteal = Math.round(pot * 0.875);
  const betrayFail = Math.round(pot * 0.3125);

  if (g.phase === 'NEGOTIATION') {
    if (shouldSkipRedraw(`NEG:${g.currentRound}:${g.mySignal || ''}`)) return;
    const signals = g.quickSignals || [];
    stage.innerHTML = `
      <div class="ctrl-card">
        <span class="jb-pill" style="background:#10b981;color:#fff;">MESA CON ${escapeHtml(rivalsText)}</span>
        <h2 style="margin-top:6px;">🤝 Manda una señal (o farol)</h2>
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
      const label = g.myChoice === 'PACTAR' ? '🤝 Elegiste PACTAR' : (g.myChoice === 'BLINDAR' ? '🛡️ Elegiste BLINDAR' : '🗡️ Elegiste TRAICIONAR');
      stage.innerHTML = renderWaitCard(label, 'Carta sellada en secreto. Esperando al resto de tu mesa...');
      return;
    }
    if (shouldSkipRedraw(`DEC:${g.currentRound}`)) return;
    stage.innerHTML = `
      <div class="ctrl-card" style="text-align:center;">
        <span class="jb-pill">BOTE: ${pot} PTS vs ${escapeHtml(rivalsText)}</span>
        <h2 style="margin-top:6px;">⚖️ Elige carta</h2>
        <div style="display:grid;grid-template-columns:1fr;gap:10px;margin-top:10px;text-align:left;">
          <button type="button" id="pactoCoopBtn" class="jb-btn" style="background:#059669;color:#fff;padding:12px 14px;min-height:52px;">
            <strong style="display:block;font-size:1rem;">🤝 PACTAR (+${pactWin})</strong>
            <span style="font-size:0.76rem;opacity:0.95;">Vence Pacto/Escudo • 0 si Traición</span>
          </button>
          <button type="button" id="pactoShieldBtn" class="jb-btn" style="background:#2563eb;color:#fff;padding:12px 14px;min-height:52px;">
            <strong style="display:block;font-size:1rem;">🛡️ BLINDAR (+${shieldWin})</strong>
            <span style="font-size:0.76rem;opacity:0.95;">Caza Ladrón • -${shieldCost} sin ataque</span>
          </button>
          <button type="button" id="pactoBetrayBtn" class="jb-btn" style="background:#dc2626;color:#fff;padding:12px 14px;min-height:52px;">
            <strong style="display:block;font-size:1rem;">🗡️ TRAICIONAR (+${betraySteal})</strong>
            <span style="font-size:0.76rem;opacity:0.95;">Roba Pacto • -${betrayFail} vs Escudo</span>
          </button>
        </div>
      </div>
    `;
    document.getElementById('pactoCoopBtn')?.addEventListener('click', () => {
      socket.emit('player:submit_pacto_choice', { choice: 'PACTAR' });
    });
    document.getElementById('pactoShieldBtn')?.addEventListener('click', () => {
      socket.emit('player:submit_pacto_choice', { choice: 'BLINDAR' });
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
