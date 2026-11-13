/**
 * socket.js
 * Manejador del cliente Socket.IO para comunicación bidireccional en tiempo real
 * con soporte resiliente a fallback por API REST y normalización de eventos.
 */

const SocketManager = (function () {
  let socket = null;
  const listeners = {};

  /**
   * Normaliza los nombres de eventos para admitir snake_case y camelCase indistintamente
   */
  function normalizeEvent(evt) {
    return String(evt).toLowerCase().replace(/_/g, '');
  }

  function init() {
    // Si la librería de Socket.IO está cargada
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

      // Eventos del negocio
      socket.on('initial_state', (data) => {
        notify('initial_state', data);
        notify('initialState', data);
      });

      socket.on('parking_update', (data) => {
        notify('parking_update', data);
        notify('parkingUpdate', data);
      });

      socket.on('barrier_update', (data) => {
        notify('barrier_update', data);
        notify('barrierUpdate', data);
      });

      socket.on('statistics_update', (data) => {
        notify('statistics_update', data);
        notify('statisticsUpdate', data);
      });
    } catch (e) {
      console.error('[Socket] Error al inicializar Socket.IO:', e);
      updateStatusUI(false, 'Modo HTTP REST');
    }
  }

  function updateStatusUI(isConnected, text) {
    const dot = document.getElementById('socket-status-dot');
    const label = document.getElementById('socket-status-text');

    if (dot) {
      dot.className = `status-dot ${isConnected ? 'connected' : 'disconnected'}`;
    }
    if (label) {
      label.textContent = text;
    }
  }

  function on(event, callback) {
    const key = normalizeEvent(event);
    if (!listeners[key]) {
      listeners[key] = [];
    }
    listeners[key].push(callback);
  }

  function notify(event, data) {
    const key = normalizeEvent(event);
    if (listeners[key]) {
      listeners[key].forEach((cb) => {
        try {
          cb(data);
        } catch (err) {
          console.error(`[Socket] Error en callback de '${event}':`, err);
        }
      });
    }
  }

  /**
   * Enviar comando de barrera con soporte directo a REST y Socket
   */
  async function sendBarrierCommand(action) {
    if (socket && socket.connected) {
      socket.emit('barrier_command', { action, source: 'web_socket' });
    }
    
    // Siempre asegurar ejecución inmediata por API REST
    try {
      const response = await fetch('/api/barrier/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, source: 'web_action' })
      });
      const resData = await response.json();
      if (resData.success && resData.data) {
        notify('barrier_update', resData.data);
      }
      return resData;
    } catch (err) {
      console.error('[Barrier Error]', err);
    }
  }

  /**
   * Alternar estado de una plaza en simulación
   */
  async function toggleSpotSimulation(spotId, targetStatus) {
    // Si el socket está activo, emitir
    if (socket && socket.connected) {
      socket.emit('simulation_toggle_spot', { spotId, targetStatus });
    }

    // Petición REST garantizada para respuesta inmediata
    try {
      const response = await fetch('/api/simulation/toggle-spot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spotId, targetStatus })
      });
      const resData = await response.json();
      if (resData.success && resData.data) {
        // Notificar inmediatamente al dashboard local
        notify('parking_update', {
          spots: { [spotId]: resData.data.spot },
          summary: resData.data.summary,
          transitions: resData.data.transition ? [resData.data.transition] : []
        });
        // Si hubo cambio, refrescar estado general
        requestRefresh();
      }
      return resData;
    } catch (err) {
      console.error('[Simulation Toggle Error]', err);
    }
  }

  /**
   * Solicitar refresco completo del estado
   */
  async function requestRefresh() {
    if (socket && socket.connected) {
      socket.emit('request_refresh');
    }

    try {
      const [pRes, bRes, sRes] = await Promise.all([
        fetch('/api/parking/status').then(r => r.json()),
        fetch('/api/barrier/status').then(r => r.json()),
        fetch('/api/parking/statistics').then(r => r.json())
      ]);

      if (pRes.success && pRes.data) {
        notify('parking_update', {
          spots: pRes.data.spots,
          summary: pRes.data.summary
        });
      }
      if (bRes.success && bRes.data) {
        notify('barrier_update', bRes.data);
      }
      if (sRes.success && sRes.data) {
        notify('statistics_update', sRes.data);
      }
    } catch (e) {
      console.warn('[Refresh Fallback Error]', e);
    }
  }

  /**
   * Restablecer la simulación
   */
  async function resetSimulation() {
    if (socket && socket.connected) {
      socket.emit('simulation_reset');
    }

    try {
      const response = await fetch('/api/simulation/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const resData = await response.json();
      if (resData.success && resData.data) {
        notify('parking_update', {
          spots: resData.data.parking.spots,
          summary: resData.data.parking.summary
        });
        notify('barrier_update', resData.data.barrier);
        notify('statistics_update', resData.data.statistics);
      }
      return resData;
    } catch (e) {
      console.error('[Reset Simulation Error]', e);
    }
  }

  /**
   * Confirmar físicamente la barrera en modo simulación
   */
  async function confirmBarrierManual(status = 'OPENED') {
    if (socket && socket.connected) {
      socket.emit('simulation_confirm_barrier', { status });
    }

    try {
      const response = await fetch('/api/simulation/confirm-barrier', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
      });
      const resData = await response.json();
      if (resData.success && resData.data) {
        notify('barrier_update', resData.data);
      }
      return resData;
    } catch (e) {
      console.error('[Confirm Barrier Error]', e);
    }
  }

  return {
    init,
    on,
    notify,
    sendBarrierCommand,
    toggleSpotSimulation,
    requestRefresh,
    resetSimulation,
    confirmBarrierManual
  };
})();
