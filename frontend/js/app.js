/**
 * app.js
 * Orquestador principal del Frontend para Smart Parking.
 * Garantiza registro único de listeners, deduplicación estricta de eventos/notificaciones,
 * control seguro de la barrera única bidireccional y reproducción de sonidos sin repeticiones.
 */

let appInitialized = false;
let listenersBound = false;
let initialStateHydrated = false;
const activeToastKeys = new Map();

document.addEventListener('DOMContentLoaded', () => {
  if (appInitialized) return;
  appInitialized = true;

  initClock();
  SoundManager.init();
  Dashboard.init();
  Statistics.init();
  setupEventListeners();
  bindSocketEvents();

  SocketManager.init();
  fetchInitialState();
});

function bindSocketEvents() {
  SocketManager.on('initial_state', handleInitialState);
  SocketManager.on('parking_update', handleParkingUpdate);
  SocketManager.on('barrier_update', handleBarrierUpdate);
  SocketManager.on('statistics_update', handleStatisticsUpdate);
  SocketManager.on('barrier_command_error', (err) => {
    const msg = err?.error || 'Error al procesar comando de barrera.';
    Dashboard.setBarrierRequestInFlight(false);
    Dashboard.showBarrierError(msg);
    SoundManager.playError(`barrier-cmd-err-${Date.now()}`);
    showToast(msg, 'danger');
  });
  SocketManager.on('simulation_error', (err) => {
    const msg = err?.error || 'Error en consola de simulación.';
    SoundManager.playError(`sim-err-${Date.now()}`);
    showToast(msg, 'warning');
  });
}

function handleInitialState(data) {
  if (!data) return;

  if (data.parking) {
    Dashboard.updateSummary(data.parking.summary);
    Dashboard.updateSpots(data.parking.spots);
  }
  if (data.barrier) {
    Dashboard.updateBarrier(data.barrier, { silent: true });
  }
  if (data.statistics) {
    Statistics.update(data.statistics);
  }

  if (!initialStateHydrated) {
    initialStateHydrated = true;
    hideTopLoadingBar();
    showToast('Conectado en tiempo real con Smart Parking', 'info', 'initial-connect', true);
  }
}

function handleParkingUpdate(data) {
  if (!data) return;

  if (data.summary) Dashboard.updateSummary(data.summary);
  if (data.spots) Dashboard.updateSpots(data.spots);

  if (Array.isArray(data.transitions) && data.transitions.length > 0) {
    data.transitions.forEach((tr) => processTransitionOnce(tr));
  }
}

function handleBarrierUpdate(data) {
  if (!data) return;
  Dashboard.updateBarrier(data);
}

function handleStatisticsUpdate(data) {
  if (!data) return;
  Statistics.update(data);
}

/**
 * Procesa cada transición de plaza exactamente UNA sola vez gracias al identificador único.
 */
function processTransitionOnce(tr) {
  if (!tr || !tr.type || !tr.spotId) return;

  const eventKey = tr.id
    ? `tr:${tr.id}`
    : `tr:${tr.type}:${tr.spotId}:${tr.timestamp || `${tr.previousStatus}->${tr.newStatus}`}`;

  if (!SocketManager.markEventOnce(eventKey)) {
    return;
  }

  if (tr.type === 'ENTRY') {
    Dashboard.animateAccessSequence('ENTRY');
    SoundManager.playVehicleEntry(eventKey);
    showToast(`Vehículo ingresó a la plaza ${tr.spotId} (Secuencia S1 → S2)`, 'danger', eventKey, true);
  } else if (tr.type === 'EXIT') {
    Dashboard.animateAccessSequence('EXIT');
    SoundManager.playVehicleExit(eventKey);
    const stayText = tr.formattedDuration ? ` · Permanencia: ${tr.formattedDuration}` : '';
    showToast(`Vehículo salió de la plaza ${tr.spotId} (Secuencia S2 → S1${stayText})`, 'success', eventKey, true);
  } else if (tr.type === 'SENSOR_ERROR') {
    SoundManager.playError(eventKey);
    showToast(`Falla detectada en sensor de plaza ${tr.spotId} (No computa libre)`, 'warning', eventKey, true);
  } else if (tr.type === 'RECOVERED_TO_FREE') {
    SoundManager.playRecovery(eventKey);
    showToast(`Plaza ${tr.spotId} recuperada a estado Libre`, 'success', eventKey, true);
  }
}

/**
 * Consulta inicial por REST únicamente para hidratar estado si Socket.IO tarda.
 */
function fetchInitialState() {
  Promise.all([
    fetch('/api/parking/status').then((r) => r.json()),
    fetch('/api/barrier/status').then((r) => r.json()),
    fetch('/api/parking/statistics').then((r) => r.json())
  ])
    .then(([parkingRes, barrierRes, statsRes]) => {
      if (parkingRes?.success && parkingRes.data) {
        Dashboard.updateSummary(parkingRes.data.summary);
        Dashboard.updateSpots(parkingRes.data.spots);
      }
      if (barrierRes?.success && barrierRes.data) {
        Dashboard.updateBarrier(barrierRes.data, { silent: true });
      }
      if (statsRes?.success && statsRes.data) {
        Statistics.update(statsRes.data);
      }
      initialStateHydrated = true;
      hideTopLoadingBar();
    })
    .catch((err) => {
      console.warn('[App] Esperando conexión con el servidor...', err.message);
      hideTopLoadingBar();
    });
}

function hideTopLoadingBar() {
  const bar = document.getElementById('top-loading-bar');
  if (bar) {
    bar.classList.remove('is-loading');
    bar.classList.add('is-ready');
  }
}

/**
 * Envía un comando de barrera protegiendo contra clics repetidos y falsas confirmaciones.
 */
async function triggerBarrierAction(action) {
  const currentBarrier = Dashboard.getBarrierState();
  if (Dashboard.isBarrierCommandPending(currentBarrier)) {
    showToast('Ya hay una orden pendiente de confirmación física del ESP32.', 'warning', 'barrier-busy');
    SoundManager.playError(`barrier-busy-${Date.now()}`);
    return;
  }

  Dashboard.clearBarrierError();
  Dashboard.setBarrierRequestInFlight(true);

  const res = await SocketManager.sendBarrierCommand(action);
  Dashboard.setBarrierRequestInFlight(false);

  if (!res || !res.success) {
    const errMsg = res?.error || 'No se pudo enviar el comando a la barrera.';
    Dashboard.showBarrierError(errMsg);
    SoundManager.playError(`barrier-fail-${Date.now()}`);
    showToast(errMsg, 'danger');
    return;
  }

  if (res.data) {
    Dashboard.updateBarrier(res.data, { silent: true });
  }

  if (res.alreadyInState) {
    showToast(res.message || 'La barrera ya se encuentra en esa posición física.', 'info');
    return;
  }

  const label = action === 'OPEN' ? 'apertura' : 'cierre';
  SoundManager.playNotification(`barrier-req-${res.commandId || Date.now()}`);
  showToast(`Orden de ${label} enviada al ESP32 · Esperando confirmación física`, 'info');
}

/**
 * Configuración única de todos los listeners de la interfaz.
 */
function setupEventListeners() {
  if (listenersBound) return;
  listenersBound = true;

  // Toggle de sonido en barra superior
  const btnSound = document.getElementById('btn-sound-toggle');
  if (btnSound) {
    btnSound.addEventListener('click', () => {
      const active = SoundManager.toggle();
      showToast(active ? 'Efectos de sonido activados' : 'Efectos de sonido silenciados', 'info', 'sound-toggle', true);
    });
  }

  // 1. Control de Barrera: Abrir, Cerrar y Alternar
  const btnOpen = document.getElementById('btn-open-barrier');
  const btnClose = document.getElementById('btn-close-barrier');
  const btnToggle = document.getElementById('btn-toggle-barrier');
  const btnManualConfirm = document.getElementById('btn-manual-barrier-confirm');

  if (btnOpen) {
    btnOpen.addEventListener('click', () => triggerBarrierAction('OPEN'));
  }

  if (btnClose) {
    btnClose.addEventListener('click', () => triggerBarrierAction('CLOSE'));
  }

  if (btnToggle) {
    btnToggle.addEventListener('click', () => {
      const current = Dashboard.getBarrierState();
      const nextAction = current && current.physicalState === 'OPENED' ? 'CLOSE' : 'OPEN';
      triggerBarrierAction(nextAction);
    });
  }

  // Confirmación física simulada del ESP32 (Fase 3 explícita)
  if (btnManualConfirm) {
    btnManualConfirm.addEventListener('click', async () => {
      const current = Dashboard.getBarrierState();
      const target = current && current.logicalState === 'OPENED' ? 'OPENED' : 'CLOSED';
      const commandId = current?.activeCommand?.commandId || null;

      Dashboard.setBarrierRequestInFlight(true);
      const res = await SocketManager.confirmBarrierManual(target, commandId);
      Dashboard.setBarrierRequestInFlight(false);

      if (!res || !res.success) {
        const errMsg = res?.error || 'Error al procesar la confirmación física del ESP32.';
        Dashboard.showBarrierError(errMsg);
        SoundManager.playError(`confirm-err-${Date.now()}`);
        showToast(errMsg, 'danger');
      } else if (res.data && !SocketManager.isConnected()) {
        Dashboard.updateBarrier(res.data);
      }
    });
  }

  // 2. Botones de simulación: "Alternar" en la consola lateral y en cada bahía
  document.querySelectorAll('.btn-sim-toggle, .btn-slot-toggle').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const spotId = btn.getAttribute('data-spot');
      if (!spotId || btn.disabled) return;

      btn.disabled = true;
      const res = await SocketManager.toggleSpotSimulation(spotId);
      btn.disabled = false;

      if (!res || !res.success) {
        SoundManager.playError(`spot-err-${spotId}`);
        showToast(res?.error || `No se pudo actualizar la plaza ${spotId}`, 'danger');
      }
    });
  });

  // 3. Botones de simulación: "Falla" en consola lateral y bahías
  document.querySelectorAll('.btn-sim-fault, .btn-slot-fault').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const spotId = btn.getAttribute('data-spot');
      if (!spotId || btn.disabled) return;

      btn.disabled = true;
      const res = await SocketManager.toggleSpotSimulation(spotId, -1);
      btn.disabled = false;

      if (!res || !res.success) {
        SoundManager.playError(`fault-err-${spotId}`);
        showToast(res?.error || `Error al simular falla en ${spotId}`, 'danger');
      }
    });
  });

  // 4. Clic directo en las bahías del plano 2D
  document.querySelectorAll('.parking-slot').forEach((slot) => {
    slot.style.cursor = 'pointer';
    slot.addEventListener('click', async (e) => {
      if (e.target.tagName === 'BUTTON' || e.target.closest('button')) return;
      const spotId = slot.getAttribute('data-spot');
      if (!spotId || slot.dataset.busy === 'true') return;

      slot.dataset.busy = 'true';
      const res = await SocketManager.toggleSpotSimulation(spotId);
      delete slot.dataset.busy;

      if (!res || !res.success) {
        SoundManager.playError(`bay-err-${spotId}`);
        showToast(res?.error || `Error al alternar plaza ${spotId}`, 'danger');
      }
    });

    slot.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        slot.click();
      }
    });
  });

  // 5. Escenarios rápidos de prueba
  document.querySelectorAll('.btn-preset').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const scenario = btn.getAttribute('data-scenario');
      if (!scenario || btn.disabled) return;

      btn.disabled = true;
      const res = await SocketManager.applyScenario(scenario);
      btn.disabled = false;

      if (res?.success) {
        SoundManager.playNotification(`scenario-${scenario}-${Date.now()}`);
        showToast(`Escenario aplicado: ${scenario}`, 'success');
      } else {
        SoundManager.playError(`scenario-err-${scenario}`);
        showToast(res?.error || 'Error al aplicar escenario', 'danger');
      }
    });
  });

  // 6. Botón para Restablecer Simulación completa
  const btnResetSim = document.getElementById('btn-reset-simulation');
  if (btnResetSim) {
    btnResetSim.addEventListener('click', async () => {
      if (btnResetSim.disabled) return;
      btnResetSim.disabled = true;
      const res = await SocketManager.resetSimulation();
      btnResetSim.disabled = false;

      if (res?.success) {
        SoundManager.playNotification(`reset-${Date.now()}`);
        showToast('Simulación restablecida al estado inicial limpio', 'info');
      } else {
        SoundManager.playError('reset-err');
        showToast(res?.error || 'No se pudo restablecer la simulación', 'danger');
      }
    });
  }

  // 7. Botón para Refrescar Estadísticas
  const btnRefresh = document.getElementById('btn-refresh-stats');
  if (btnRefresh) {
    btnRefresh.addEventListener('click', async () => {
      if (btnRefresh.disabled) return;
      btnRefresh.disabled = true;
      const res = await SocketManager.requestRefresh();
      btnRefresh.disabled = false;

      if (res?.success) {
        SoundManager.playNotification(`refresh-${Date.now()}`);
        showToast('Datos sincronizados en tiempo real', 'info');
      } else {
        SoundManager.playError('refresh-err');
        showToast(res?.error || 'No se pudieron actualizar los datos', 'danger');
      }
    });
  }
}

/**
 * Reloj digital y fecha
 */
function initClock() {
  const timeEl = document.getElementById('clock-time');
  const dateEl = document.getElementById('clock-date');

  function update() {
    const now = new Date();
    if (timeEl) {
      timeEl.textContent = now.toLocaleTimeString('es-ES', { hour12: false });
    }
    if (dateEl) {
      dateEl.textContent = now.toLocaleDateString('es-ES', {
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: 'numeric'
      });
    }
  }

  update();
  setInterval(update, 1000);
}

/**
 * Notificaciones toast estilizadas con deduplicación opcional y control de ruido sonoro.
 */
function showToast(message, type = 'info', dedupKey = null, silentSound = false) {
  const container = document.getElementById('toast-container');
  if (!container || !message) return;

  const now = Date.now();
  if (dedupKey) {
    const lastSeen = activeToastKeys.get(dedupKey);
    if (lastSeen && now - lastSeen < 2500) {
      return;
    }
    activeToastKeys.set(dedupKey, now);
    for (const [k, ts] of activeToastKeys.entries()) {
      if (now - ts > 5000) activeToastKeys.delete(k);
    }
  }

  if (!silentSound && typeof SoundManager !== 'undefined') {
    if (type === 'danger' || type === 'warning') {
      SoundManager.playError(dedupKey || `toast-err-${now}`);
    } else {
      SoundManager.playNotification(dedupKey || `toast-info-${now}`);
    }
  }

  // Limitar pila visible a máximo 4 notificaciones simultáneas
  while (container.children.length >= 4) {
    container.firstElementChild.remove();
  }

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;

  let icon = 'ℹ️';
  if (type === 'success') icon = '✅';
  if (type === 'danger') icon = '🚗';
  if (type === 'warning') icon = '⚠️';

  toast.innerHTML = `
    <span class="toast-icon">${icon}</span>
    <span class="toast-message"></span>
    <span class="toast-progress"></span>
  `;
  toast.querySelector('.toast-message').textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('toast-leaving');
    setTimeout(() => toast.remove(), 260);
  }, 3600);
}
