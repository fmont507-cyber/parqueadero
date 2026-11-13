/**
 * parkingService.js
 * Servicio de gestión de las 4 plazas de estacionamiento (P1, P2, P3, P4).
 * Controla el ciclo de vida, transiciones de estado, cálculo de permanencia
 * y garantiza que ninguna plaza con error sea mostrada como libre.
 */

const statisticsService = require('./statisticsService');

// Estados posibles
const SPOT_STATES = {
  FREE: 0,
  OCCUPIED: 1,
  ERROR: -1
};

class ParkingService {
  constructor() {
    this.validSpotIds = ['P1', 'P2', 'P3', 'P4'];

    // Estructura en memoria de las 4 plazas
    this.spots = {
      P1: this.createInitialSpot('P1'),
      P2: this.createInitialSpot('P2'),
      P3: this.createInitialSpot('P3'),
      P4: this.createInitialSpot('P4')
    };
  }

  /**
   * Crea la estructura de datos inicial para una plaza.
   */
  createInitialSpot(id) {
    return {
      id,
      status: SPOT_STATES.FREE, // Inicialmente libre (0)
      statusText: 'LIBRE',      // 'LIBRE', 'OCUPADA', 'ERROR'
      occupiedSince: null,     // ISO timestamp cuando se ocupa
      currentStayDurationSeconds: 0,
      lastUpdated: new Date().toISOString(),
      source: 'system_init',    // 'esp32' | 'simulation' | 'system_init'
      hasSensorError: false,
      sensorErrorMessage: null
    };
  }

  /**
   * Valida y normaliza el código de estado recibido.
   * 0 -> Libre
   * 1 -> Ocupada
   * Cualquier otro valor, -1, 'error', null, undefined -> Error (-1)
   */
  normalizeStatus(rawStatus) {
    if (rawStatus === 0 || rawStatus === '0') {
      return { status: SPOT_STATES.FREE, text: 'LIBRE', isError: false };
    }
    if (rawStatus === 1 || rawStatus === '1') {
      return { status: SPOT_STATES.OCCUPIED, text: 'OCUPADA', isError: false };
    }
    // Estado de error / desconocido: NUNCA considerarse libre
    return {
      status: SPOT_STATES.ERROR,
      text: 'ERROR',
      isError: true,
      reason: `Valor inválido o sensor defectuoso: ${rawStatus}`
    };
  }

  /**
   * Actualiza el estado de una sola plaza.
   * @param {string} spotId - 'P1', 'P2', 'P3' o 'P4'
   * @param {number|string} rawStatus - 0, 1 o error
   * @param {string} source - 'esp32' o 'simulation'
   * @returns {{ updated: boolean, spot: Object, transition: Object|null }}
   */
  updateSpotStatus(spotId, rawStatus, source = 'esp32') {
    const upperId = String(spotId).trim().toUpperCase();

    if (!this.validSpotIds.includes(upperId)) {
      throw new Error(`Plaza no válida: '${spotId}'. Las plazas válidas son P1, P2, P3 y P4.`);
    }

    const currentSpot = this.spots[upperId];
    const normalized = this.normalizeStatus(rawStatus);
    const now = new Date();
    const previousStatus = currentSpot.status;
    let transition = null;

    // Detectar transición: Libre (0) -> Ocupada (1)
    if (previousStatus === SPOT_STATES.FREE && normalized.status === SPOT_STATES.OCCUPIED) {
      currentSpot.occupiedSince = now.toISOString();
      statisticsService.recordEntry(upperId, now, source);
      transition = {
        type: 'ENTRY',
        spotId: upperId,
        timestamp: now.toISOString(),
        previousStatus: 'LIBRE',
        newStatus: 'OCUPADA'
      };
    }
    // Detectar transición: Ocupada (1) -> Libre (0)
    else if (previousStatus === SPOT_STATES.OCCUPIED && normalized.status === SPOT_STATES.FREE) {
      const entryTime = currentSpot.occupiedSince ? new Date(currentSpot.occupiedSince) : now;
      const durationSeconds = Math.max(1, Math.round((now.getTime() - entryTime.getTime()) / 1000));

      const recordedSession = statisticsService.recordStay(upperId, entryTime, now, durationSeconds, source);

      transition = {
        type: 'EXIT',
        spotId: upperId,
        timestamp: now.toISOString(),
        previousStatus: 'OCUPADA',
        newStatus: 'LIBRE',
        stayDurationSeconds: durationSeconds,
        formattedDuration: recordedSession.formattedDuration
      };

      currentSpot.occupiedSince = null;
    }
    // Transición hacia ERROR desde Ocupado o Libre
    else if (normalized.isError && previousStatus !== SPOT_STATES.ERROR) {
      transition = {
        type: 'SENSOR_ERROR',
        spotId: upperId,
        timestamp: now.toISOString(),
        previousStatus: currentSpot.statusText,
        newStatus: 'ERROR',
        reason: normalized.reason
      };
      statisticsService.logEvent('SENSOR_ERROR', { spotId: upperId, reason: normalized.reason, source });
    }
    // Recuperación de ERROR -> Libre
    else if (previousStatus === SPOT_STATES.ERROR && normalized.status === SPOT_STATES.FREE) {
      if (currentSpot.occupiedSince) {
        // Si estuvo ocupado previamente antes del error, cerramos la sesión
        const entryTime = new Date(currentSpot.occupiedSince);
        const durationSeconds = Math.max(1, Math.round((now.getTime() - entryTime.getTime()) / 1000));
        statisticsService.recordStay(upperId, entryTime, now, durationSeconds, source);
        currentSpot.occupiedSince = null;
      }
      transition = {
        type: 'RECOVERED_TO_FREE',
        spotId: upperId,
        timestamp: now.toISOString(),
        previousStatus: 'ERROR',
        newStatus: 'LIBRE'
      };
    }

    // Actualizar propiedades del spot
    currentSpot.status = normalized.status;
    currentSpot.statusText = normalized.text;
    currentSpot.hasSensorError = normalized.isError;
    currentSpot.sensorErrorMessage = normalized.isError ? normalized.reason : null;
    currentSpot.lastUpdated = now.toISOString();
    currentSpot.source = source;

    return {
      updated: true,
      spot: this.getSpotWithCalculatedDuration(upperId),
      transition
    };
  }

  /**
   * Actualiza múltiples plazas a la vez (útil cuando el ESP32 envía un payload completo).
   * Formato esperado: { "parking": { "P1": 0, "P2": 1, "P3": 0, "P4": 1 } }
   * o directamente { "P1": 0, "P2": 1, ... }
   */
  updateMultipleSpots(data, source = 'esp32') {
    const parkingData = data.parking || data;
    const transitions = [];

    if (!parkingData || typeof parkingData !== 'object') {
      throw new Error("El cuerpo de la solicitud debe contener un objeto 'parking' con las claves P1, P2, P3 y/o P4.");
    }

    for (const spotId of this.validSpotIds) {
      if (Object.prototype.hasOwnProperty.call(parkingData, spotId)) {
        const result = this.updateSpotStatus(spotId, parkingData[spotId], source);
        if (result.transition) {
          transitions.push(result.transition);
        }
      }
    }

    return {
      spots: this.getAllSpots(),
      summary: this.getAvailabilitySummary(),
      transitions
    };
  }

  /**
   * Retorna una plaza enriquecida con la duración actual si está ocupada.
   */
  getSpotWithCalculatedDuration(spotId) {
    const spot = { ...this.spots[spotId] };
    if (spot.status === SPOT_STATES.OCCUPIED && spot.occupiedSince) {
      const now = Date.now();
      const entryTime = new Date(spot.occupiedSince).getTime();
      spot.currentStayDurationSeconds = Math.max(0, Math.round((now - entryTime) / 1000));
      spot.currentStayDurationFormatted = statisticsService.formatDuration(spot.currentStayDurationSeconds);
    } else {
      spot.currentStayDurationSeconds = 0;
      spot.currentStayDurationFormatted = '0s';
    }
    return spot;
  }

  /**
   * Obtiene el estado actual de todas las plazas.
   */
  getAllSpots() {
    const result = {};
    for (const id of this.validSpotIds) {
      result[id] = this.getSpotWithCalculatedDuration(id);
    }
    return result;
  }

  /**
   * Calcula el resumen de disponibilidad asegurando que una plaza
   * con error NUNCA sea contabilizada como libre.
   */
  getAvailabilitySummary() {
    let free = 0;
    let occupied = 0;
    let error = 0;

    for (const id of this.validSpotIds) {
      const status = this.spots[id].status;
      if (status === SPOT_STATES.FREE) {
        free++;
      } else if (status === SPOT_STATES.OCCUPIED) {
        occupied++;
      } else {
        error++; // Plazas con error o desconocidas
      }
    }

    return {
      total: 4,
      free,
      occupied,
      error,
      occupancyPercentage: Math.round((occupied / 4) * 100),
      timestamp: new Date().toISOString()
    };
  }

  /**
   * Retorna todo el estado del estacionamiento para clientes web y ESP32.
   */
  getFullState() {
    return {
      spots: this.getAllSpots(),
      summary: this.getAvailabilitySummary()
    };
  }

  /**
   * Reinicia todas las plazas al estado libre (usado en simulación/reset).
   */
  resetAll(source = 'manual_reset') {
    const transitions = [];
    for (const id of this.validSpotIds) {
      const res = this.updateSpotStatus(id, SPOT_STATES.FREE, source);
      if (res.transition) transitions.push(res.transition);
    }
    return {
      spots: this.getAllSpots(),
      summary: this.getAvailabilitySummary(),
      transitions
    };
  }

  /**
   * Restablecimiento completo de la simulación:
   * Restablece las 4 plazas a LIBRE y reinicia estadísticas de prueba.
   */
  resetSimulation() {
    for (const id of this.validSpotIds) {
      this.spots[id] = this.createInitialSpot(id);
    }
    statisticsService.resetStatistics();
    return {
      spots: this.getAllSpots(),
      summary: this.getAvailabilitySummary()
    };
  }
}

const parkingService = new ParkingService();
module.exports = parkingService;
