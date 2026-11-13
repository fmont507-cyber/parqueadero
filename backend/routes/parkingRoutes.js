/**
 * parkingRoutes.js
 * Rutas de la API REST para plazas de estacionamiento y estadísticas.
 */

const express = require('express');
const router = express.Router();
const parkingController = require('../controllers/parkingController');

// Consultar estado de las 4 plazas y resumen
router.get('/status', parkingController.getStatus);

// Actualizar múltiples plazas (usado por ESP32 y simulación)
router.post('/update', parkingController.updateFromEsp32);

// Actualizar una plaza individual
router.post('/spot/:id', parkingController.updateSingleSpot);
router.put('/spot/:id', parkingController.updateSingleSpot);

// Consultar estadísticas de ocupación y permanencia
router.get('/statistics', parkingController.getStatistics);

// Reiniciar todas las plazas a libre
router.post('/reset', parkingController.resetParking);

module.exports = router;
