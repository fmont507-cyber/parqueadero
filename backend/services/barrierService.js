/**
 * barrierService.js
 * Servicio de control de barrera de acceso vehicular para Smart Parking.
 * 
 * Implementa el protocolo de 3 fases exigido:
 * 1. Orden solicitada (por el usuario en el frontend o API).
 * 2. Orden despachada hacia el ESP32 (mediante WebSocket o HTTP polling).
 * 3. Confirmación física real devuelta por el microcontrolador (sensores de fin de carrera / servo).
 * 
 * Incluye temporizadores y modo de simulación configurable.
 */

const statisticsService = require('./statisticsService');

class BarrierService {
  constructor() {
    // Estado físico confirmado por el hardware
    this.physicalState = 'CLOSED'; // 'CLOSED', 'OPENED', 'MOVING', 'UNKNOWN', 'ERROR'

    // Estado lógico solicitado
    this.logicalState = 'CLOSED';  // 'CLOSED', 'OPENED'

    // Estado del proceso de comando actual
    this.commandProcessState = 'IDLE'; // 'IDLE', 'REQUESTED', 'DISPATCHED_TO_ESP32', 'CONFIRMED', 'TIMEOUT'

    // Registro del comando activo
    this.activeCommand = null;

    // Historial reciente de comandos (últimos 20)
    this.commandHistory = [];

    // Modo de auto-confirmación para simulación (desactivado por defecto: NO simular confirmación física sin hardware real)
    this.simulationAutoConfirm = false;
    this.simulationDelayMs = 1500;
    this.autoConfirmTimer = null;

    // Callback para emitir eventos por WebSocket cuando cambie el estado
    this.onStateChangeCallback = null;
  }

  /**
   * Registra un callback que se llamará ante cualquier cambio de estado
   * (usado para emitir por Socket.IO al frontend).
   */
  setStateChangeCallback(fn) {
    this.onStateChangeCallback = fn;
  }

  /**
   * Notifica el cambio de estado si el callback está registrado.
   */
  notifyChange() {
    if (typeof this.onStateChangeCallback === 'function') {
      this.onStateChangeCallback(this.getStatus());
    }
  }

  /**
   * Devuelve el estado completo y discriminado de la barrera.
   */
  getStatus() {
    return {
      physicalState: this.physicalState,
      logicalState: this.logicalState,
      commandProcessState: this.commandProcessState,
      activeCommand: this.activeCommand,
      simulationAutoConfirm: this.simulationAutoConfirm,
      simulationDelayMs: this.simulationDelayMs,
      isMoving: this.physicalState === 'MOVING',
      timestamp: new Date().toISOString()
    };
  }

  /**
   * Paso 1: El frontend o usuario solicita abrir o cerrar la barrera.
   * @param {'OPEN'|'CLOSE'} action
   * @param {string} source - 'web', 'api', 'simulation'
   */
  requestAction(action, source = 'web') {
    const normalizedAction = String(action).toUpperCase().trim();

    if (!['OPEN', 'CLOSE'].includes(normalizedAction)) {
      throw new Error(`Acción de barrera no válida: '${action}'. Debe ser 'OPEN' o 'CLOSE'.`);
    }

    // Si ya está físicamente en esa posición y no hay comando en tránsito
    const targetState = normalizedAction === 'OPEN' ? 'OPENED' : 'CLOSED';
    if (this.physicalState === targetState && this.commandProcessState === 'IDLE') {
      return {
        success: true,
        alreadyInState: true,
        message: `La barrera ya se encuentra físicamente en estado ${targetState}.`,
        barrier: this.getStatus()
      };
    }

    // Cancelar cualquier temporizador de simulación previo
    if (this.autoConfirmTimer) {
      clearTimeout(this.autoConfirmTimer);
      this.autoConfirmTimer = null;
    }

    const commandId = `CMD-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const now = new Date().toISOString();

    this.activeCommand = {
      commandId,
      action: normalizedAction,
      targetState,
      requestedBy: source,
      requestedAt: now,
      dispatchedAt: null,
      confirmedAt: null,
      phase: 'REQUESTED' // 1. Orden solicitada
    };

    this.commandProcessState = 'REQUESTED';
    this.logicalState = normalizedAction === 'OPEN' ? 'OPENED' : 'CLOSED';
    // OJO: el physicalState aún NO cambia, porque solo fue solicitada
    this.physicalState = 'MOVING';

    statisticsService.logEvent('BARRIER_COMMAND_REQUESTED', {
      commandId,
      action: normalizedAction,
      source
    });

    this.notifyChange();

    // Inmediatamente marcamos despachado hacia el canal de hardware
    this.markDispatchedToHardware(commandId);

    // Si la simulación con auto-confirmación está habilitada, programar la confirmación física
    if (this.simulationAutoConfirm) {
      this.autoConfirmTimer = setTimeout(() => {
        this.confirmPhysicalExecution(commandId, targetState, 'simulation');
      }, this.simulationDelayMs);
    }

    return {
      success: true,
      commandId,
      message: `Comando ${normalizedAction} registrado. Esperando confirmación física del ESP32.`,
      barrier: this.getStatus()
    };
  }

  /**
   * Paso 2: La orden fue enviada por Wi-Fi / MQTT / WebSocket hacia el ESP32.
   */
  markDispatchedToHardware(commandId) {
    if (!this.activeCommand || this.activeCommand.commandId !== commandId) return;

    this.activeCommand.dispatchedAt = new Date().toISOString();
    this.activeCommand.phase = 'DISPATCHED_TO_ESP32'; // 2. Orden enviada al ESP32
    this.commandProcessState = 'DISPATCHED_TO_ESP32';

    statisticsService.logEvent('BARRIER_COMMAND_DISPATCHED', {
      commandId,
      action: this.activeCommand.action
    });

    this.notifyChange();
  }

  /**
   * Paso 3: El ESP32 envía confirmación de que el servo/motor completó el movimiento
   * y los sensores de final de carrera validaron la posición física real.
   * @param {string} commandId - ID del comando o 'manual'
   * @param {'OPENED'|'CLOSED'|'ERROR'} confirmedPhysicalState
   * @param {string} source - 'esp32' o 'simulation'
   */
  confirmPhysicalExecution(commandId, confirmedPhysicalState, source = 'esp32') {
    const now = new Date().toISOString();
    const upperState = String(confirmedPhysicalState).toUpperCase();

    if (!['OPENED', 'CLOSED', 'ERROR'].includes(upperState)) {
      throw new Error(`Estado físico no válido: '${confirmedPhysicalState}'. Valores válidos: OPENED, CLOSED, ERROR.`);
    }

    // Cancelar timer de simulación si aún estuviera corriendo
    if (this.autoConfirmTimer) {
      clearTimeout(this.autoConfirmTimer);
      this.autoConfirmTimer = null;
    }

    this.physicalState = upperState;

    if (this.activeCommand) {
      this.activeCommand.confirmedAt = now;
      this.activeCommand.physicalResult = upperState;
      this.activeCommand.phase = 'CONFIRMED_BY_HARDWARE'; // 3. Confirmación física del ESP32
      this.activeCommand.confirmedSource = source;

      // Guardar en historial
      this.commandHistory.unshift({ ...this.activeCommand });
      if (this.commandHistory.length > 20) {
        this.commandHistory.pop();
      }
    }

    this.commandProcessState = upperState === 'ERROR' ? 'ERROR' : 'IDLE';

    statisticsService.logEvent('BARRIER_PHYSICAL_CONFIRMATION', {
      commandId,
      confirmedPhysicalState: upperState,
      source
    });

    this.notifyChange();

    return {
      success: true,
      physicalState: this.physicalState,
      message: `Confirmación física de barrera procesada: ${upperState} (origen: ${source})`,
      barrier: this.getStatus()
    };
  }

  /**
   * Configura la auto-confirmación en modo simulación.
   */
  setSimulationAutoConfirm(enabled, delayMs = 1500) {
    this.simulationAutoConfirm = Boolean(enabled);
    this.simulationDelayMs = Number(delayMs) || 1500;
    this.notifyChange();
    return {
      simulationAutoConfirm: this.simulationAutoConfirm,
      simulationDelayMs: this.simulationDelayMs
    };
  }

  /**
   * Obtiene los últimos comandos procesados.
   */
  /**
   * Restablece el estado de la barrera a cerrado inicial.
   */
  reset() {
    if (this.autoConfirmTimer) {
      clearTimeout(this.autoConfirmTimer);
      this.autoConfirmTimer = null;
    }
    this.physicalState = 'CLOSED';
    this.logicalState = 'CLOSED';
    this.commandProcessState = 'IDLE';
    this.activeCommand = null;
    this.notifyChange();
    return this.getStatus();
  }
}

const barrierService = new BarrierService();
module.exports = barrierService;
