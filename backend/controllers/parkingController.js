/**
 * parkingController.js
 * Controlador HTTP para las plazas de estacionamiento.
 */

const parkingService = require('../services/parkingService');
const statisticsService = require('../services/statisticsService');

// Referencia al emisor de Socket.IO (inyectado desde server.js)
let ioEmitter = null;

const setIoEmitter = (io) => {
  ioEmitter = io;
};

/**
 * GET /api/parking/status
 * Retorna el estado actual de las 4 plazas y el resumen de ocupación.
 */
const getStatus = (req, res) => {
  try {
    const fullState = parkingService.getFullState();
    return res.status(200).json({
      success: true,
      data: fullState
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
};

/**
 * POST /api/parking/update
 * Recibe la telemetría enviada por el ESP32 o la simulación.
 * Formato aceptado:
 * {
 *   "parking": { "P1": 0, "P2": 1, "P3": 0, "P4": 1 },
 *   "source": "esp32" | "simulation"
 * }
 */
const updateFromEsp32 = (req, res) => {
  try {
    const { parking, source = 'esp32' } = req.body;

    if (!parking || typeof parking !== 'object') {
      return res.status(400).json({
        success: false,
        error: "Formato inválido. Se requiere un objeto 'parking' con claves P1, P2, P3 y/o P4."
      });
    }

    const result = parkingService.updateMultipleSpots(parking, source);

    // Notificar en tiempo real a todos los clientes web conectados
    if (ioEmitter) {
      ioEmitter.emit('parking_update', {
        spots: result.spots,
        summary: result.summary,
        transitions: result.transitions,
        source,
        timestamp: new Date().toISOString()
      });

      // Si hubo entradas o salidas, también emitir actualización de estadísticas
      if (result.transitions && result.transitions.length > 0) {
        ioEmitter.emit('statistics_update', statisticsService.getStatistics());
      }
    }

    return res.status(200).json({
      success: true,
      message: 'Plazas actualizadas correctamente.',
      data: result
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      error: error.message
    });
  }
};

/**
 * POST /api/parking/spot/:id
 * Actualiza el estado de una sola plaza específica.
 */
const updateSingleSpot = (req, res) => {
  try {
    const { id } = req.params;
    const { status, source = 'manual' } = req.body;

    if (status === undefined || status === null) {
      return res.status(400).json({
        success: false,
        error: "El campo 'status' es obligatorio (0: Libre, 1: Ocupada, -1: Error)."
      });
    }

    const result = parkingService.updateSpotStatus(id, status, source);
    const summary = parkingService.getAvailabilitySummary();
    const allSpots = parkingService.getAllSpots();

    if (ioEmitter) {
      ioEmitter.emit('parking_update', {
        spots: allSpots,
        summary,
        transitions: result.transition ? [result.transition] : [],
        source,
        timestamp: new Date().toISOString()
      });

      if (result.transition) {
        ioEmitter.emit('statistics_update', statisticsService.getStatistics());
      }
    }

    return res.status(200).json({
      success: true,
      data: {
        spot: result.spot,
        summary,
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
 * GET /api/parking/statistics
 * Retorna las métricas históricas, promedios y horas pico.
 */
const getStatistics = (req, res) => {
  try {
    const stats = statisticsService.getStatistics();
    return res.status(200).json({
      success: true,
      data: stats
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
};

/**
 * POST /api/parking/reset
 * Reinicia las plazas a libre (útil para pruebas de laboratorio).
 */
const resetParking = (req, res) => {
  try {
    const { source = 'reset_api' } = req.body;
    const result = parkingService.resetAll(source);

    if (ioEmitter) {
      ioEmitter.emit('parking_update', {
        spots: result.spots,
        summary: result.summary,
        transitions: result.transitions,
        source,
        timestamp: new Date().toISOString()
      });
      ioEmitter.emit('statistics_update', statisticsService.getStatistics());
    }

    return res.status(200).json({
      success: true,
      message: 'Todas las plazas han sido reiniciadas a LIBRE.',
      data: result
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
};

module.exports = {
  getStatus,
  updateFromEsp32,
  updateSingleSpot,
  getStatistics,
  resetParking,
  setIoEmitter
};
