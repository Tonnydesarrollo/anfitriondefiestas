import { resolveCast, renderCastImg, escapeHtml } from '/shared/cast.js';

export function renderFalsoTv(g, { renderSharedPodiumOrResults }) {
  if (g.phase === 'RESULTS' || g.phase === 'ROUND_RESULTS' || g.phase === 'PODIUM') {
    return renderSharedPodiumOrResults(g);
  }

  const players = g.leaderboard || [];
  const isReveal = g.phase === 'REVEAL';

  if (g.phase === 'INTRO' || g.phase === 'LIE_WRITING') {
    return `
      <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:16px;">
        <div class="game-banner-pill" style="background:#d62828;">🥸 INVENTA UNA MENTIRA CONVINCENTE${g.isDoublePoints ? ' • ¡FINAL X2!' : ''}</div>
        <article class="jb-card big-prompt-card" style="background:#f5efe0;">
          <h2>“${escapeHtml(g.fact || g.question || '')}”</h2>
        </article>
        <div class="progress-cast-strip">
          ${players.map(p => {
            const c = resolveCast(p.avatar);
            return `
              <div class="cast-status-chip ${p.hasSubmittedLie ? 'done' : ''}">
                ${renderCastImg(c)}
                <span>${escapeHtml(p.name)}</span>
                <strong>${p.hasSubmittedLie ? '✅' : '✍️'}</strong>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  if (g.phase === 'TRUTH_VOTING' || isReveal) {
    const opts = g.options || [];
    return `
      <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:12px;">
        <div class="game-banner-pill" style="background:${isReveal ? '#059669' : '#d62828'};">
          ${isReveal ? '🔍 ¡REVELACIÓN DE LA VERDAD Y LOS FAROLES!' : '🕵️ ¿CUÁL DE ESTAS ES LA VERDAD REAL?'}
        </div>
        <article class="jb-card big-prompt-card" style="padding:16px 24px;margin-bottom:2px;background:#f5efe0;">
          <h2 style="font-size:1.55rem;">“${escapeHtml(g.fact || g.question || '')}”</h2>
        </article>

        <div style="display:grid;grid-template-columns:repeat(2,minmax(260px,1fr));gap:14px;width:100%;max-width:960px;">
          ${opts.map((o, idx) => {
            const isTruth = Boolean(isReveal && o.isTruth);
            const voters = o.voters || [];
            const letter = ['A', 'B', 'C', 'D', 'E', 'F'][idx] || '•';
            return `
              <article class="jb-card" style="padding:14px 16px;background:${isTruth ? '#bbf7d0' : '#fffdf7'};border-color:${isTruth ? '#059669' : '#12101d'};">
                <div style="font-family:var(--font-display);font-size:1.22rem;line-height:1.18;"><span class="jb-pill" style="background:#12101d;color:#fff;margin-right:6px;">${letter}</span>${escapeHtml(o.text)}</div>
                ${isReveal ? `
                  <div style="margin-top:8px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                    <span class="jb-pill" style="background:${isTruth ? '#059669' : '#d62828'};color:#fff;">
                      ${escapeHtml(o.authorName || '')}
                    </span>
                    <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
                      ${o.likesCount > 0 ? `<span class="jb-pill" style="background:var(--jb-gold);">👍 ${o.likesCount}</span>` : ''}
                      ${voters.map(v => `<span title="${escapeHtml(v.name || '')}" style="display:inline-flex;width:26px;height:26px;">${renderCastImg(resolveCast(v.avatar))}</span>`).join('')}
                      <span style="font-weight:900;font-size:0.82rem;">${voters.length}</span>
                    </div>
                  </div>
                ` : ''}
              </article>
            `;
          }).join('')}
        </div>
        ${isReveal && g.aiCommentary ? `
          <div class="jb-card" style="padding:10px 18px;max-width:860px;background:var(--jb-gold);">
            <strong>🥸 ANFITRIÓN:</strong> <span style="font-weight:800;">${escapeHtml(g.aiCommentary)}</span>
          </div>
        ` : ''}
      </div>
    `;
  }

  return '';
}
