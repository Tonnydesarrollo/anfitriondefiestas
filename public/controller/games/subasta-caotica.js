import { escapeHtml } from '/shared/cast.js';

export function renderSubastaController(g, { stage, socket, shouldSkipRedraw, renderWaitCard }) {
  const spyBanner = g.isSpy
    ? `<div class="ctrl-card" style="background:#fde68a;border:3px solid #b45309;color:#12101d;margin-bottom:10px;">
        <strong style="color:#92400e;font-family:var(--font-title);">🕵️ ERES EL ESPÍA DEL LOTE</strong>
        <p style="margin-top:4px;font-weight:900;color:#12101d;font-size:1.05rem;">"${escapeHtml(g.spyClue || '')}"</p>
      </div>`
    : '';

  if (g.phase === 'PREVIEW') {
    if (shouldSkipRedraw(`PRE:${g.currentRound}:${g.isSpy}`)) return;
    stage.innerHTML = `
      ${spyBanner}
      ${renderWaitCard(
        `${g.itemEmoji || '💼'} ${g.itemName || 'Lote en exhibición'}`,
        g.isSpy
          ? '¡Usa esta información secreta para hacer farol o ganar barato!'
          : `Tienes $${g.credits ?? 0} monedas. Prepárate para pujar o dejar que caiga el rival.`
      )}
    `;
    return;
  }

  if (g.phase === 'BIDDING') {
    if (g.hasBid) {
      if (shouldSkipRedraw(`BID_DONE:${g.currentRound}:${g.myBid}`)) return;
      stage.innerHTML = `
        ${spyBanner}
        ${renderWaitCard('📩 Puja Sellada', `Ofreciste $${g.myBid ?? 0} monedas. ¡Abriendo el cofre en breve!`)}
      `;
      return;
    }

    const credits = g.credits ?? 0;
    if (shouldSkipRedraw(`BID:${g.currentRound}:${credits}:${g.isSpy}`)) return;
    const presets = [0, 100, 250, 500].filter(v => v <= credits);
    if (credits > 0 && !presets.includes(credits)) presets.push(credits);

    stage.innerHTML = `
      ${spyBanner}
      <div class="ctrl-card">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span class="jb-pill" style="background:#7c3aed;color:#fff;">🔨 PUJA CERRADA</span>
          <strong>Saldo: $${credits}</strong>
        </div>
        <h2 style="margin-top:8px;">${escapeHtml(g.itemName || '')}</h2>
        <div class="ctrl-options-list" style="margin-top:10px;">
          ${presets.map(amt => `
            <button type="button" class="ctrl-choice-btn subasta-bid-btn" data-amt="${amt}">
              <span>${amt === 0 ? '🚫 Pasar ($0)' : (amt === credits ? `🔥 ALL-IN ($${amt})` : `💰 Pujar $${amt}`)}</span>
            </button>
          `).join('')}
        </div>
      </div>
    `;
    stage.querySelectorAll('.subasta-bid-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        socket.emit('player:submit_subasta_bid', { amount: Number(btn.dataset.amt) });
      });
    });
    return;
  }

  if (g.phase === 'REVEAL') {
    if (shouldSkipRedraw(`REV:${g.currentRound}:${g.isWinnerOfLot}`)) return;
    stage.innerHTML = renderWaitCard(
      g.isWinnerOfLot ? '🔨 ¡Ganaste el lote!' : '👀 Lote adjudicado',
      `Valor real: ${g.revealedValue >= 0 ? `+${g.revealedValue}` : g.revealedValue} PTS. Saldo restante: $${g.credits ?? 0}.`
    );
    return;
  }

  if (g.phase === 'RESULTS') {
    if (shouldSkipRedraw(`RESULTS:${g.currentRound}`)) return;
    stage.innerHTML = renderWaitCard('🏆 Marcador de Subasta', `Monedas restantes: $${g.credits ?? 0}`);
    return;
  }
  if (shouldSkipRedraw(`RES:${g.phase}:${g.currentRound}`)) return;
  stage.innerHTML = renderWaitCard('🏆 Marcador de Subasta', `Monedas restantes: $${g.credits ?? 0}`);
}
