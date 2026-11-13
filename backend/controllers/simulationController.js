/**
 * simulationController.js
 * Controlador para gestionar el modo de simulación del Smart Parking.
 * Permite emular el comportamiento del ESP32 sin requerir el hardware físico.
 */

const parkingService = require('../services/parkingService');
const statisticsService = require('../services/statisticsService');
const barrierService = require('../services/barrierService');

let ioEmitter = null;

const setIoEmitter = (io) => {
  ioEmitter = io;
};

/**
 * Helper para emitir cambios por WebSocket
 */
const emitUpdates = (transitions = [], source = 'simulation') => {
  if (!ioEmitter) return;

  const allSpots = parkingService.getAllSpots();
  const summary = parkingService.getAvailabilitySummary();

  ioEmitter.emit('parking_update', {
    spots: allSpots,
    summary,
    transitions,
    source,
    timestamp: new Date().toISOString()
  });

  if (transitions.length > 0) {
    ioEmitter.emit('statistics_update', statisticsService.getStatistics());
  }
};

/**
 * POST /api/simulation/toggle-spot
 * Alterna el estado de una plaza entre Libre (0) y Ocupada (1), o asigna Error (-1).
 * Body: { "spotId": "P1", "targetStatus": 0 | 1 | -1 } // Si no se especifica targetStatus, alterna libre/ocupada
 */
const toggleSpot = (req, res) => {
  try {
    const { spotId, targetStatus } = req.body;

    if (!spotId) {
      return res.status(400).json({
        success: false,
        error: "El campo 'spotId' es requerido (ej: 'P1')."
      });
    }

    const upperId = spotId.toUpperCase();
    const currentSpot = parkingService.spots[upperId];

    if (!currentSpot) {
      return res.status(404).json({
        success: false,
        error: `Plaza '${spotId}' no encontrada.`
      });
    }

    let newStatus;
    if (targetStatus !== undefined && targetStatus !== null) {
      newStatus = targetStatus;
    } else {
      // Alternar automáticamente: si es libre -> ocupada; si es ocupada/error -> libre
      newStatus = currentSpot.status === 0 ? 1 : 0;
    }

    const result = parkingService.updateSpotStatus(upperId, newStatus, 'simulation');

    emitUpdates(result.transition ? [result.transition] : [], 'simulation');

    return res.status(200).json({
      success: true,
      message: `Plaza ${upperId} actualizada a ${result.spot.statusText} en modo simulación.`,
      data: {
        spot: result.spot,
        summary: parkingService.getAvailabilitySummary(),
        transition: result.transition
      }
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      error: error.message
    });
  }
};

/**
 * POST /api/simulation/scenario
 * Aplica un escenario de prueba predefinido para validar dashboard y estadísticas.
 * Body: { "scenario": "EMPTY" | "FULL" | "RANDOM" | "SENSOR_FAULT" | "TRAFFIC_BURST" }
 */
const applyScenario = (req, res) => {
  try {
    const { scenario } = req.body;
    const transitions = [];

    switch (String(scenario).toUpperCase()) {
      case 'EMPTY':
        // Todas las plazas libres
        for (const id of ['P1', 'P2', 'P3', 'P4']) {
          const res = parkingService.updateSpotStatus(id, 0, 'simulation');
          if (res.transition) transitions.push(res.transition);
        }
        break;

      case 'FULL':
        // Todas las plazas ocupadas
        for (const id of ['P1', 'P2', 'P3', 'P4']) {
          const res = parkingService.updateSpotStatus(id, 1, 'simulation');
          if (res.transition) transitions.push(res.transition);
        }
        break;

      case 'RANDOM':
        // Estados aleatorios
        for (const id of ['P1', 'P2', 'P3', 'P4']) {
          const rand = Math.random() > 0.5 ? 1 : 0;
          const res = parkingService.updateSpotStatus(id, rand, 'simulation');
          if (res.transition) transitions.push(res.transition);
        }
        break;

      case 'SENSOR_FAULT':
        // P1 libre, P2 ocupada, P3 con fallo de sensor, P4 ocupada
        const faultSetup = { P1: 0, P2: 1, P3: -1, P4: 1 };
        for (const [id, st] of Object.entries(faultSetup)) {
          const res = parkingService.updateSpotStatus(id, st, 'simulation');
          if (res.transition) transitions.push(res.transition);
        }
        break;

      case 'TRAFFIC_BURST':
        // Simular un lote de vehículos que entraron y salieron para poblar estadísticas
        const baseTime = Date.now() - 3600000 * 2; // Hace 2 horas
        for (let i = 0; i < 6; i++) {
          const randomSpot = `P${(i % 4) + 1}`;
          const entryOffset = Math.floor(Math.random() * 3600000);
          const duration = Math.floor(Math.random() * 1800) + 120; // Entre 2 y 32 minutos
          const entryTime = new Date(baseTime + entryOffset);
          const exitTime = new Date(entryTime.getTime() + duration * 1000);

          statisticsService.recordEntry(randomSpot, entryTime, 'simulation');
          statisticsService.recordStay(randomSpot, entryTime, exitTime, duration, 'simulation');
        }
        break;

      case 'RESET':
        return resetSimulation(req, res);

      default:
        return res.status(400).json({
          success: false,
          error: `Escenario no válido: '${scenario}'. Opciones: EMPTY, FULL, RANDOM, SENSOR_FAULT, TRAFFIC_BURST, RESET.`
        });
    }

    emitUpdates(transitions, 'simulation');

    return res.status(200).json({
      success: true,
      message: `Escenario '${scenario}' aplicado correctamente.`,
      data: {
        spots: parkingService.getAllSpots(),
        summary: parkingService.getAvailabilitySummary(),
        statistics: statisticsService.getStatistics()
      }
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
};

/**
 * POST /api/simulation/confirm-barrier
 * Permite simular manualmente la respuesta física del ESP32 cuando
 * la auto-confirmación automática está desactivada.
 */
const manualConfirmBarrier = (req, res) => {
  try {
    const { status = 'OPENED', commandId } = req.body;
    const active = barrierService.activeCommand;
    const targetCommandId = commandId || (active ? active.commandId : 'SIM_MANUAL');

    const result = barrierService.confirmPhysicalExecution(targetCommandId, status, 'simulation');

    return res.status(200).json({
      success: true,
      message: `Simulación de confirmación física completada: ${status}`,
      data: result.barrier
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      error: error.message
    });
  }
};

/**
 * POST /api/simulation/reset
 * Restablece la simulación completa a su estado inicial.
 */
const resetSimulation = (req, res) => {
  try {
    const freshParking = parkingService.resetSimulation();
    const freshBarrier = barrierService.reset();
    const freshStats = statisticsService.getStatistics();

    if (ioEmitter) {
      ioEmitter.emit('parking_update', {
        spots: freshParking.spots,
        summary: freshParking.summary,
        transitions: [],
        source: 'reset_simulation',
        timestamp: new Date().toISOString()
      });
      ioEmitter.emit('barrier_update', freshBarrier);
      ioEmitter.emit('statistics_update', freshStats);
    }

    return res.status(200).json({
      success: true,
      message: 'Simulación restablecida a su estado inicial correctamente.',
      data: {
        parking: freshParking,
        barrier: freshBarrier,
        statistics: freshStats
      }
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
};

/**
 * GET /api/simulation/status
 * Retorna el estado actual del simulador.
 */
const getSimulationStatus = (req, res) => {
  return res.status(200).json({
    success: true,
    data: {
      simulationActive: true,
      barrierAutoConfirm: barrierService.simulationAutoConfirm,
      barrierDelayMs: barrierService.simulationDelayMs,
      availableScenarios: ['EMPTY', 'FULL', 'RANDOM', 'SENSOR_FAULT', 'TRAFFIC_BURST', 'RESET']
    }
  });
};

module.exports = {
  toggleSpot,
  applyScenario,
  manualConfirmBarrier,
  getSimulationStatus,
  resetSimulation,
  setIoEmitter
};
