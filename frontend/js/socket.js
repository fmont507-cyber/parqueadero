/**
 * socket.js
 * Manejador del cliente Socket.IO para comunicación bidireccional en tiempo real.
 * Evita registros duplicados de listeners, envíos dobles REST+Socket y emisiones repetidas.
 */

const SocketManager = (function () {
  let socket = null;
  let initialized = false;
  const listeners = {};

  // Cache acotada de eventos ya procesados para evitar duplicaciones entre REST y Socket.IO
  const processedEvents = new Map();
  const EVENT_TTL_MS = 4000;
  const MAX_CACHE_SIZE = 250;

  function normalizeEvent(evt) {
    return String(evt).toLowerCase().replace(/_/g, '');
  }

  function cleanupProcessedEvents(now) {
    for (const [key, ts] of processedEvents.entries()) {
      if (now - ts > EVENT_TTL_MS) {
        processedEvents.delete(key);
      }
    }
    while (processedEvents.size > MAX_CACHE_SIZE) {
      const oldestKey = processedEvents.keys().next().value;
      processedEvents.delete(oldestKey);
    }
  }

  /**
   * Registra un identificador único de evento.
   * Devuelve true la primera vez que se ve el evento; false si es duplicado reciente.
   */
  function markEventOnce(eventKey) {
    if (!eventKey) return true;
    const now = Date.now();
    cleanupProcessedEvents(now);

    if (processedEvents.has(eventKey)) {
      return false;
    }
    processedEvents.set(eventKey, now);
    return true;
  }

  function isConnected() {
    return Boolean(socket && socket.connected);
  }

  function init() {
    if (initialized) return;
    initialized = true;

    if (typeof io === 'undefined') {
      console.warn('[Socket] Librería Socket.IO no encontrada globalmente. Usando modo HTTP REST.');
      updateStatusUI(false, 'Modo HTTP REST');
      return;
    }

    try {
      socket = io({
        reconnectionAttempts: 10,
        reconnectionDelay: 1000,
        timeout: 8000
      });

      socket.on('connect', () => {
        console.log(`[Socket] Conectado exitosamente con ID: ${socket.id}`);
        updateStatusUI(true, 'Conectado (En Vivo)');
        notify('connect', { id: socket.id });
      });

      socket.on('disconnect', (reason) => {
        console.warn(`[Socket] Desconectado: ${reason}`);
        updateStatusUI(false, 'Desconectado');
        notify('disconnect', { reason });
      });

      socket.on('connect_error', (error) => {
        console.warn('[Socket] Advertencia de conexión Socket.IO:', error.message);
        updateStatusUI(false, 'Reintentando...');
      });

      // Emitir una sola vez por cada evento recibido del servidor
      socket.on('initial_state', (data) => {
        notify('initial_state', data);
      });

      socket.on('parking_update', (data) => {
        notify('parking_update', data);
      });

      socket.on('barrier_update', (data) => {
        notify('barrier_update', data);
      });

      socket.on('statistics_update', (data) => {
        notify('statistics_update', data);
      });

      socket.on('barrier_command_error', (err) => {
        notify('barrier_command_error', err);
      });

      socket.on('simulation_error', (err) => {
        notify('simulation_error', err);
      });
    } catch (e) {
      console.error('[Socket] Error al inicializar Socket.IO:', e);
      updateStatusUI(false, 'Modo HTTP REST');
    }
  }

  function updateStatusUI(isOnline, text) {
    const dot = document.getElementById('socket-status-dot');
    const label = document.getElementById('socket-status-text');
    const chip = document.getElementById('socket-chip');

    if (dot) {
      dot.className = `status-dot pulse-indicator ${isOnline ? 'connected' : 'disconnected'}`;
    }
    if (label) {
      label.textContent = text;
    }
    if (chip) {
      chip.classList.toggle('is-online', isOnline);
      chip.classList.toggle('is-offline', !isOnline);
    }
  }

  /**
   * Registra listeners evitando añadir dos veces exactamente el mismo callback.
   */
  function on(event, callback) {
    if (typeof callback !== 'function') return;
    const key = normalizeEvent(event);
    if (!listeners[key]) {
      listeners[key] = [];
    }
    if (!listeners[key].includes(callback)) {
      listeners[key].push(callback);
    }
  }

  function notify(event, data) {
    const key = normalizeEvent(event);
    if (!listeners[key]) return;

    listeners[key].forEach((cb) => {
      try {
        cb(data);
      } catch (err) {
        console.error(`[Socket] Error en callback de '${event}':`, err);
      }
    });
  }

  async function parseJsonResponse(response) {
    let payload = null;
    try {
      payload = await response.json();
    } catch (e) {
      payload = null;
    }

    if (!response.ok || (payload && payload.success === false)) {
      const errorMsg = (payload && payload.error) || `Error HTTP ${response.status}`;
      return {
        success: false,
        error: errorMsg,
        status: response.status,
        data: payload ? payload.data : null
      };
    }

    return payload || { success: true };
  }

  /**
   * Solicita comando de barrera únicamente por REST (el backend se encarga del broadcast Socket.IO).
   */
  async function sendBarrierCommand(action) {
    try {
      const response = await fetch('/api/barrier/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, source: 'web' })
      });
      const resData = await parseJsonResponse(response);

      // En modo fallback sin Socket.IO conectado, propagar localmente
      if (resData.success && resData.data && !isConnected()) {
        notify('barrier_update', resData.data);
      }
      return resData;
    } catch (err) {
      console.error('[Barrier Error]', err);
      return {
        success: false,
        error: err.message || 'No se pudo conectar con el servidor de la barrera.'
      };
    }
  }

  /**
   * Alterna una plaza en modo simulación mediante una única petición REST.
   * El backend emite el evento 'parking_update' vía Socket.IO a todos los clientes.
   */
  async function toggleSpotSimulation(spotId, targetStatus) {
    try {
      const body = { spotId };
      if (targetStatus !== undefined) {
        body.targetStatus = targetStatus;
      }

      const response = await fetch('/api/simulation/toggle-spot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const resData = await parseJsonResponse(response);

      if (resData.success && resData.data && !isConnected()) {
        notify('parking_update', {
          spots: { [spotId]: resData.data.spot },
          summary: resData.data.summary,
          transitions: resData.data.transition ? [resData.data.transition] : [],
          source: 'simulation'
        });
        await refreshStatisticsOnly();
      }
      return resData;
    } catch (err) {
      console.error('[Simulation Toggle Error]', err);
      return {
        success: false,
        error: err.message || 'No se pudo actualizar la plaza.'
      };
    }
  }

  async function applyScenario(scenario) {
    try {
      const response = await fetch('/api/simulation/scenario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario })
      });
      const resData = await parseJsonResponse(response);

      if (resData.success && resData.data && !isConnected()) {
        notify('parking_update', {
          spots: resData.data.spots,
          summary: resData.data.summary,
          transitions: [],
          source: 'simulation'
        });
        if (resData.data.statistics) {
          notify('statistics_update', resData.data.statistics);
        }
      }
      return resData;
    } catch (err) {
      console.error('[Scenario Error]', err);
      return {
        success: false,
        error: err.message || 'Error de conexión al aplicar escenario.'
      };
    }
  }

  async function refreshStatisticsOnly() {
    try {
      const res = await fetch('/api/parking/statistics');
      const sRes = await parseJsonResponse(res);
      if (sRes.success && sRes.data) {
        notify('statistics_update', sRes.data);
      }
      return sRes;
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  /**
   * Solicita refresco completo de estado por REST (sin transiciones repetidas).
   */
  async function requestRefresh() {
    if (isConnected()) {
      socket.emit('request_refresh');
      return { success: true };
    }

    try {
      const [pRes, bRes, sRes] = await Promise.all([
        fetch('/api/parking/status').then(parseJsonResponse),
        fetch('/api/barrier/status').then(parseJsonResponse),
        fetch('/api/parking/statistics').then(parseJsonResponse)
      ]);

      if (pRes.success && pRes.data) {
        notify('parking_update', {
          spots: pRes.data.spots,
          summary: pRes.data.summary,
          transitions: []
        });
      }
      if (bRes.success && bRes.data) {
        notify('barrier_update', bRes.data);
      }
      if (sRes.success && sRes.data) {
        notify('statistics_update', sRes.data);
      }
      return { success: true };
    } catch (e) {
      console.warn('[Refresh Fallback Error]', e);
      return { success: false, error: e.message };
    }
  }

  /**
   * Restablece la simulación completa mediante una sola petición REST.
   */
  async function resetSimulation() {
    try {
      const response = await fetch('/api/simulation/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const resData = await parseJsonResponse(response);

      if (resData.success && resData.data && !isConnected()) {
        notify('parking_update', {
          spots: resData.data.parking.spots,
          summary: resData.data.parking.summary,
          transitions: []
        });
        notify('barrier_update', resData.data.barrier);
        notify('statistics_update', resData.data.statistics);
      }
      return resData;
    } catch (e) {
      console.error('[Reset Simulation Error]', e);
      return {
        success: false,
        error: e.message || 'No se pudo restablecer la simulación.'
      };
    }
  }

  /**
   * Confirma físicamente la barrera en modo simulación mediante una sola petición REST.
   */
  async function confirmBarrierManual(status = 'OPENED', commandId = null) {
    try {
      const payload = { status };
      if (commandId) payload.commandId = commandId;

      const response = await fetch('/api/simulation/confirm-barrier', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const resData = await parseJsonResponse(response);

      if (resData.success && resData.data && !isConnected()) {
        notify('barrier_update', resData.data);
      }
      return resData;
    } catch (e) {
      console.error('[Confirm Barrier Error]', e);
      return {
        success: false,
        error: e.message || 'Error al simular confirmación física del ESP32.'
      };
    }
  }

  return {
    init,
    on,
    notify,
    isConnected,
    markEventOnce,
    sendBarrierCommand,
    toggleSpotSimulation,
    applyScenario,
    requestRefresh,
    resetSimulation,
    confirmBarrierManual
  };
})();
