import { escapeHtml } from '/shared/cast.js';
import { partyAudio } from '/shared/audio.js';

const cleanEdgeLabel = (s) => String(s || '').replace(/\s*\(\s*(0|100)%\s*\)/g, '').trim();

export function renderTelepatiaController(g, { stage, socket, shouldSkipRedraw, renderWaitCard }) {
  if (g.phase === 'INTRO') {
    const sig = `INTRO:${g.currentRound}:${g.isSender}`;
    if (shouldSkipRedraw(sig)) return;
    stage.innerHTML = renderWaitCard(
      g.isSender ? '🔮 ¡ERES EL PSÍQUICO DE ESTA RONDA!' : `📡 El Psíquico es ${g.senderName || 'alguien'}`,
      g.isSender
        ? `Tu número secreto aparecerá enseguida. Ve pensando una pista para calibrar cerca del ${g.secretTarget ?? 50}%.`
        : 'En segundos enviará una señal para que sintonices tu dial mental.'
    );
    return;
  }

  if (g.phase === 'CLUE_WRITING') {
    const sig = `CLUEW:${g.currentRound}:${g.isSender}`;
    if (shouldSkipRedraw(sig)) return;
    if (!g.isSender) {
      stage.innerHTML = renderWaitCard(
        `🔮 ${g.senderName || 'El Psíquico'} está pensando una señal...`,
        `Tema: ${g.topic || ''}`
      );
      return;
    }

    const target = g.secretTarget ?? 50;
    stage.innerHTML = `
      <form id="teleClueForm" class="pad-card" style="background:#ecfdf5;border-color:#059669;">
        <span class="pad-kicker" style="background:#059669;color:#fff;">🔮 TU OBJETIVO SECRETO ES ${target}%</span>
        <h2 class="pad-prompt-title">${escapeHtml(g.topic || '')}</h2>
        <div style="display:flex;justify-content:space-between;gap:12px;font-size:0.78rem;font-weight:900;">
          <span style="text-align:left;">0% • ${escapeHtml(cleanEdgeLabel(g.leftLabel))}</span>
          <span style="text-align:right;">100% • ${escapeHtml(cleanEdgeLabel(g.rightLabel))}</span>
        </div>
        <div style="position:relative;height:22px;border-radius:999px;border:var(--jb-border-thin);background:linear-gradient(90deg,#ffd60a 0%,#06d6a0 50%,#ff2e93 100%);">
          <div style="position:absolute;left:${target}%;top:-6px;transform:translateX(-50%);width:18px;height:30px;background:#12101d;border:2px solid #fff;border-radius:6px;"></div>
        </div>
        <input id="teleClueInput" class="pad-text-input" maxlength="55" placeholder="Pista guía (sin números)..." required />
        <p id="teleClueErr" class="join-error hidden" style="margin:0;"></p>
        <button type="submit" class="jb-btn jb-btn-primary" style="min-height:50px;padding:12px;font-size:1.05rem;">🔮 ENVIAR SEÑAL</button>
      </form>
    `;
    const errEl = stage.querySelector('#teleClueErr');
    stage.querySelector('#teleClueForm').addEventListener('submit', (e) => {
      e.preventDefault();
      errEl?.classList.add('hidden');
      const clue = stage.querySelector('#teleClueInput').value.trim();
      if (!clue) return;
      socket.emit('player:submit_telepatia_clue', { clue }, (res) => {
        if (res && res.success === false && errEl) {
          partyAudio.playSfx('wrong');
          errEl.textContent = res.error || 'Pista inválida.';
          errEl.classList.remove('hidden');
        } else {
          partyAudio.playSfx('pop');
        }
      });
    });
    return;
  }

  if (g.phase === 'SPECTRUM') {
    const sig = `SPEC:${g.currentRound}:${g.isSender}:${g.hasSubmitted}`;
    if (shouldSkipRedraw(sig)) return;
    if (g.isSender) {
      stage.innerHTML = renderWaitCard(`Tu señal: “${g.emitterClue || ''}”`, `Espera a que los demás calibren cerca de tu objetivo (${g.secretTarget}%).`);
      return;
    }
    if (g.hasSubmitted) {
      stage.innerHTML = renderWaitCard('📡 Frecuencia fijada', 'Mira la pantalla TV para descubrir el objetivo secreto.');
      return;
    }

    const startVal = g.myValue ?? 50;
    stage.innerHTML = `
      <form id="teleForm" class="pad-card">
        <span class="pad-kicker">SEÑAL: “${escapeHtml(g.emitterClue || '')}”</span>
        <h2 class="pad-prompt-title">${escapeHtml(g.topic || '')}</h2>
        <div style="display:flex;justify-content:space-between;gap:12px;font-size:0.8rem;font-weight:900;color:#475569;">
          <span style="text-align:left;">0% • ${escapeHtml(cleanEdgeLabel(g.leftLabel))}</span>
          <span style="text-align:right;">100% • ${escapeHtml(cleanEdgeLabel(g.rightLabel))}</span>
        </div>
        <div style="text-align:center;font-family:var(--font-display);font-size:2.4rem;color:var(--jb-connect-accent);" id="teleDialVal">${startVal}%</div>
        <input id="teleSlider" type="range" min="0" max="100" value="${startVal}" style="width:100%;accent-color:#06d6a0;height:40px;cursor:pointer;" />
        <button type="submit" class="jb-btn jb-btn-mint" style="min-height:50px;padding:12px;font-size:1.08rem;">📡 FIJAR SINTONÍA</button>
      </form>
    `;

    const slider = stage.querySelector('#teleSlider');
    const valReadout = stage.querySelector('#teleDialVal');
    slider.addEventListener('input', () => { valReadout.textContent = `${slider.value}%`; });
    stage.querySelector('#teleForm').addEventListener('submit', (e) => {
      e.preventDefault();
      partyAudio.playSfx('pop');
      socket.emit('player:submit_telepatia_value', { value: parseInt(slider.value, 10) });
    });
    return;
  }

  if (g.phase === 'REVEAL' || g.phase === 'RESULTS') {
    const sig = `RES:${g.phase}:${g.currentRound}`;
    if (shouldSkipRedraw(sig)) return;
    stage.innerHTML = renderWaitCard(
      g.phase === 'REVEAL' ? `🎯 Objetivo era ${g.secretTarget}%` : `🏆 Puntos: ${g.totalScore || 0}`,
      'Comprueba tu afinidad en la pantalla TV.'
    );
    return;
  }

  const sig = `WAIT:${g.phase}:${g.currentRound}`;
  if (shouldSkipRedraw(sig)) return;
  stage.innerHTML = renderWaitCard('Telepatía en vivo', 'Observa la barra de consenso en la pantalla del salón.');
}
