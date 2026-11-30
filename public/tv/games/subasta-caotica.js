import { resolveCast, renderCastImg, escapeHtml } from '/shared/cast.js';

export function renderSubastaTv(g, { renderSharedPodiumOrResults }) {
  if (g.phase === 'RESULTS' || g.phase === 'PODIUM') {
    return renderSharedPodiumOrResults(g);
  }

  const isPreview = g.phase === 'PREVIEW';
  const isBidding = g.phase === 'BIDDING';
  const isReveal = g.phase === 'REVEAL';
  const item = g.item || {};
  const players = g.leaderboard || [];

  return `
    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:14px;">
      <div class="game-banner-pill" style="background:#7c3aed;">
        🔨 LOTE ${g.currentRound}/${g.totalRounds}${g.isDoublePoints ? ' • 🔥 DOBLE VALOR' : ''} • ${isReveal && g.spyName ? `🕵️ EL ESPÍA ERA: ${escapeHtml(g.spyName)}` : '🕵️ ESPÍA SECRETO INFILTRADO'}
      </div>

      <article class="jb-card big-prompt-card" style="background:${isReveal && item.isTrap ? '#fee2e2' : '#fffdf7'};padding:26px 34px;text-align:center;max-width:760px;">
        <div style="font-size:3.2rem;line-height:1;">${escapeHtml(item.emoji || '💼')}</div>
        <h2 style="margin-top:8px;">${escapeHtml(item.name || 'Cofre Misterioso')}</h2>
        <div style="margin-top:8px;">
          ${isReveal ? `
            <span class="jb-pill" style="background:${item.isTrap ? '#ef4444' : '#059669'};color:#fff;font-size:1.1rem;">
              ${item.isTrap ? `🧨 ¡ERA TRAMPA! (${item.value} PTS)` : `💎 ¡TESORO REAL! (+${item.value} PTS)`}
            </span>
          ` : `
            <span class="jb-pill" style="background:var(--jb-gold);font-size:0.95rem;">
              Valor estimado: ${escapeHtml(item.publicRange || '-300 a +900 PTS')}
            </span>
          `}
        </div>
        ${isPreview ? `<p style="margin-top:10px;font-weight:700;color:#475569;">Solo el Espía ve si adentro hay tesoro o dinamita...</p>` : ''}
        ${isBidding ? `<p style="margin-top:10px;font-weight:700;color:#475569;">Envía tu puja cerrada desde el celular.</p>` : ''}
      </article>

      <div class="progress-cast-strip">
        ${players.map(p => {
          const c = resolveCast(p.avatar);
          const badge = isReveal
            ? (p.isWinnerOfLot ? `🏆 $${p.bidAmount}` : `$${p.bidAmount ?? 0}`)
            : (p.hasBid ? '📩 LISTO' : `💰 $${p.credits ?? 0}`);
          return `
            <div class="cast-status-chip ${p.hasBid || p.isWinnerOfLot ? 'done' : ''}">
              ${renderCastImg(c)}
              <span>${escapeHtml(p.name)}</span>
              <strong>${badge}</strong>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}
