/**
 * sound.js
 * Sintetizador de efectos de sonido con Web Audio API para Smart Parking.
 * Sin dependencias externas, con control de activación/desactivación y deduplicación por evento.
 */

const SoundManager = (function () {
  const STORAGE_KEY = 'smart_parking_sound_enabled';
  const RECENT_EVENT_TTL_MS = 2500;
  const MIN_COOLDOWN_MS = 160;

  let audioCtx = null;
  let enabled = true;
  const playedEvents = new Map();
  const lastPlayedByType = new Map();

  function loadPreference() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved !== null) {
        enabled = saved === 'true';
      }
    } catch (e) {
      enabled = true;
    }
  }

  function savePreference() {
    try {
      localStorage.setItem(STORAGE_KEY, String(enabled));
    } catch (e) {
      // Ignorar si el almacenamiento está restringido
    }
  }

  function ensureContext() {
    if (!enabled) return null;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;

    if (!audioCtx) {
      audioCtx = new AudioContextClass();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function cleanupExpiredEvents(now) {
    for (const [key, ts] of playedEvents.entries()) {
      if (now - ts > RECENT_EVENT_TTL_MS) {
        playedEvents.delete(key);
      }
    }
  }

  /**
   * Evita reproducir sonidos repetidos por un mismo evento o ráfagas idénticas.
   */
  function shouldPlay(soundType, eventKey) {
    if (!enabled) return false;

    const now = Date.now();
    cleanupExpiredEvents(now);

    if (eventKey) {
      const dedupKey = `${soundType}:${eventKey}`;
      if (playedEvents.has(dedupKey)) {
        return false;
      }
      playedEvents.set(dedupKey, now);
    }

    const lastTs = lastPlayedByType.get(soundType) || 0;
    if (now - lastTs < MIN_COOLDOWN_MS) {
      return false;
    }
    lastPlayedByType.set(soundType, now);
    return true;
  }

  function playTone({
    freq = 440,
    endFreq = null,
    duration = 0.14,
    delay = 0,
    type = 'sine',
    volume = 0.11
  }) {
    const ctx = ensureContext();
    if (!ctx) return;

    const startTime = ctx.currentTime + delay;
    const stopTime = startTime + duration;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), stopTime);
    }

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(startTime);
    osc.stop(stopTime + 0.02);
  }

  function init() {
    loadPreference();
    syncToggleUI();

    const unlock = () => {
      if (enabled) ensureContext();
    };
    document.addEventListener('pointerdown', unlock, { once: true, passive: true });
    document.addEventListener('keydown', unlock, { once: true, passive: true });
  }

  function syncToggleUI() {
    const btn = document.getElementById('btn-sound-toggle');
    if (!btn) return;

    btn.setAttribute('aria-pressed', String(enabled));
    btn.classList.toggle('sound-on', enabled);
    btn.classList.toggle('sound-off', !enabled);
    btn.title = enabled ? 'Silenciar efectos de sonido' : 'Activar efectos de sonido';

    const iconEl = btn.querySelector('.sound-icon');
    const labelEl = btn.querySelector('.sound-label');
    if (iconEl) iconEl.textContent = enabled ? '🔊' : '🔇';
    if (labelEl) labelEl.textContent = enabled ? 'Sonido ON' : 'Sonido OFF';
  }

  function setEnabled(nextEnabled) {
    enabled = Boolean(nextEnabled);
    savePreference();
    syncToggleUI();
    if (enabled) {
      ensureContext();
      playNotification(`toggle-on-${Date.now()}`);
    }
    return enabled;
  }

  function toggle() {
    return setEnabled(!enabled);
  }

  function isEnabled() {
    return enabled;
  }

  /**
   * Ingreso de vehículo (secuencia S1 -> S2): tono ascendente futurista.
   */
  function playVehicleEntry(eventKey) {
    if (!shouldPlay('vehicle_entry', eventKey)) return;
    playTone({ freq: 523.25, duration: 0.11, delay: 0, type: 'triangle', volume: 0.12 });
    playTone({ freq: 659.25, duration: 0.12, delay: 0.09, type: 'triangle', volume: 0.12 });
    playTone({ freq: 880, duration: 0.18, delay: 0.18, type: 'sine', volume: 0.11 });
  }

  /**
   * Salida de vehículo (secuencia S2 -> S1): tono descendente suave.
   */
  function playVehicleExit(eventKey) {
    if (!shouldPlay('vehicle_exit', eventKey)) return;
    playTone({ freq: 783.99, duration: 0.11, delay: 0, type: 'sine', volume: 0.11 });
    playTone({ freq: 587.33, duration: 0.12, delay: 0.09, type: 'sine', volume: 0.11 });
    playTone({ freq: 440, duration: 0.18, delay: 0.18, type: 'triangle', volume: 0.1 });
  }

  /**
   * Apertura física confirmada de la barrera.
   */
  function playBarrierOpen(eventKey) {
    if (!shouldPlay('barrier_open', eventKey)) return;
    playTone({ freq: 240, endFreq: 560, duration: 0.24, delay: 0, type: 'sawtooth', volume: 0.065 });
    playTone({ freq: 740, duration: 0.14, delay: 0.18, type: 'sine', volume: 0.12 });
    playTone({ freq: 987.77, duration: 0.18, delay: 0.27, type: 'sine', volume: 0.11 });
  }

  /**
   * Cierre físico confirmado de la barrera.
   */
  function playBarrierClose(eventKey) {
    if (!shouldPlay('barrier_close', eventKey)) return;
    playTone({ freq: 520, endFreq: 210, duration: 0.24, delay: 0, type: 'sawtooth', volume: 0.065 });
    playTone({ freq: 392, duration: 0.12, delay: 0.18, type: 'triangle', volume: 0.11 });
    playTone({ freq: 293.66, duration: 0.16, delay: 0.27, type: 'triangle', volume: 0.11 });
  }

  /**
   * Notificación informativa / confirmación ligera.
   */
  function playNotification(eventKey) {
    if (!shouldPlay('notification', eventKey)) return;
    playTone({ freq: 660, duration: 0.08, delay: 0, type: 'sine', volume: 0.075 });
    playTone({ freq: 880, duration: 0.1, delay: 0.07, type: 'sine', volume: 0.07 });
  }

  /**
   * Recuperación de sensor a libre.
   */
  function playRecovery(eventKey) {
    if (!shouldPlay('recovery', eventKey)) return;
    playTone({ freq: 587.33, duration: 0.1, delay: 0, type: 'sine', volume: 0.09 });
    playTone({ freq: 880, duration: 0.16, delay: 0.09, type: 'sine', volume: 0.1 });
  }

  /**
   * Error / falla de sensor o rechazo de barrera.
   */
  function playError(eventKey) {
    if (!shouldPlay('error', eventKey)) return;
    playTone({ freq: 260, endFreq: 190, duration: 0.14, delay: 0, type: 'square', volume: 0.075 });
    playTone({ freq: 220, endFreq: 150, duration: 0.18, delay: 0.16, type: 'square', volume: 0.08 });
  }

  return {
    init,
    toggle,
    setEnabled,
    isEnabled,
    syncToggleUI,
    playVehicleEntry,
    playVehicleExit,
    playBarrierOpen,
    playBarrierClose,
    playNotification,
    playRecovery,
    playError
  };
})();
