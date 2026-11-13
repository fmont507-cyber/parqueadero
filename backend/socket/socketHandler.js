/**
 * socketHandler.js
 * Manejador centralizado de eventos Socket.IO para comunicación en tiempo real
 * con los clientes web y futuros clientes IoT WebSocket.
 */

const parkingService = require('../services/parkingService');
const barrierService = require('../services/barrierService');
const statisticsService = require('../services/statisticsService');

function initSocket(io) {
  let connectedClients = 0;

  io.on('connection', (socket) => {
    connectedClients++;
    console.log(`[Socket.IO] Cliente conectado: ${socket.id} (Total conectados: ${connectedClients})`);

    // Enviar inmediatamente el estado completo al cliente recién conectado
    socket.emit('initial_state', {
      parking: parkingService.getFullState(),
      barrier: barrierService.getStatus(),
      statistics: statisticsService.getStatistics(),
      system: {
        serverTime: new Date().toISOString(),
        activeConnections: connectedClients,
        mode: 'SIMULATION_READY'
      }
    });

    // Permitir al cliente solicitar refresco de estado en cualquier momento
    socket.on('request_refresh', () => {
      socket.emit('parking_update', {
        spots: parkingService.getAllSpots(),
        summary: parkingService.getAvailabilitySummary(),
        timestamp: new Date().toISOString()
      });
      socket.emit('barrier_update', barrierService.getStatus());
      socket.emit('statistics_update', statisticsService.getStatistics());
    });

    // Permitir enviar comandos de barrera directamente por WebSocket
    socket.on('barrier_command', (data) => {
      try {
        const action = typeof data === 'string' ? data : data?.action;
        const source = data?.source || 'socket_client';
        const result = barrierService.requestAction(action, source);
        socket.emit('barrier_command_result', result);
      } catch (err) {
        socket.emit('barrier_command_error', { error: err.message });
      }
    });

    // Permitir alternar plazas desde el socket en modo simulación
    socket.on('simulation_toggle_spot', (data) => {
      try {
        const { spotId, targetStatus } = data || {};
        if (!spotId) return;

        const upperId = spotId.toUpperCase();
        const currentSpot = parkingService.spots[upperId];
        const newStatus = targetStatus !== undefined ? targetStatus : (currentSpot?.status === 0 ? 1 : 0);

        const result = parkingService.updateSpotStatus(upperId, newStatus, 'simulation');

        // Emitir a todos
        io.emit('parking_update', {
          spots: parkingService.getAllSpots(),
          summary: parkingService.getAvailabilitySummary(),
          transitions: result.transition ? [result.transition] : [],
          source: 'simulation',
          timestamp: new Date().toISOString()
        });

        if (result.transition) {
          io.emit('statistics_update', statisticsService.getStatistics());
        }
      } catch (err) {
        socket.emit('simulation_error', { error: err.message });
      }
    });

    // Permitir restablecer simulación por socket
    socket.on('simulation_reset', () => {
      try {
        const freshParking = parkingService.resetSimulation();
        const freshBarrier = barrierService.reset();
        const freshStats = statisticsService.getStatistics();

        io.emit('parking_update', {
          spots: freshParking.spots,
          summary: freshParking.summary,
          transitions: [],
          source: 'reset_simulation',
          timestamp: new Date().toISOString()
        });
        io.emit('barrier_update', freshBarrier);
        io.emit('statistics_update', freshStats);
      } catch (err) {
        socket.emit('simulation_error', { error: err.message });
      }
    });

    // Permitir confirmar físicamente la barrera manualmente en simulación
    socket.on('simulation_confirm_barrier', (data) => {
      try {
        const status = data?.status || 'OPENED';
        const active = barrierService.activeCommand;
        const targetCommandId = data?.commandId || (active ? active.commandId : 'SIM_MANUAL');
        const res = barrierService.confirmPhysicalExecution(targetCommandId, status, 'simulation');
        io.emit('barrier_update', res.barrier);
      } catch (err) {
        socket.emit('simulation_error', { error: err.message });
      }
    });

    socket.on('disconnect', () => {
      connectedClients = Math.max(0, connectedClients - 1);
      console.log(`[Socket.IO] Cliente desconectado: ${socket.id} (Restantes: ${connectedClients})`);
    });
  });

  return io;
}

module.exports = { initSocket };
