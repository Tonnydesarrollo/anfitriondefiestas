import { resolveCast, renderCastImg, escapeHtml } from '/shared/cast.js';

export function renderPactoTv(g, { renderSharedPodiumOrResults }) {
  if (g.phase === 'RESULTS' || g.phase === 'PODIUM') {
    return renderSharedPodiumOrResults(g);
  }

  const isNeg = g.phase === 'NEGOTIATION';
  const isDec = g.phase === 'DECISION';
  const isRev = g.phase === 'REVEAL';
  const pairs = g.pairs || [];

  return `
    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:14px;">
      <div class="game-banner-pill" style="background:#059669;">
        🗡️ ${escapeHtml(g.vault?.title || 'BÓVEDA')} • BOTE: ${(g.vault?.basePot || 1000).toLocaleString()} PTS
      </div>

      <article class="jb-card big-prompt-card" style="background:#fffdf7;padding:14px 24px;">
        <h2>${isNeg ? '🤝 Negocien y manden señales en vivo' : (isDec ? '⚖️ Elijan en secreto: ¿Cooperar o Traicionar?' : '💥 ¡Cartas sobre la mesa!')}</h2>
        <p style="margin-top:4px;font-weight:700;color:#475569;">${escapeHtml(g.vault?.flavor || '')}</p>
      </article>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:14px;width:100%;max-width:980px;">
        ${pairs.map((pair, idx) => `
          <article class="jb-card" style="padding:16px;background:#fffdf7;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <span class="jb-pill" style="background:#12101d;color:var(--jb-gold);">MESA ${idx + 1}</span>
              <strong>🪙 ${pair.pot} PTS</strong>
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;">
              ${(pair.members || []).map(m => {
                const c = resolveCast(m.avatar);
                const choiceBadge = isRev
                  ? `<span class="jb-pill" style="background:${m.choice === 'COOPERAR' ? '#10b981' : '#ef4444'};color:#fff;">${m.choice === 'COOPERAR' ? '🤝 COOPERÓ' : '🗡️ TRAICIONÓ'} (${m.delta >= 0 ? `+${m.delta}` : m.delta})</span>`
                  : `<span class="jb-pill" style="background:${m.hasDecided ? '#10b981' : '#e2e8f0'};color:${m.hasDecided ? '#fff' : '#334155'};">${m.hasDecided ? '🔒 SELLADO' : '⏳ PENSANDO'}</span>`;
                return `
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border:2px solid #12101d;border-radius:12px;background:#fff;">
                    <div style="display:flex;align-items:center;gap:8px;">
                      ${renderCastImg(c, 'score-row-avatar')}
                      <div>
                        <strong style="font-family:var(--font-display);">${escapeHtml(m.name)}</strong>
                        ${m.signal ? `<div style="font-size:0.78rem;font-weight:700;color:#475569;">"${escapeHtml(m.signal)}"</div>` : ''}
                      </div>
                    </div>
                    ${choiceBadge}
                  </div>
                `;
              }).join('')}
            </div>
            ${isRev && pair.outcomeText ? `
              <div style="margin-top:10px;padding:8px 12px;border-radius:10px;background:var(--jb-gold);font-weight:800;text-align:center;">
                ${escapeHtml(pair.outcomeText)}
              </div>
            ` : ''}
          </article>
        `).join('')}
      </div>
    </div>
  `;
}
