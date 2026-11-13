/**
 * barrierController.js
 * Controlador HTTP para el sistema de control de barrera.
 */

const barrierService = require('../services/barrierService');

let ioEmitter = null;

const setIoEmitter = (io) => {
  ioEmitter = io;
  // Registrar listener del servicio para propagar por WebSocket
  barrierService.setStateChangeCallback((barrierStatus) => {
    if (ioEmitter) {
      ioEmitter.emit('barrier_update', barrierStatus);
    }
  });
};

/**
 * GET /api/barrier/status
 * Retorna el estado actual de la barrera (físico, lógico y comando en curso).
 */
const getStatus = (req, res) => {
  try {
    const status = barrierService.getStatus();
    return res.status(200).json({
      success: true,
      data: status
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
};

/**
 * POST /api/barrier/command
 * Solicita una acción de apertura o cierre (Paso 1).
 * Formato: { "action": "OPEN" | "CLOSE", "source": "web" | "api" }
 */
const requestAction = (req, res) => {
  try {
    const { action, source = 'web' } = req.body;

    if (!action) {
      return res.status(400).json({
        success: false,
        error: "El campo 'action' es requerido ('OPEN' o 'CLOSE')."
      });
    }

    const result = barrierService.requestAction(action, source);

    return res.status(200).json({
      success: true,
      message: result.message,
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
 * POST /api/barrier/confirm
 * Recibe la confirmación física real del microcontrolador ESP32 (Paso 3).
 * Formato: { "status": "OPENED" | "CLOSED" | "ERROR", "commandId": "...", "source": "esp32" }
 */
const confirmPhysical = (req, res) => {
  try {
    const { status, commandId, source = 'esp32' } = req.body;

    if (!status) {
      return res.status(400).json({
        success: false,
        error: "El campo 'status' es obligatorio ('OPENED', 'CLOSED', 'ERROR')."
      });
    }

    const result = barrierService.confirmPhysicalExecution(commandId, status, source);

    return res.status(200).json({
      success: true,
      message: result.message,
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
 * GET /api/barrier/history
 * Devuelve el historial de comandos de barrera procesados.
 */
const getHistory = (req, res) => {
  try {
    const history = barrierService.getCommandHistory();
    return res.status(200).json({
      success: true,
      data: history
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
};

/**
 * POST /api/barrier/simulation-config
 * Configura si el simulador auto-confirma físicamente y el retardo en ms.
 */
const setSimulationConfig = (req, res) => {
  try {
    const { autoConfirm, delayMs } = req.body;
    const config = barrierService.setSimulationAutoConfirm(autoConfirm, delayMs);
    return res.status(200).json({
      success: true,
      message: 'Configuración de simulación de barrera actualizada.',
      data: config
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      error: error.message
    });
  }
};

module.exports = {
  getStatus,
  requestAction,
  confirmPhysical,
  getHistory,
  setSimulationConfig,
  setIoEmitter
};
