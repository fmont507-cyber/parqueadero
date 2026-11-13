/**
 * app.js
 * Orquestador principal del Frontend para Smart Parking.
 * Vincula la interfaz de usuario, eventos Socket.IO, controles de simulación y reloj.
 */

document.addEventListener('DOMContentLoaded', () => {
  // Inicializar componentes visuales
  initClock();
  Dashboard.init();
  Statistics.init();
  setupEventListeners();

  // Suscribirse a eventos de SocketManager (soporta tanto camelCase como snake_case)
  SocketManager.on('initial_state', (data) => {
    if (data.parking) {
      Dashboard.updateSummary(data.parking.summary);
      Dashboard.updateSpots(data.parking.spots);
    }
    if (data.barrier) {
      Dashboard.updateBarrier(data.barrier);
    }
    if (data.statistics) {
      Statistics.update(data.statistics);
    }
    showToast('Conectado al servidor de Smart Parking', 'info');
  });

  SocketManager.on('parking_update', (data) => {
    if (data.summary) Dashboard.updateSummary(data.summary);
    if (data.spots) Dashboard.updateSpots(data.spots);

    if (data.transitions && data.transitions.length > 0) {
      data.transitions.forEach((tr) => {
        if (tr.type === 'ENTRY') {
          showToast(`🚗 Vehículo ingresó a la plaza ${tr.spotId}`, 'danger');
        } else if (tr.type === 'EXIT') {
          showToast(`🟢 Vehículo liberó la plaza ${tr.spotId} (Permanencia: ${tr.formattedDuration})`, 'success');
        } else if (tr.type === 'SENSOR_ERROR') {
          showToast(`⚠️ Falla reportada en sensor de plaza ${tr.spotId}`, 'warning');
        } else if (tr.type === 'RECOVERED_TO_FREE') {
          showToast(`✅ Plaza ${tr.spotId} recuperada a estado Libre`, 'success');
        }
      });
    }
  });

  SocketManager.on('barrier_update', (data) => {
    Dashboard.updateBarrier(data);
  });

  SocketManager.on('statistics_update', (data) => {
    Statistics.update(data);
  });

  // Inicializar comunicación Socket.IO
  SocketManager.init();

  // Carga inicial por REST para despliegue instantáneo
  fetchInitialState();
});

/**
 * Consulta del estado inicial mediante API REST
 */
function fetchInitialState() {
  Promise.all([
    fetch('/api/parking/status').then(r => r.json()),
    fetch('/api/barrier/status').then(r => r.json()),
    fetch('/api/parking/statistics').then(r => r.json())
  ]).then(([parkingRes, barrierRes, statsRes]) => {
    if (parkingRes && parkingRes.success && parkingRes.data) {
      Dashboard.updateSummary(parkingRes.data.summary);
      Dashboard.updateSpots(parkingRes.data.spots);
    }
    if (barrierRes && barrierRes.success && barrierRes.data) {
      Dashboard.updateBarrier(barrierRes.data);
    }
    if (statsRes && statsRes.success && statsRes.data) {
      Statistics.update(statsRes.data);
    }
  }).catch(err => {
    console.warn('[App] Esperando conexión con el servidor...', err.message);
  });
}

/**
 * Configuración de todos los eventos y botones de la interfaz
 */
function setupEventListeners() {
  // 1. Control de Barrera (Apertura y Cierre)
  const btnOpen = document.getElementById('btn-open-barrier');
  const btnClose = document.getElementById('btn-close-barrier');

  if (btnOpen) {
    btnOpen.addEventListener('click', () => {
      SocketManager.sendBarrierCommand('OPEN');
      showToast('Solicitud enviada: Abrir barrera (Fase 1 y 2)', 'info');
    });
  }

  if (btnClose) {
    btnClose.addEventListener('click', () => {
      SocketManager.sendBarrierCommand('CLOSE');
      showToast('Solicitud enviada: Cerrar barrera (Fase 1 y 2)', 'info');
    });
  }

  // Confirmación física simulada del ESP32 (explícita, sin falsos positivos automáticos)
  const btnManualConfirm = document.getElementById('btn-manual-barrier-confirm');
  if (btnManualConfirm) {
    btnManualConfirm.addEventListener('click', () => {
      // Determinar si confirmar abierta o cerrada según la orden en curso
      fetch('/api/barrier/status')
        .then(r => r.json())
        .then(res => {
          const target = (res.data && res.data.logicalState === 'OPENED') ? 'OPENED' : 'CLOSED';
          SocketManager.confirmBarrierManual(target);
          showToast(`Confirmación física del ESP32 procesada: ${target}`, 'success');
        })
        .catch(() => {
          SocketManager.confirmBarrierManual('OPENED');
        });
    });
  }

  // 2. Botones de simulación: "Alternar" en la consola lateral y en cada bahía
  const toggleButtons = document.querySelectorAll('.btn-sim-toggle, .btn-slot-toggle');
  toggleButtons.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const spotId = btn.getAttribute('data-spot');
      if (spotId) {
        console.log(`[UI] Alternando estado de plaza ${spotId}...`);
        SocketManager.toggleSpotSimulation(spotId);
      }
    });
  });

  // 3. Botones de simulación: "Falla" en la consola lateral
  const faultButtons = document.querySelectorAll('.btn-sim-fault');
  faultButtons.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const spotId = btn.getAttribute('data-spot');
      if (spotId) {
        console.log(`[UI] Provocando falla de sensor en ${spotId}...`);
        SocketManager.toggleSpotSimulation(spotId, -1);
        showToast(`Falla de sensor simulada en plaza ${spotId}`, 'warning');
      }
    });
  });

  // 4. Clic directo en las bahías del plano 2D para alternar amigablemente
  const slots = document.querySelectorAll('.parking-slot');
  slots.forEach((slot) => {
    slot.style.cursor = 'pointer';
    slot.setAttribute('title', 'Haz clic para alternar Libre/Ocupada');
    slot.addEventListener('click', (e) => {
      if (e.target.tagName === 'BUTTON' || e.target.closest('button')) return;
      const spotId = slot.getAttribute('data-spot');
      if (spotId) {
        console.log(`[UI] Clic directo en plano para plaza ${spotId}`);
        SocketManager.toggleSpotSimulation(spotId);
      }
    });
  });

  // 5. Escenarios rápidos de prueba
  const presetButtons = document.querySelectorAll('.btn-preset');
  presetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const scenario = btn.getAttribute('data-scenario');
      fetch('/api/simulation/scenario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario })
      })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          showToast(`Escenario aplicado: ${scenario}`, 'success');
          SocketManager.requestRefresh();
        } else {
          showToast(res.error || 'Error al aplicar escenario', 'danger');
        }
      })
      .catch(err => showToast(`Error de conexión: ${err.message}`, 'danger'));
    });
  });

  // 6. Botón para Restablecer Simulación completa
  const btnResetSim = document.getElementById('btn-reset-simulation');
  if (btnResetSim) {
    btnResetSim.addEventListener('click', () => {
      SocketManager.resetSimulation();
      showToast('Simulación restablecida al estado inicial limpio', 'info');
    });
  }

  // 7. Botón para Refrescar Estadísticas
  const btnRefresh = document.getElementById('btn-refresh-stats');
  if (btnRefresh) {
    btnRefresh.addEventListener('click', () => {
      SocketManager.requestRefresh();
      showToast('Datos actualizados en tiempo real', 'info');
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
 * Notificaciones toast estilizadas
 */
function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;

  let icon = 'ℹ️';
  if (type === 'success') icon = '✅';
  if (type === 'danger') icon = '🚗';
  if (type === 'warning') icon = '⚠️';

  toast.innerHTML = `<span>${icon}</span> <span>${message}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(100%)';
    toast.style.transition = 'all 0.25s ease';
    setTimeout(() => toast.remove(), 250);
  }, 3500);
}
