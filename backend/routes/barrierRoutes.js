/**
 * barrierRoutes.js
 * Rutas de la API REST para el control de barrera de entrada.
 */

const express = require('express');
const router = express.Router();
const barrierController = require('../controllers/barrierController');

// Consultar estado de la barrera (físico, lógico y comando en curso)
router.get('/status', barrierController.getStatus);

// Solicitar apertura o cierre de barrera (Paso 1)
router.post('/command', barrierController.requestAction);

// Confirmación física devuelta por el ESP32 (Paso 3)
router.post('/confirm', barrierController.confirmPhysical);

// Historial reciente de comandos
router.get('/history', barrierController.getHistory);

// Configuración de auto-confirmación para simulación
router.post('/simulation-config', barrierController.setSimulationConfig);

module.exports = router;
