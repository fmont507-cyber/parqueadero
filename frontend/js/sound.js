/**
 * sound.js
 * Módulo de síntesis de efectos de sonido discretos mediante Web Audio API.
 * Respeta las políticas de reproducción automática del navegador (autoplay),
 * evita repeticiones por evento y permite activar/desactivar desde la interfaz.
 */

const SoundManager = (function () {
  const STORAGE_KEY = 'smart_parking_sound_enabled';
  let audioCtx = null;
  let enabled = true;
  let unlocked = false;
  const lastPlayedAt = {};
  const COOLDOWN_MS = 220;

  function init() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved !== null) {
        enabled = saved === 'true';
      }
    } catch (e) {
      enabled = true;
    }

    updateButtonUI();
    setupAutoplayUnlock();
  }

  /**
   * Desbloquea el AudioContext tras la primera interacción real del usuario
   * cumpliendo estrictamente con las restricciones de los navegadores.
   */
  function setupAutoplayUnlock() {
    const unlockHandler = () => {
      try {
        if (!audioCtx) {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (AudioCtx) {
            audioCtx = new AudioCtx();
          }
        }
        if (audioCtx && audioCtx.state === 'suspended') {
          audioCtx.resume().then(() => {
            unlocked = true;
          }).catch(() => {});
        } else if (audioCtx) {
          unlocked = true;
        }
      } catch (err) {
        console.warn('[Sound] Web Audio API no disponible:', err.message);
      }
    };

    document.addEventListener('pointerdown', unlockHandler, { once: true, passive: true });
    document.addEventListener('keydown', unlockHandler, { once: true, passive: true });
  }

  function isEnabled() {
    return enabled;
  }

  function toggle() {
    enabled = !enabled;
    try {
      localStorage.setItem(STORAGE_KEY, String(enabled));
    } catch (e) {}

    // Asegurar desbloqueo si el usuario activó manualmente mediante este clic
    if (enabled) {
      if (!audioCtx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) audioCtx = new AudioCtx();
      }
      if (audioCtx && audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      unlocked = true;
      playToneSequence('notify', [
        { freq: 880, duration: 0.07, delay: 0, gain: 0.05, type: 'sine' }
      ], true);
    }

    updateButtonUI();
    return enabled;
  }

  function updateButtonUI() {
    const btn = document.getElementById('btn-sound-toggle');
    if (!btn) return;

    const iconEl = btn.querySelector('.sound-icon');
    const textEl = btn.querySelector('.sound-label');

    btn.classList.toggle('sound-on', enabled);
    btn.classList.toggle('sound-off', !enabled);
    btn.setAttribute('aria-pressed', String(enabled));
    btn.setAttribute('title', enabled ? 'Silenciar efectos de sonido' : 'Activar efectos de sonido');

    if (iconEl) iconEl.textContent = enabled ? '🔊' : '🔇';
    if (textEl) textEl.textContent = enabled ? 'Sonido ON' : 'Silencio';
  }

  function canPlay(key, bypassCooldown = false) {
    if (!enabled) return false;
    if (!audioCtx || (!unlocked && audioCtx.state === 'suspended')) return false;

    const now = Date.now();
    if (!bypassCooldown && lastPlayedAt[key] && (now - lastPlayedAt[key]) < COOLDOWN_MS) {
      return false;
    }
    lastPlayedAt[key] = now;
    return true;
  }

  function playToneSequence(key, notes, bypassCooldown = false) {
    if (!canPlay(key, bypassCooldown)) return;

    try {
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }

      const baseTime = audioCtx.currentTime;

      notes.forEach((n) => {
        const osc = audioCtx.createOscillator();
        const gainNode = audioCtx.createGain();
        const start = baseTime + (n.delay || 0);
        const dur = n.duration || 0.12;
        const maxGain = n.gain || 0.08;

        osc.type = n.type || 'sine';
        osc.frequency.setValueAtTime(n.freq, start);
        if (n.endFreq) {
          osc.frequency.exponentialRampToValueAtTime(n.endFreq, start + dur);
        }

        // Envolvente suave para evitar clics digitales
        gainNode.gain.setValueAtTime(0.0001, start);
        gainNode.gain.exponentialRampToValueAtTime(maxGain, start + 0.015);
        gainNode.gain.exponentialRampToValueAtTime(0.0001, start + dur);

        if (n.lowpass) {
          const filter = audioCtx.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.setValueAtTime(n.lowpass, start);
          osc.connect(filter);
          filter.connect(gainNode);
        } else {
          osc.connect(gainNode);
        }

        gainNode.connect(audioCtx.destination);
        osc.start(start);
        osc.stop(start + dur + 0.02);
      });
    } catch (e) {
      // Silenciar fallos puntuales de audio sin afectar la aplicación
    }
  }

  /**
   * Sonido discreto y cálido cuando un vehículo ingresa a una plaza
   */
  function playVehicleEntry() {
    playToneSequence('entry', [
      { freq: 523.25, duration: 0.09, delay: 0, gain: 0.07, type: 'sine' },      // C5
      { freq: 659.25, duration: 0.14, delay: 0.07, gain: 0.08, type: 'sine' }    // E5
    ]);
  }

  /**
   * Sonido diferente y aireado cuando un vehículo sale de una plaza
   */
  function playVehicleExit() {
    playToneSequence('exit', [
      { freq: 783.99, duration: 0.09, delay: 0, gain: 0.07, type: 'sine' },      // G5
      { freq: 587.33, duration: 0.14, delay: 0.075, gain: 0.07, type: 'sine' }   // D5
    ]);
  }

  /**
   * Sonido ascendente moderno al confirmarse apertura de barrera
   */
  function playBarrierOpen() {
    playToneSequence('barrier_open', [
      { freq: 440, endFreq: 659.25, duration: 0.14, delay: 0, gain: 0.07, type: 'triangle', lowpass: 1800 },
      { freq: 880, duration: 0.15, delay: 0.10, gain: 0.06, type: 'sine' }
    ]);
  }

  /**
   * Sonido descendente de confirmación al cerrarse la barrera
   */
  function playBarrierClose() {
    playToneSequence('barrier_close', [
      { freq: 659.25, endFreq: 440, duration: 0.14, delay: 0, gain: 0.07, type: 'triangle', lowpass: 1600 },
      { freq: 329.63, duration: 0.15, delay: 0.10, gain: 0.06, type: 'sine' }
    ]);
  }

  /**
   * Sonido de advertencia suave cuando ocurre una falla de sensor o rechazo
   */
  function playError() {
    playToneSequence('error', [
      { freq: 349.23, duration: 0.10, delay: 0, gain: 0.08, type: 'triangle', lowpass: 950 },
      { freq: 293.66, duration: 0.16, delay: 0.12, gain: 0.08, type: 'triangle', lowpass: 900 }
    ]);
  }

  /**
   * Ping cristalino discreto para notificaciones importantes
   */
  function playNotify() {
    playToneSequence('notify', [
      { freq: 987.77, duration: 0.09, delay: 0, gain: 0.045, type: 'sine' }
    ]);
  }

  return {
    init,
    toggle,
    isEnabled,
    playVehicleEntry,
    playVehicleExit,
    playBarrierOpen,
    playBarrierClose,
    playError,
    playNotify
  };
})();
