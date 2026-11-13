/**
 * simulationRoutes.js
 * Rutas dedicadas a la consola de simulación del Smart Parking.
 */

const express = require('express');
const router = express.Router();
const simulationController = require('../controllers/simulationController');

// Alternar estado de una plaza en simulación
router.post('/toggle-spot', simulationController.toggleSpot);

// Aplicar un escenario predefinido (EMPTY, FULL, RANDOM, SENSOR_FAULT, TRAFFIC_BURST)
router.post('/scenario', simulationController.applyScenario);

// Simular manualmente la confirmación física del ESP32
router.post('/confirm-barrier', simulationController.manualConfirmBarrier);

// Restablecer la simulación al estado inicial
router.post('/reset', simulationController.resetSimulation);

// Consultar estado de la simulación
router.get('/status', simulationController.getSimulationStatus);

module.exports = router;
