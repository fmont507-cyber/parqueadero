/**
 * statisticsService.js
 * Servicio de métricas y estadísticas para Smart Parking.
 * Registra historial de permanencia, calcula promedios y distribución horaria.
 */

class StatisticsService {
  constructor() {
    // Registro de sesiones completadas de estacionamiento
    this.completedSessions = [];

    // Histograma de ocupación por horas del día (0 a 23)
    this.hourlyOccupancy = new Array(24).fill(0);

    // Registro de eventos para auditoría en memoria (máximo 100)
    this.eventLog = [];
  }

  /**
   * Registra una sesión completada cuando un vehículo sale de la plaza.
   * @param {string} spotId - Identificador de la plaza (ej. 'P1')
   * @param {Date|string} entryTime - Timestamp de entrada
   * @param {Date|string} exitTime - Timestamp de salida
   * @param {number} durationSeconds - Duración en segundos
   * @param {string} source - Origen del dato ('esp32' o 'simulation')
   */
  recordStay(spotId, entryTime, exitTime, durationSeconds, source = 'esp32') {
    const entryDate = new Date(entryTime);
    const exitDate = new Date(exitTime);
    const safeDuration = Math.max(1, Math.round(durationSeconds));

    const session = {
      id: `SES-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      spotId,
      entryTime: entryDate.toISOString(),
      exitTime: exitDate.toISOString(),
      durationSeconds: safeDuration,
      formattedDuration: this.formatDuration(safeDuration),
      source
    };

    this.completedSessions.push(session);

    // Mantener un límite razonable en memoria (últimas 1000 sesiones)
    if (this.completedSessions.length > 1000) {
      this.completedSessions.shift();
    }

    // Registrar en el log de eventos
    this.logEvent('VEHICLE_EXIT', {
      spotId,
      duration: session.formattedDuration,
      source
    });

    return session;
  }

  /**
   * Registra una entrada de vehículo para estadísticas horarias.
   * @param {string} spotId - Identificador de la plaza
   * @param {Date|string} entryTime - Timestamp
   * @param {string} source - Origen
   */
  recordEntry(spotId, entryTime = new Date(), source = 'esp32') {
    const date = new Date(entryTime);
    const hour = date.getHours();

    // Incrementar conteo para la hora de entrada
    this.hourlyOccupancy[hour] = (this.hourlyOccupancy[hour] || 0) + 1;

    this.logEvent('VEHICLE_ENTRY', {
      spotId,
      hour,
      source
    });
  }

  /**
   * Calcula el tiempo promedio de permanencia en segundos.
   * @returns {number}
   */
  getAverageStayDurationSeconds() {
    if (this.completedSessions.length === 0) return 0;
    const totalDuration = this.completedSessions.reduce((acc, curr) => acc + curr.durationSeconds, 0);
    return Math.round(totalDuration / this.completedSessions.length);
  }

  /**
   * Formatea segundos a texto legible (ej: "2h 15m 30s", "4m 12s", "45s")
   * @param {number} totalSeconds
   * @returns {string}
   */
  formatDuration(totalSeconds) {
    if (!totalSeconds || totalSeconds <= 0) return '0s';

    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    const parts = [];
    if (hours > 0) parts.push(`${hours}h`);
    if (minutes > 0) parts.push(`${minutes}m`);
    if (seconds > 0 || parts.length === 0) parts.push(`${seconds}s`);

    return parts.join(' ');
  }

  /**
   * Determina las horas pico de ocupación (las horas con mayor cantidad de entradas registradas)
   * @returns {Array<{hour: number, count: number, label: string}>}
   */
  getPeakHours() {
    const list = this.hourlyOccupancy.map((count, hour) => ({
      hour,
      label: `${String(hour).padStart(2, '0')}:00 - ${String((hour + 1) % 24).padStart(2, '0')}:00`,
      count
    }));

    // Ordenar de mayor a menor frecuencia
    return list.sort((a, b) => b.count - a.count).filter(item => item.count > 0).slice(0, 5);
  }

  /**
   * Obtiene resumen completo de estadísticas.
   * @returns {Object}
   */
  getStatistics() {
    const avgSeconds = this.getAverageStayDurationSeconds();
    const peakHours = this.getPeakHours();

    return {
      totalCompletedSessions: this.completedSessions.length,
      averageStayDurationSeconds: avgSeconds,
      averageStayDurationFormatted: this.formatDuration(avgSeconds),
      peakHours,
      hourlyDistribution: this.hourlyOccupancy,
      recentSessions: this.completedSessions.slice(-15).reverse(), // Últimas 15 sesiones
      recentEvents: this.eventLog.slice(-20).reverse()
    };
  }

  /**
   * Añade una entrada al registro de eventos.
   */
  logEvent(type, details = {}) {
    this.eventLog.push({
      id: `EVT-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: new Date().toISOString(),
      type,
      details
    });

    if (this.eventLog.length > 200) {
      this.eventLog.shift();
    }
  }

  /**
   * Limpia o reinicia las estadísticas (útil para pruebas y calibración)
   */
  resetStatistics() {
    this.completedSessions = [];
    this.hourlyOccupancy = new Array(24).fill(0);
    this.eventLog = [];
    this.logEvent('STATISTICS_RESET', { info: 'Estadísticas reiniciadas manualmente' });
  }
}

// Instancia singleton para compartir en el backend
const statisticsService = new StatisticsService();
module.exports = statisticsService;
