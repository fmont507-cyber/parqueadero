/**
 * dashboard.js
 * Módulo de visualización del plano 2D, resumen de plazas y control de barrera.
 */

const Dashboard = (function () {
  const currentSpotsState = {};
  let stayTimerInterval = null;

  function init() {
    startStayTimer();
  }

  /**
   * Actualiza el resumen de disponibilidad (Total, Libres, Ocupadas, Error).
   */
  function updateSummary(summary) {
    if (!summary) return;

    const countTotal = document.getElementById('count-total');
    const countFree = document.getElementById('count-free');
    const countOccupied = document.getElementById('count-occupied');
    const countError = document.getElementById('count-error');

    const barFree = document.getElementById('bar-free');
    const barOccupied = document.getElementById('bar-occupied');
    const barError = document.getElementById('bar-error');

    const freePctEl = document.getElementById('count-free-pct');
    const occPctEl = document.getElementById('count-occupied-pct');

    const total = summary.total || 4;
    const free = summary.free !== undefined ? summary.free : 0;
    const occupied = summary.occupied !== undefined ? summary.occupied : 0;
    const error = summary.error !== undefined ? summary.error : 0;

    if (countTotal) countTotal.textContent = total;
    if (countFree) countFree.textContent = free;
    if (countOccupied) countOccupied.textContent = occupied;
    if (countError) countError.textContent = error;

    const freePercent = Math.round((free / total) * 100);
    const occPercent = Math.round((occupied / total) * 100);
    const errPercent = Math.round((error / total) * 100);

    if (barFree) barFree.style.width = `${freePercent}%`;
    if (barOccupied) barOccupied.style.width = `${occPercent}%`;
    if (barError) barError.style.width = `${errPercent}%`;

    if (freePctEl) freePctEl.textContent = `${freePercent}% disponible`;
    if (occPctEl) occPctEl.textContent = `${occPercent}% en uso`;
  }

  /**
   * Actualiza el plano 2D de las cuatro plazas (P1..P4).
   */
  function updateSpots(spots) {
    if (!spots) return;

    Object.keys(spots).forEach((spotId) => {
      const spot = spots[spotId];
      if (!spot) return;

      currentSpotsState[spotId] = spot;

      const bayEl = document.getElementById(`bay-${spotId}`);
      const badgeEl = document.getElementById(`badge-${spotId}`);
      const stayEl = document.getElementById(`stay-${spotId}`);

      if (!bayEl || !badgeEl) return;

      // Limpiar clases previas
      bayEl.classList.remove('free', 'occupied', 'error');
      badgeEl.classList.remove('free', 'occupied', 'error');

      if (spot.status === 0) {
        // LIBRE (0)
        bayEl.classList.add('free');
        badgeEl.classList.add('free');
        badgeEl.textContent = 'LIBRE';
        if (stayEl) stayEl.textContent = '--';
      } else if (spot.status === 1) {
        // OCUPADA (1)
        bayEl.classList.add('occupied');
        badgeEl.classList.add('occupied');
        badgeEl.textContent = 'OCUPADA';
        if (stayEl) {
          stayEl.textContent = spot.currentStayDurationFormatted || formatStayTime(spot.occupiedSince);
        }
      } else {
        // ERROR / DESCONOCIDO (-1)
        // Regla estricta: Una plaza con error NUNCA debe mostrarse como libre
        bayEl.classList.add('error');
        badgeEl.classList.add('error');
        badgeEl.textContent = 'FALLA SENSOR';
        if (stayEl) stayEl.textContent = 'Error';
      }
    });
  }

  /**
   * Actualiza el mecanismo visual y el panel de control de la barrera.
   */
  function updateBarrier(barrier) {
    if (!barrier) return;

    const armEl = document.getElementById('barrier-visual-arm');
    const ledEl = document.getElementById('barrier-visual-led');
    const captionEl = document.getElementById('barrier-visual-caption');

    const physicalBadge = document.getElementById('barrier-physical-status');
    const processBadge = document.getElementById('barrier-process-status');

    const btnOpen = document.getElementById('btn-open-barrier');
    const btnClose = document.getElementById('btn-close-barrier');

    const step1 = document.getElementById('step-1');
    const step2 = document.getElementById('step-2');
    const step3 = document.getElementById('step-3');
    const line1 = document.getElementById('step-line-1');
    const line2 = document.getElementById('step-line-2');

    // 1. Manejo del brazo visual y LED en el plano 2D
    if (armEl && ledEl && captionEl) {
      armEl.classList.remove('opened', 'closed', 'moving');
      ledEl.classList.remove('open', 'moving', 'closed');

      if (barrier.physicalState === 'OPENED') {
        armEl.classList.add('opened');
        ledEl.classList.add('open');
        captionEl.textContent = 'BARRERA ABIERTA (FÍSICA)';
      } else if (barrier.physicalState === 'MOVING' || barrier.isMoving || barrier.commandProcessState === 'DISPATCHED_TO_ESP32') {
        armEl.classList.add('moving');
        ledEl.classList.add('moving');
        captionEl.textContent = 'ORDEN ENVIADA A ESP32...';
      } else {
        armEl.classList.add('closed');
        ledEl.classList.add('closed');
        captionEl.textContent = 'BARRERA CERRADA';
      }
    }

    // 2. Manejo de etiquetas de estado
    if (physicalBadge) {
      physicalBadge.classList.remove('opened', 'closed', 'moving');
      if (barrier.physicalState === 'OPENED') {
        physicalBadge.classList.add('opened');
        physicalBadge.textContent = 'ABIERTA (CONFIRMADA)';
      } else if (barrier.physicalState === 'MOVING' || barrier.commandProcessState === 'DISPATCHED_TO_ESP32') {
        physicalBadge.classList.add('moving');
        physicalBadge.textContent = 'PENDIENTE CONFIRMACIÓN ESP32';
      } else if (barrier.physicalState === 'ERROR') {
        physicalBadge.classList.add('moving');
        physicalBadge.textContent = 'FALLA EN MECANISMO';
      } else {
        physicalBadge.classList.add('closed');
        physicalBadge.textContent = 'CERRADA';
      }
    }

    if (processBadge) {
      processBadge.classList.remove('idle', 'moving');
      switch (barrier.commandProcessState) {
        case 'REQUESTED':
          processBadge.textContent = '1. ORDEN SOLICITADA';
          processBadge.classList.add('moving');
          break;
        case 'DISPATCHED_TO_ESP32':
          processBadge.textContent = '2. ENVIADA A ESP32';
          processBadge.classList.add('moving');
          break;
        case 'CONFIRMED':
        case 'IDLE':
          processBadge.textContent = '3. EN ESPERA / CONFIRMADA';
          processBadge.classList.add('idle');
          break;
        default:
          processBadge.textContent = barrier.commandProcessState || 'LISTO';
      }
    }

    // 3. Manejo de las 3 fases del protocolo (Stepper)
    const activeCmd = barrier.activeCommand;
    const phase = activeCmd ? activeCmd.phase : (barrier.physicalState === 'OPENED' || barrier.physicalState === 'CLOSED' ? 'CONFIRMED_BY_HARDWARE' : 'IDLE');

    [step1, step2, step3].forEach(step => {
      if (step) step.classList.remove('active', 'confirmed');
    });
    if (line1) line1.classList.remove('active');
    if (line2) line2.classList.remove('active');

    if (phase === 'REQUESTED') {
      step1?.classList.add('active');
    } else if (phase === 'DISPATCHED_TO_ESP32') {
      step1?.classList.add('confirmed');
      line1?.classList.add('active');
      step2?.classList.add('active');
    } else if (phase === 'CONFIRMED_BY_HARDWARE' || barrier.commandProcessState === 'IDLE') {
      step1?.classList.add('confirmed');
      line1?.classList.add('active');
      step2?.classList.add('confirmed');
      line2?.classList.add('active');
      step3?.classList.add('confirmed');
    }

    // 4. Habilitación de botones
    if (btnOpen) {
      btnOpen.disabled = barrier.physicalState === 'OPENED' && barrier.commandProcessState === 'IDLE';
    }
    if (btnClose) {
      btnClose.disabled = barrier.physicalState === 'CLOSED' && barrier.commandProcessState === 'IDLE';
    }
  }

  /**
   * Temporizador en vivo para actualizar segundos transcurridos de vehículos
   */
  function startStayTimer() {
    if (stayTimerInterval) clearInterval(stayTimerInterval);

    stayTimerInterval = setInterval(() => {
      Object.keys(currentSpotsState).forEach((spotId) => {
        const spot = currentSpotsState[spotId];
        if (spot && spot.status === 1 && spot.occupiedSince) {
          const stayEl = document.getElementById(`stay-${spotId}`);
          if (stayEl) {
            stayEl.textContent = formatStayTime(spot.occupiedSince);
          }
        }
      });
    }, 1000);
  }

  function formatStayTime(occupiedSince) {
    if (!occupiedSince) return '--';
    const seconds = Math.max(0, Math.floor((Date.now() - new Date(occupiedSince).getTime()) / 1000));
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;

    if (h > 0) return `${h}h ${m}m ${s}s`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
  }

  return {
    init,
    updateSummary,
    updateSpots,
    updateBarrier
  };
})();
