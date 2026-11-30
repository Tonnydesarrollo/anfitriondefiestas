import { escapeHtml } from '/shared/cast.js';

export function renderPactoController(g, { stage, socket, shouldSkipRedraw, renderWaitCard }) {
  const rivalsText = (g.opponents || []).join(' y ') || 'tu rival';
  const pot = g.vault?.basePot || 800;
  const shieldCost = Math.round(pot * 0.2);
  const pen = Math.max(g.vault?.trapPenalty || 250, Math.round(pot * 0.35));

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
        <h2 style="margin-top:8px;">⚖️ Elige tu carta secreta</h2>
        <div style="display:grid;grid-template-columns:1fr;gap:10px;margin-top:12px;text-align:left;">
          <button type="button" id="pactoCoopBtn" class="jb-btn" style="background:#10b981;color:#fff;padding:14px;">
            <strong style="display:block;font-size:1.05rem;">🤝 PACTAR (+${Math.round(pot * 0.625)} / +${Math.round(pot * 0.5)} vs Escudo)</strong>
            <span style="font-size:0.78rem;opacity:0.92;">Gana contra Pacto y contra Escudo, pero te roba un Traidor (0).</span>
          </button>
          <button type="button" id="pactoShieldBtn" class="jb-btn" style="background:#2563eb;color:#fff;padding:14px;">
            <strong style="display:block;font-size:1.05rem;">🛡️ BLINDAR (Caza ladrón: +${Math.round(pot * 0.8)})</strong>
            <span style="font-size:0.78rem;opacity:0.92;">Destruye al Traidor (-${pen}), pero cuesta -${shieldCost} si nadie ataca.</span>
          </button>
          <button type="button" id="pactoBetrayBtn" class="jb-btn" style="background:#ef4444;color:#fff;padding:14px;">
            <strong style="display:block;font-size:1.05rem;">🗡️ TRAICIONAR (Robar +${pot})</strong>
            <span style="font-size:0.78rem;opacity:0.92;">Robas todo si el rival Pacta, pero caes en negativo contra Escudo o Traición.</span>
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
