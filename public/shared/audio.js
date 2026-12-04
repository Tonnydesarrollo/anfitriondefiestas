import { BACKEND_URL } from './config.js';

/**
 * Broadcast Audio & Voice Studio Host Engine
 * Combines punchy Web Audio TV foley stings with Coqui/XTTS Voice Studio narration.
 */
class PartyAudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.ttsEnabled = true;
    this.selectedVoiceId = '';
    this.voices = [];
    this.currentAudio = null;
    this.currentSource = null;
    this.onSpeakCallback = null;
    this.onAutoplayBlockedCallback = null;
    this.lastSpokenKey = '';
    this.speechToken = 0;
    this.speechHideTimer = null;
    this.speechFallbackTimer = null;
    this.ttsAbort = null;
    this.autoplayBlocked = false;
    this.pendingSpeech = null;
    this._speakingActive = false;
    this._bindAutoUnlock();
  }

  isSpeaking() {
    return this._speakingActive;
  }

  _bindAutoUnlock() {
    if (typeof document === 'undefined') return;
    const onGesture = () => { this.unlock(); };
    document.addEventListener('pointerdown', onGesture, { passive: true });
    document.addEventListener('keydown', onGesture, { passive: true });
  }

  setSpeakingListener(fn) {
    this.onSpeakCallback = fn;
  }

  setAutoplayBlockedListener(fn) {
    this.onAutoplayBlockedCallback = fn;
  }

  _emitAutoplayBlocked(blocked) {
    this.autoplayBlocked = Boolean(blocked);
    if (typeof this.onAutoplayBlockedCallback === 'function') {
      this.onAutoplayBlockedCallback(this.autoplayBlocked);
    }
  }

  _emitSpeaking(isSpeaking, subtitle = '') {
    this._speakingActive = Boolean(isSpeaking);
    if (typeof this.onSpeakCallback === 'function') {
      this.onSpeakCallback(isSpeaking, subtitle);
    }
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    const pending = this.autoplayBlocked ? this.pendingSpeech : null;
    // Clear synchronously so rapid double events (pointerdown + click) NEVER trigger twice!
    if (pending) {
      this.pendingSpeech = null;
      this._emitAutoplayBlocked(false);
    }
    const replayPending = () => {
      if (pending && this.ttsEnabled) {
        this.speak(pending.text, `${pending.dedupeKey || 'retry'}_unlocked_${Date.now()}`);
      }
    };
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().then(replayPending).catch(() => {});
    } else if (pending) {
      replayPending();
    }
  }

  setSelectedVoice(voiceId) {
    this.selectedVoiceId = String(voiceId || '');
    try {
      if (typeof localStorage !== 'undefined' && this.selectedVoiceId) {
        localStorage.setItem('anfitrion_voice_id', this.selectedVoiceId);
      }
    } catch (_) {}
  }

  getSelectedVoiceProfile() {
    if (!this.selectedVoiceId || !Array.isArray(this.voices)) return null;
    return this.voices.find(v => (v.id || v.name) === this.selectedVoiceId) || null;
  }

  async loadVoices() {
    try {
      const res = await fetch(`${BACKEND_URL}/api/voices`);
      if (!res.ok) return [];
      const data = await res.json();
      const list = Array.isArray(data) ? data : (data.profiles || data.voices || []);
      this.voices = list;
      let saved = '';
      try {
        saved = typeof localStorage !== 'undefined' ? (localStorage.getItem('anfitrion_voice_id') || '') : '';
      } catch (_) {}
      if (!this.selectedVoiceId && saved && list.some(v => (v.id || v.name) === saved)) {
        this.selectedVoiceId = saved;
      }
      if (!this.selectedVoiceId && list.length > 0) {
        const showman = list.find(v => /cookie|show|pepe|locutor|don/i.test(v.id || v.name || ''));
        this.selectedVoiceId = (showman || list[0]).id || (showman || list[0]).name || '';
      }
      return list;
    } catch (_) {
      return [];
    }
  }

  stopSpeech() {
    this.speechToken++;
    if (this.speechHideTimer) {
      clearTimeout(this.speechHideTimer);
      this.speechHideTimer = null;
    }
    if (this.speechFallbackTimer) {
      clearTimeout(this.speechFallbackTimer);
      this.speechFallbackTimer = null;
    }
    if (this.ttsAbort) {
      try { this.ttsAbort.abort(); } catch (_) {}
      this.ttsAbort = null;
    }
    if (this.currentSource) {
      try {
        this.currentSource.onended = null;
        this.currentSource.stop();
        this.currentSource.disconnect();
      } catch (_) {}
      this.currentSource = null;
    }
    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.src = '';
      } catch (_) {}
      this.currentAudio = null;
    }
    if (window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }
    this._emitSpeaking(false, '');
  }

  async _playAudioBuffer(arrayBuffer, myToken, text, dedupeKey) {
    // 1) Prefer unlocked Web AudioContext buffer playback (immune to async HTMLAudioElement autoplay blocks)
    if (this.ctx && this.ctx.state === 'running') {
      try {
        const decoded = await this.ctx.decodeAudioData(arrayBuffer.slice(0));
        if (myToken !== this.speechToken) return true;
        const src = this.ctx.createBufferSource();
        src.buffer = decoded;
        src.connect(this.ctx.destination);
        this.currentSource = src;
        this._emitAutoplayBlocked(false);
        this.pendingSpeech = null;
        src.onended = () => {
          if (this.currentSource === src) this.currentSource = null;
          if (myToken === this.speechToken) this._emitSpeaking(false, '');
        };
        src.start(0);
        return true;
      } catch (_) {
        // Fall through to HTMLAudioElement if codec decode isn't supported directly
      }
    }

    // 2) Fallback to HTMLAudioElement
    const blob = new Blob([arrayBuffer], { type: 'audio/mpeg' });
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    this.currentAudio = audio;
    audio.onended = () => {
      URL.revokeObjectURL(url);
      if (this.currentAudio === audio) this.currentAudio = null;
      if (myToken === this.speechToken) this._emitSpeaking(false, '');
    };
    audio.onerror = () => {
      URL.revokeObjectURL(url);
      if (this.currentAudio === audio) this.currentAudio = null;
      if (myToken === this.speechToken) this._emitSpeaking(false, '');
    };

    try {
      await audio.play();
      this._emitAutoplayBlocked(false);
      this.pendingSpeech = null;
      return true;
    } catch (err) {
      URL.revokeObjectURL(url);
      if (this.currentAudio === audio) this.currentAudio = null;
      if (err?.name === 'NotAllowedError') {
        this.pendingSpeech = { text, dedupeKey };
        this._emitAutoplayBlocked(true);
      }
      this.speechHideTimer = setTimeout(() => {
        if (myToken === this.speechToken) this._emitSpeaking(false, '');
      }, Math.min(4200, Math.max(1800, text.length * 42)));
      return err?.name === 'NotAllowedError';
    }
  }

  async speak(text, dedupeKey = '') {
    if (!text) return;
    if (dedupeKey && dedupeKey === this.lastSpokenKey) return;
    if (dedupeKey) this.lastSpokenKey = dedupeKey;

    this.stopSpeech();
    const myToken = this.speechToken;
    this._emitSpeaking(true, text);

    if (!this.ttsEnabled) {
      this.speechHideTimer = setTimeout(() => {
        if (myToken === this.speechToken) this._emitSpeaking(false, '');
      }, Math.min(3800, Math.max(1500, text.length * 42)));
      return;
    }

    // Attempt server Neural TTS (Voice Studio if online, or built-in Edge Neural TTS)
    try {
      const controller = new AbortController();
      this.ttsAbort = controller;
      const res = await fetch(`${BACKEND_URL}/api/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice: this.selectedVoiceId || undefined }),
        signal: controller.signal
      });
      if (myToken !== this.speechToken) return;
      if (res.ok) {
        const arrayBuffer = await res.arrayBuffer();
        if (myToken !== this.speechToken) return;
        const played = await this._playAudioBuffer(arrayBuffer, myToken, text, dedupeKey);
        if (played) return;
      }
    } catch (_) {
      if (myToken !== this.speechToken) return;
    }

    // Emergency offline fallback only if server TTS is unreachable (never fall back when token was cancelled)
    if (window.speechSynthesis) {
      try {
        const profile = this.getSelectedVoiceProfile();
        this.speechFallbackTimer = setTimeout(() => {
          this.speechFallbackTimer = null;
          if (myToken !== this.speechToken) return;
          try {
            const utter = new SpeechSynthesisUtterance(text);
            utter.lang = 'es-MX';
            utter.rate = 1.0;
            utter.pitch = 1.0;
            const sysVoices = window.speechSynthesis.getVoices?.() || [];
            const esVoices = sysVoices.filter(v => /^es/i.test(v.lang || ''));
            if (esVoices.length > 0 && profile?.gender) {
              const wantFem = String(profile.gender).toUpperCase() === 'F';
              const genderPick = esVoices.find(v =>
                wantFem ? /sabina|dalia|elvira|salome|paulina|helena|laura|monica|fem/i.test(v.name)
                        : /jorge|raul|pablo|alvaro|tomas|gonzalo|diego|carlos|male/i.test(v.name)
              );
              if (genderPick) utter.voice = genderPick;
            }
            utter.onend = () => { if (myToken === this.speechToken) this._emitSpeaking(false, ''); };
            utter.onerror = () => { if (myToken === this.speechToken) this._emitSpeaking(false, ''); };
            window.speechSynthesis.speak(utter);
          } catch (_) {}
        }, 60);
        this.speechHideTimer = setTimeout(() => {
          if (myToken === this.speechToken) this._emitSpeaking(false, '');
        }, Math.min(7000, Math.max(2200, text.length * 55)));
        return;
      } catch (_) {}
    }

    this.speechHideTimer = setTimeout(() => {
      if (myToken === this.speechToken) this._emitSpeaking(false, '');
    }, Math.min(3500, Math.max(1400, text.length * 40)));
  }

  playSfx(type = 'pop') {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const tone = (freq, dur, wave = 'triangle', vol = 0.14, delay = 0, endFreq = null) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, now + delay);
      if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, now + delay + dur);
      gain.gain.setValueAtTime(0.001, now + delay);
      gain.gain.exponentialRampToValueAtTime(vol, now + delay + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
    };

    switch (type) {
      case 'join':
        tone(523.25, 0.11, 'triangle', 0.15, 0);
        tone(659.25, 0.12, 'triangle', 0.15, 0.08);
        tone(783.99, 0.18, 'triangle', 0.18, 0.16);
        break;
      case 'tick':
        tone(920, 0.045, 'square', 0.05, 0);
        break;
      case 'fanfare':
        tone(523.25, 0.14, 'triangle', 0.16, 0);
        tone(659.25, 0.14, 'triangle', 0.16, 0.11);
        tone(783.99, 0.14, 'triangle', 0.16, 0.22);
        tone(1046.5, 0.36, 'triangle', 0.20, 0.34);
        break;
      case 'correct':
        tone(587.33, 0.1, 'triangle', 0.16, 0);
        tone(880, 0.24, 'triangle', 0.18, 0.09);
        break;
      case 'wrong':
      case 'boom':
        tone(190, 0.28, 'sawtooth', 0.18, 0, 75);
        break;
      case 'gavel':
        tone(240, 0.09, 'square', 0.18, 0, 120);
        tone(180, 0.14, 'triangle', 0.16, 0.06, 90);
        break;
      default:
        tone(660, 0.08, 'sine', 0.1, 0, 820);
    }
  }
}

export const partyAudio = new PartyAudioEngine();
