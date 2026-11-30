import { escapeHtml } from '/shared/cast.js';
import { partyAudio } from '/shared/audio.js';

export function renderFalsoController(g, { stage, socket, shouldSkipRedraw, renderWaitCard }) {
  if (g.phase === 'INTRO') {
    const sig = `INTRO:${g.currentRound}`;
    if (shouldSkipRedraw(sig)) return;
    stage.innerHTML = renderWaitCard('🥸 Prepárate para engañar', 'Lee el hecho histórico incompleto que va a aparecer.');
    return;
  }

  if (g.phase === 'LIE_WRITING') {
    const sig = `LIE:${g.currentRound}:${g.hasSubmittedLie}`;
    if (shouldSkipRedraw(sig)) return;
    if (g.hasSubmittedLie) {
      stage.innerHTML = renderWaitCard('🥸 Farol guardado', 'Espera a que los demás redacten sus mentiras.');
      return;
    }

    stage.innerHTML = `
      <form id="falsoLieForm" class="pad-card">
        <span class="pad-kicker">INVENTA UNA MENTIRA CREÍBLE</span>
        <h2 class="pad-prompt-title">${escapeHtml(g.fact || g.question || '')}</h2>
        <input id="falsoLieInput" class="pad-text-input" maxlength="60" placeholder="Completa con un dato falso..." required />
        <p id="falsoLieErr" class="join-error hidden"></p>
        <button type="submit" class="jb-btn jb-btn-primary" style="padding:14px;font-size:1.05rem;">🤥 ENVIAR FAROL</button>
      </form>
    `;

    const input = stage.querySelector('#falsoLieInput');
    const errEl = stage.querySelector('#falsoLieErr');
    stage.querySelector('#falsoLieForm').addEventListener('submit', (e) => {
      e.preventDefault();
      errEl.classList.add('hidden');
      const lie = input.value.trim();
      if (!lie) return;
      socket.emit('player:submit_falso_lie', { lie }, (res) => {
        if (res && res.success === false) {
          partyAudio.playSfx('wrong');
          errEl.textContent = res.error || 'Esa respuesta es demasiado parecida a la verdad. ¡Cambia tu farol!';
          errEl.classList.remove('hidden');
        } else {
          partyAudio.playSfx('pop');
        }
      });
    });
    return;
  }

  if (g.phase === 'TRUTH_VOTING') {
    const sig = `VOTE:${g.currentRound}:${g.hasVoted}:${g.myLike || ''}`;
    if (shouldSkipRedraw(sig)) return;
    if (g.hasVoted) {
      stage.innerHTML = renderWaitCard('🔍 Voto enviado', 'Mira en la pantalla grande cuánta gente cayó en tu mentira.');
      return;
    }

    const opts = g.selectableOptions || [];
    stage.innerHTML = `
      <div class="pad-card">
        <span class="pad-kicker">ELIGE LA VERDAD REAL (O DA 👍 AL CHISTE)</span>
        <h2 class="pad-prompt-title">${escapeHtml(g.fact || g.question || '')}</h2>
        <div class="pad-choice-stack">
          ${opts.map((txt, idx) => `
            <div style="display:flex;gap:8px;align-items:stretch;">
              <button type="button" class="jb-btn jb-btn-paper pad-choice-btn" style="flex:1;min-height:54px;" data-truth="${escapeHtml(txt)}">
                ${['A', 'B', 'C', 'D', 'E', 'F'][idx] || '•'}) ${escapeHtml(txt)}
              </button>
              <button type="button" class="jb-btn ${g.myLike === txt ? 'jb-btn-primary' : 'jb-btn-paper'}" style="width:52px;min-height:54px;padding:0;" title="Me dio risa (+50)" data-like="${escapeHtml(txt)}">👍</button>
            </div>
          `).join('')}
        </div>
      </div>
    `;
    stage.querySelectorAll('[data-truth]').forEach(btn => {
      btn.addEventListener('click', () => {
        partyAudio.playSfx('pop');
        socket.emit('player:submit_falso_vote', { choice: btn.dataset.truth });
      });
    });
    stage.querySelectorAll('[data-like]').forEach(btn => {
      btn.addEventListener('click', () => {
        partyAudio.playSfx('pop');
        socket.emit('player:submit_falso_like', { choice: btn.dataset.like });
      });
    });
    return;
  }

  if (g.phase === 'REVEAL' || g.phase === 'RESULTS' || g.phase === 'ROUND_RESULTS') {
    const sig = `RES:${g.phase}:${g.currentRound}`;
    if (shouldSkipRedraw(sig)) return;
    stage.innerHTML = renderWaitCard(
      g.phase === 'REVEAL' ? '🔍 ¡Verdad revelada!' : `🏆 Puntos: ${g.totalScore || 0}`,
      g.truth ? `La verdad era: “${g.truth}”` : 'Mira el marcador en la TV.'
    );
    return;
  }

  const sig = `WAIT:${g.phase}:${g.currentRound}`;
  if (shouldSkipRedraw(sig)) return;
  stage.innerHTML = renderWaitCard('Atento al Falso Sabio', 'Mira la pantalla TV.');
}
