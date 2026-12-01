/**
 * dashboard.js
 * Módulo de visualización del plano 2D cenital, acceso único bidireccional (S1/S2 bajo piso),
 * resumen de plazas, telemetría IoT y control sincronizado de barrera (3 fases).
 */

const Dashboard = (function () {
  const currentSpotsState = {};
  let currentBarrierState = null;
  let barrierRequestInFlight = false;
  let stayTimerInterval = null;
  let sequenceTimers = [];

  // Seguimiento para evitar falsas confirmaciones o sonidos repetidos de barrera
  let hasHydratedBarrier = false;
  let lastNotifiedBarrierSignature = null;

  function init() {
    startStayTimer();
  }

  function getBarrierState() {
    return currentBarrierState;
  }

  function setBarrierRequestInFlight(inFlight) {
    barrierRequestInFlight = Boolean(inFlight);
    syncBarrierButtons();
  }

  function showBarrierError(message) {
    const errorBanner = document.getElementById('barrier-error-banner');
    const errorText = document.getElementById('barrier-error-text');
    if (errorBanner && errorText) {
      errorText.textContent = message || 'Error en operación de barrera.';
      errorBanner.style.display = 'flex';
    }
  }

  function clearBarrierError() {
    const errorBanner = document.getElementById('barrier-error-banner');
    if (errorBanner) {
      errorBanner.style.display = 'none';
    }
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
    const globalOccLabel = document.getElementById('global-occupancy-label');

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

    if (freePctEl) freePctEl.textContent = `${freePercent}% libre`;
    if (occPctEl) occPctEl.textContent = `${occPercent}% en uso`;
    if (globalOccLabel) globalOccLabel.textContent = `${occPercent}%`;
  }

  /**
   * Actualiza el plano 2D de las cuatro plazas (P1..P4) y telemetría ultrasónica HC-SR04.
   */
  function updateSpots(spots) {
    if (!spots) return;

    let hasLiveEsp32Signal = false;

    Object.keys(spots).forEach((spotId) => {
      const spot = spots[spotId];
      if (!spot) return;

      if (spot.source === 'esp32') {
        hasLiveEsp32Signal = true;
      }

      currentSpotsState[spotId] = spot;

      const bayEl = document.getElementById(`bay-${spotId}`);
      const badgeEl = document.getElementById(`badge-${spotId}`);
      const stayEl = document.getElementById(`stay-${spotId}`);
      const sensorLedEl = document.getElementById(`sensor-led-${spotId}`);
      const telemetryBadge = document.getElementById(`sensor-telemetry-badge-${spotId}`);
      const telemetryDesc = document.getElementById(`sensor-telemetry-desc-${spotId}`);
      const slotToggleBtn = bayEl ? bayEl.querySelector('.btn-slot-toggle') : null;

      if (!bayEl || !badgeEl) return;

      bayEl.classList.remove('free', 'occupied', 'error');
      badgeEl.classList.remove('free', 'occupied', 'error');
      if (sensorLedEl) sensorLedEl.classList.remove('free', 'occupied', 'error');
      if (telemetryBadge) telemetryBadge.classList.remove('free', 'occupied', 'error');

      if (spot.status === 0) {
        bayEl.classList.add('free');
        badgeEl.classList.add('free');
        badgeEl.textContent = 'LIBRE';
        if (stayEl) stayEl.textContent = '--';
        if (sensorLedEl) sensorLedEl.classList.add('free');
        if (slotToggleBtn) slotToggleBtn.innerHTML = '<span>⇄</span> Ocupar';
        if (telemetryBadge) {
          telemetryBadge.classList.add('free');
          telemetryBadge.textContent = 'LIBRE (OK)';
        }
        if (telemetryDesc) telemetryDesc.textContent = 'Despejado · Eco > 120 cm';
      } else if (spot.status === 1) {
        bayEl.classList.add('occupied');
        badgeEl.classList.add('occupied');
        badgeEl.textContent = 'OCUPADA';
        if (stayEl) {
          stayEl.textContent = spot.currentStayDurationFormatted || formatStayTime(spot.occupiedSince);
        }
        if (sensorLedEl) sensorLedEl.classList.add('occupied');
        if (slotToggleBtn) slotToggleBtn.innerHTML = '<span>⇄</span> Liberar';
        if (telemetryBadge) {
          telemetryBadge.classList.add('occupied');
          telemetryBadge.textContent = 'OCUPADA';
        }
        if (telemetryDesc) telemetryDesc.textContent = 'Vehículo detectado · Eco < 45 cm';
      } else {
        // ERROR / DESCONOCIDO (-1): NUNCA se contabiliza ni muestra como libre
        bayEl.classList.add('error');
        badgeEl.classList.add('error');
        badgeEl.textContent = 'FALLA SENSOR';
        if (stayEl) stayEl.textContent = 'Error';
        if (sensorLedEl) sensorLedEl.classList.add('error');
        if (slotToggleBtn) slotToggleBtn.innerHTML = '<span>⇄</span> Recuperar';
        if (telemetryBadge) {
          telemetryBadge.classList.add('error');
          telemetryBadge.textContent = 'ERROR (-1)';
        }
        if (telemetryDesc) telemetryDesc.textContent = 'Lectura anómala · No computa libre';
      }
    });

    updateEsp32HardwareChip(hasLiveEsp32Signal);
  }

  function updateEsp32HardwareChip(hasEsp32Signal) {
    const chip = document.getElementById('esp32-chip');
    const dot = document.getElementById('esp32-status-dot');
    const text = document.getElementById('esp32-status-text');
    if (!chip || !text) return;

    if (hasEsp32Signal) {
      chip.classList.add('esp32-live');
      chip.classList.remove('esp32-standby');
      if (dot) dot.className = 'pulse-indicator connected';
      text.textContent = 'ESP32: Telemetría Activa';
    } else {
      chip.classList.remove('esp32-live');
      chip.classList.add('esp32-standby');
      if (dot) dot.className = 'pulse-indicator cyan';
      text.textContent = 'ESP32: En Espera / Simulación';
    }
  }

  /**
   * Anima la secuencia de los sensores infrarrojos empotrados bajo el piso en el carril único:
   * - Ingreso: S1 -> S2
   * - Salida:  S2 -> S1
   */
  function animateAccessSequence(direction) {
    sequenceTimers.forEach((id) => clearTimeout(id));
    sequenceTimers = [];

    const s1El = document.getElementById('sensor-s1');
    const s2El = document.getElementById('sensor-s2');
    const entrySeqPill = document.getElementById('seq-entry-badge');
    const exitSeqPill = document.getElementById('seq-exit-badge');
    const ir1Badge = document.getElementById('ir-s1-badge');
    const ir1Desc = document.getElementById('ir-s1-desc');
    const ir2Badge = document.getElementById('ir-s2-badge');
    const ir2Desc = document.getElementById('ir-s2-desc');
    const laneEl = document.getElementById('single-access-lane');

    const resetVisuals = () => {
      s1El?.classList.remove('triggered-entry', 'triggered-exit');
      s2El?.classList.remove('triggered-entry', 'triggered-exit');
      entrySeqPill?.classList.remove('is-active');
      exitSeqPill?.classList.remove('is-active');
      laneEl?.classList.remove('flow-entry', 'flow-exit');

      if (ir1Badge) {
        ir1Badge.className = 'sensor-chip-badge free';
        ir1Badge.textContent = 'EN PISO · LISTO';
      }
      if (ir1Desc) ir1Desc.textContent = 'Sensor IR exterior bajo pavimento';

      if (ir2Badge) {
        ir2Badge.className = 'sensor-chip-badge free';
        ir2Badge.textContent = 'EN PISO · LISTO';
      }
      if (ir2Desc) ir2Desc.textContent = 'Sensor IR interior bajo pavimento';
    };

    resetVisuals();

    const isEntry = direction === 'ENTRY';
    const firstEl = isEntry ? s1El : s2El;
    const secondEl = isEntry ? s2El : s1El;
    const activeClass = isEntry ? 'triggered-entry' : 'triggered-exit';

    laneEl?.classList.add(isEntry ? 'flow-entry' : 'flow-exit');
    (isEntry ? entrySeqPill : exitSeqPill)?.classList.add('is-active');

    // Paso 1 de secuencia: primer sensor bajo piso
    firstEl?.classList.add(activeClass);
    if (isEntry && ir1Badge && ir1Desc) {
      ir1Badge.className = 'sensor-chip-badge active-seq';
      ir1Badge.textContent = 'ACTIVO (1/2)';
      ir1Desc.textContent = 'Secuencia ingreso S1 → S2 detectada';
    } else if (!isEntry && ir2Badge && ir2Desc) {
      ir2Badge.className = 'sensor-chip-badge active-seq';
      ir2Badge.textContent = 'ACTIVO (1/2)';
      ir2Desc.textContent = 'Secuencia salida S2 → S1 detectada';
    }

    // Paso 2 de secuencia: segundo sensor bajo piso
    sequenceTimers.push(setTimeout(() => {
      secondEl?.classList.add(activeClass);
      if (isEntry && ir2Badge && ir2Desc) {
        ir2Badge.className = 'sensor-chip-badge active-seq';
        ir2Badge.textContent = 'ACTIVO (2/2)';
        ir2Desc.textContent = 'Ingreso completado (S1 → S2)';
      } else if (!isEntry && ir1Badge && ir1Desc) {
        ir1Badge.className = 'sensor-chip-badge active-seq';
        ir1Badge.textContent = 'ACTIVO (2/2)';
        ir1Desc.textContent = 'Salida completada (S2 → S1)';
      }
    }, 340));

    // Limpiar resaltado tras completar la secuencia visual
    sequenceTimers.push(setTimeout(resetVisuals, 1750));
  }

  function isBarrierCommandPending(barrier) {
    if (!barrier) return false;
    return (
      barrier.physicalState === 'MOVING' ||
      barrier.isMoving === true ||
      barrier.commandProcessState === 'REQUESTED' ||
      barrier.commandProcessState === 'DISPATCHED_TO_ESP32'
    );
  }

  /**
   * Sincroniza la habilitación y etiquetas de los botones Abrir, Cerrar y Alternar
   * evitando clics repetidos o estados ambiguos.
   */
  function syncBarrierButtons() {
    const btnOpen = document.getElementById('btn-open-barrier');
    const btnClose = document.getElementById('btn-close-barrier');
    const btnToggle = document.getElementById('btn-toggle-barrier');
    const btnManualConfirm = document.getElementById('btn-manual-barrier-confirm');

    const barrier = currentBarrierState;
    const isPending = isBarrierCommandPending(barrier);
    const lockAllActions = barrierRequestInFlight || isPending;

    if (btnOpen) {
      const alreadyOpened = barrier && barrier.physicalState === 'OPENED' && !isPending;
      btnOpen.disabled = lockAllActions || alreadyOpened;
      btnOpen.classList.toggle('is-pending', isPending && barrier?.logicalState === 'OPENED');
    }

    if (btnClose) {
      const alreadyClosed = barrier && barrier.physicalState === 'CLOSED' && !isPending;
      btnClose.disabled = lockAllActions || alreadyClosed;
      btnClose.classList.toggle('is-pending', isPending && barrier?.logicalState === 'CLOSED');
    }

    if (btnToggle) {
      btnToggle.disabled = lockAllActions;
      btnToggle.classList.toggle('is-pending', isPending);
      const labelEl = btnToggle.querySelector('.toggle-barrier-label');
      if (labelEl) {
        if (barrierRequestInFlight) {
          labelEl.textContent = 'Enviando orden...';
        } else if (isPending) {
          labelEl.textContent = 'Esperando ESP32...';
        } else if (barrier && barrier.physicalState === 'OPENED') {
          labelEl.textContent = 'Alternar (Cerrar)';
        } else {
          labelEl.textContent = 'Alternar (Abrir)';
        }
      }
    }

    if (btnManualConfirm) {
      btnManualConfirm.disabled = barrierRequestInFlight;
      btnManualConfirm.classList.toggle('needs-confirm', isPending);
    }
  }

  /**
   * Actualiza el mecanismo visual y el panel de control de la barrera única bidireccional.
   * Separa estrictamente estado solicitado vs. estado físico confirmado por ESP32.
   */
  function updateBarrier(barrier, options = {}) {
    if (!barrier) return;

    const prevState = currentBarrierState;
    currentBarrierState = barrier;

    const armEl = document.getElementById('barrier-visual-arm');
    const ledEl = document.getElementById('barrier-visual-led');
    const captionEl = document.getElementById('barrier-visual-caption');
    const laserEl = document.getElementById('barrier-laser-beam');

    const physicalBadge = document.getElementById('barrier-physical-status');
    const requestedBadge = document.getElementById('barrier-requested-state');
    const processBadge = document.getElementById('barrier-process-status');
    const pendingBanner = document.getElementById('barrier-pending-banner');
    const pendingText = document.getElementById('barrier-pending-text');

    const step1 = document.getElementById('step-1');
    const step2 = document.getElementById('step-2');
    const step3 = document.getElementById('step-3');
    const line1 = document.getElementById('step-line-1');
    const line2 = document.getElementById('step-line-2');

    const isPending = isBarrierCommandPending(barrier);
    const isError = barrier.physicalState === 'ERROR' || barrier.commandProcessState === 'ERROR' || barrier.commandProcessState === 'TIMEOUT';

    // 1. Plano 2D: brazo mecánico, LED y haz de barrera
    if (armEl && ledEl && captionEl) {
      armEl.classList.remove('opened', 'closed', 'moving', 'error');
      ledEl.classList.remove('open', 'moving', 'closed', 'error');
      laserEl?.classList.remove('beam-clear', 'beam-alert');

      if (barrier.physicalState === 'OPENED') {
        armEl.classList.add('opened');
        ledEl.classList.add('open');
        laserEl?.classList.add('beam-clear');
        captionEl.textContent = 'FÍSICA: ABIERTA (CONFIRMADA)';
      } else if (isError) {
        armEl.classList.add('error');
        ledEl.classList.add('error');
        laserEl?.classList.add('beam-alert');
        captionEl.textContent = 'FÍSICA: ERROR HARDWARE';
      } else if (isPending) {
        armEl.classList.add('moving');
        ledEl.classList.add('moving');
        laserEl?.classList.add('beam-alert');
        const targetLabel = barrier.logicalState === 'OPENED' ? 'APERTURA' : 'CIERRE';
        captionEl.textContent = `PENDIENTE (${targetLabel}) · ESPERANDO ESP32`;
      } else {
        armEl.classList.add('closed');
        ledEl.classList.add('closed');
        captionEl.textContent = 'FÍSICA: CERRADA';
      }
    }

    // 2. Estado Físico Real Confirmado
    if (physicalBadge) {
      physicalBadge.classList.remove('opened', 'closed', 'moving', 'error');
      if (barrier.physicalState === 'OPENED') {
        physicalBadge.classList.add('opened');
        physicalBadge.textContent = 'REAL: ABIERTA (ESP32 OK)';
      } else if (isError) {
        physicalBadge.classList.add('error');
        physicalBadge.textContent = 'REAL: ERROR MECANISMO';
      } else if (isPending) {
        physicalBadge.classList.add('moving');
        physicalBadge.textContent = 'REAL: SIN CONFIRMAR (EN TRÁNSITO)';
      } else {
        physicalBadge.classList.add('closed');
        physicalBadge.textContent = 'REAL: CERRADA (ESP32 OK)';
      }
    }

    // 3. Estado Solicitado (Lógico)
    if (requestedBadge) {
      requestedBadge.classList.remove('req-open', 'req-close');
      if (barrier.logicalState === 'OPENED') {
        requestedBadge.classList.add('req-open');
        requestedBadge.textContent = 'APERTURA (OPEN)';
      } else {
        requestedBadge.classList.add('req-close');
        requestedBadge.textContent = 'CIERRE (CLOSE)';
      }
    }

    // 4. Fase del Protocolo
    if (processBadge) {
      processBadge.classList.remove('idle', 'moving', 'error');
      if (isError) {
        processBadge.textContent = 'ERROR / SIN CONFIRMACIÓN';
        processBadge.classList.add('error');
      } else {
        switch (barrier.commandProcessState) {
          case 'REQUESTED':
            processBadge.textContent = '1. ORDEN SOLICITADA';
            processBadge.classList.add('moving');
            break;
          case 'DISPATCHED_TO_ESP32':
            processBadge.textContent = '2. ENVIADA AL ESP32';
            processBadge.classList.add('moving');
            break;
          case 'CONFIRMED':
          case 'IDLE':
            processBadge.textContent = '3. CONFIRMADA / EN ESPERA';
            processBadge.classList.add('idle');
            break;
          default:
            processBadge.textContent = barrier.commandProcessState || 'LISTO';
            processBadge.classList.add('idle');
        }
      }
    }

    // 5. Banner de comando pendiente / error
    if (pendingBanner) {
      if (isPending) {
        pendingBanner.style.display = 'flex';
        if (pendingText) {
          const cmdId = barrier.activeCommand?.commandId ? ` (${barrier.activeCommand.commandId})` : '';
          const actionTxt = barrier.logicalState === 'OPENED' ? 'apertura' : 'cierre';
          pendingText.textContent = `Orden de ${actionTxt} pendiente${cmdId} · Esperando confirmación física del ESP32`;
        }
      } else {
        pendingBanner.style.display = 'none';
      }
    }

    if (isError) {
      showBarrierError('El ESP32 reportó un error físico en la barrera. No se confirmó el movimiento.');
    } else if (!isPending) {
      clearBarrierError();
    }

    // 6. Stepper de 3 fases
    const activeCmd = barrier.activeCommand;
    const phase = activeCmd
      ? activeCmd.phase
      : (barrier.physicalState === 'OPENED' || barrier.physicalState === 'CLOSED' ? 'CONFIRMED_BY_HARDWARE' : 'IDLE');

    [step1, step2, step3].forEach((step) => {
      if (step) step.classList.remove('active', 'confirmed', 'error');
    });
    if (line1) line1.classList.remove('active');
    if (line2) line2.classList.remove('active');

    if (isError) {
      step1?.classList.add('confirmed');
      line1?.classList.add('active');
      step2?.classList.add('confirmed');
      line2?.classList.add('active');
      step3?.classList.add('error');
    } else if (phase === 'REQUESTED') {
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

    syncBarrierButtons();

    // 7. Notificar y reproducir sonido ÚNICAMENTE cuando hay una confirmación física nueva del ESP32
    handleBarrierConfirmationFeedback(prevState, barrier, options);
  }

  function handleBarrierConfirmationFeedback(prevState, nextState, options) {
    if (!hasHydratedBarrier || options.silent) {
      hasHydratedBarrier = true;
      lastNotifiedBarrierSignature = `${nextState.physicalState}:${nextState.activeCommand?.confirmedAt || ''}`;
      return;
    }

    const cmdId = nextState.activeCommand?.commandId || 'manual';
    const confirmedAt = nextState.activeCommand?.confirmedAt || nextState.timestamp || '';
    const signature = `${nextState.physicalState}:${cmdId}:${confirmedAt}`;

    const wasPending = isBarrierCommandPending(prevState);
    const stateChanged = prevState && prevState.physicalState !== nextState.physicalState;

    if (nextState.physicalState === 'ERROR' && (stateChanged || prevState?.commandProcessState !== nextState.commandProcessState)) {
      if (signature !== lastNotifiedBarrierSignature) {
        lastNotifiedBarrierSignature = signature;
        if (typeof SoundManager !== 'undefined') SoundManager.playError(`barrier-err-${cmdId}`);
        if (typeof showToast === 'function') {
          showToast('Error físico en la barrera reportado por el ESP32', 'danger', `barrier-err-${cmdId}`);
        }
      }
      return;
    }

    const isConfirmedFinal =
      nextState.commandProcessState === 'IDLE' &&
      (nextState.physicalState === 'OPENED' || nextState.physicalState === 'CLOSED') &&
      (stateChanged || wasPending);

    if (isConfirmedFinal && signature !== lastNotifiedBarrierSignature) {
      lastNotifiedBarrierSignature = signature;
      if (nextState.physicalState === 'OPENED') {
        if (typeof SoundManager !== 'undefined') SoundManager.playBarrierOpen(signature);
        if (typeof showToast === 'function') {
          showToast('Barrera ABIERTA · Confirmación física del ESP32 recibida', 'success', `barrier-open-${cmdId}-${confirmedAt}`);
        }
      } else if (nextState.physicalState === 'CLOSED') {
        if (typeof SoundManager !== 'undefined') SoundManager.playBarrierClose(signature);
        if (typeof showToast === 'function') {
          showToast('Barrera CERRADA · Confirmación física del ESP32 recibida', 'info', `barrier-close-${cmdId}-${confirmedAt}`);
        }
      }
    }
  }

  /**
   * Temporizador en vivo para actualizar el tiempo de permanencia de plazas ocupadas.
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
    updateBarrier,
    getBarrierState,
    setBarrierRequestInFlight,
    showBarrierError,
    clearBarrierError,
    animateAccessSequence,
    isBarrierCommandPending
  };
})();
