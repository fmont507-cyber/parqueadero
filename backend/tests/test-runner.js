/**
 * test-runner.js
 * Suite integral de pruebas unitarias y de integración para Smart Parking.
 * Valida reglas de negocio, cálculo de permanencia, estados de barrera y tolerancia a fallos.
 */

const assert = require('assert');
const http = require('http');
const parkingService = require('../services/parkingService');
const statisticsService = require('../services/statisticsService');
const barrierService = require('../services/barrierService');

let passedTests = 0;
let failedTests = 0;

function runTest(testName, testFn) {
  try {
    testFn();
    console.log(`  ✅ [PASS] ${testName}`);
    passedTests++;
  } catch (error) {
    console.error(`  ❌ [FAIL] ${testName}`);
    console.error(`     Error: ${error.message}`);
    failedTests++;
  }
}

async function runAsyncTest(testName, testFn) {
  try {
    await testFn();
    console.log(`  ✅ [PASS] ${testName}`);
    passedTests++;
  } catch (error) {
    console.error(`  ❌ [FAIL] ${testName}`);
    console.error(`     Error: ${error.message}`);
    failedTests++;
  }
}

console.log('\n======================================================');
console.log('🧪 INICIANDO PRUEBAS UNITARIAS Y DE INTEGRACIÓN');
console.log('======================================================\n');

// 1. Pruebas de ParkingService y resumen inicial
runTest('Estado inicial: 4 plazas libres (P1, P2, P3, P4)', () => {
  const summary = parkingService.getAvailabilitySummary();
  assert.strictEqual(summary.total, 4, 'Total debe ser 4');
  assert.strictEqual(summary.free, 4, 'Todas deben estar libres');
  assert.strictEqual(summary.occupied, 0, 'Ocupadas debe ser 0');
  assert.strictEqual(summary.error, 0, 'Error debe ser 0');
});

// 2. Transición: Libre -> Ocupada
runTest('Transición 0 -> 1: Ocupar plaza P1 registra timestamp de entrada', () => {
  const res = parkingService.updateSpotStatus('P1', 1, 'test');
  assert.strictEqual(res.updated, true);
  assert.strictEqual(res.spot.status, 1);
  assert.strictEqual(res.spot.statusText, 'OCUPADA');
  assert.ok(res.spot.occupiedSince, 'Debe tener occupiedSince registrado');
  assert.strictEqual(res.transition.type, 'ENTRY');

  const summary = parkingService.getAvailabilitySummary();
  assert.strictEqual(summary.free, 3);
  assert.strictEqual(summary.occupied, 1);
});

// 3. Transición: Ocupada -> Libre y cálculo de permanencia
runTest('Transición 1 -> 0: Desocupar plaza P1 calcula permanencia y limpia timestamp', () => {
  // Simulamos que el vehículo estuvo 5 minutos (300s) antes
  const fakeEntry = new Date(Date.now() - 300000).toISOString();
  parkingService.spots['P1'].occupiedSince = fakeEntry;

  const res = parkingService.updateSpotStatus('P1', 0, 'test');
  assert.strictEqual(res.spot.status, 0);
  assert.strictEqual(res.spot.statusText, 'LIBRE');
  assert.strictEqual(res.spot.occupiedSince, null);
  assert.strictEqual(res.transition.type, 'EXIT');
  assert.ok(res.transition.stayDurationSeconds >= 299, 'Duración calculada correcta');

  const summary = parkingService.getAvailabilitySummary();
  assert.strictEqual(summary.free, 4);
  assert.strictEqual(summary.occupied, 0);
});

// 4. Regla estricta: Falla de sensor nunca debe considerarse plaza libre
runTest('Regla de oro: Sensor en error (-1) NUNCA se contabiliza como plaza libre', () => {
  parkingService.updateSpotStatus('P3', -1, 'test');
  const summary = parkingService.getAvailabilitySummary();

  assert.strictEqual(summary.error, 1, 'Debe haber 1 plaza con error');
  assert.strictEqual(summary.free, 3, 'Plazas libres deben ser 3, NO 4');
  assert.strictEqual(summary.occupied, 0);

  const spotP3 = parkingService.spots['P3'];
  assert.strictEqual(spotP3.status, -1);
  assert.strictEqual(spotP3.statusText, 'ERROR');
  assert.strictEqual(spotP3.hasSensorError, true);
});

// 5. Estadísticas y cálculo de tiempo promedio
runTest('Cálculo de estadísticas y promedio de permanencia', () => {
  const stats = statisticsService.getStatistics();
  assert.ok(stats.totalCompletedSessions >= 1, 'Debe haber al menos 1 sesión');
  assert.ok(stats.averageStayDurationSeconds > 0, 'El promedio debe ser mayor a 0');
  assert.ok(stats.averageStayDurationFormatted.length > 0, 'Formato de duración debe ser texto');
});

// 6. Protocolo de 3 fases de la barrera
runTest('Barrera Fase 1 y 2: Solicitud OPEN pasa a MOVING y DISPATCHED_TO_ESP32', () => {
  // Desactivamos auto-confirmación automática temporalmente para validar cada paso
  barrierService.setSimulationAutoConfirm(false);

  const reqRes = barrierService.requestAction('OPEN', 'test_user');
  assert.strictEqual(reqRes.success, true);
  assert.strictEqual(barrierService.physicalState, 'MOVING', 'El estado físico pasa a MOVING');
  assert.strictEqual(barrierService.commandProcessState, 'DISPATCHED_TO_ESP32');
  assert.strictEqual(barrierService.activeCommand.action, 'OPEN');
  assert.strictEqual(barrierService.activeCommand.phase, 'DISPATCHED_TO_ESP32');
});

runTest('Barrera Fase 3: Confirmación física real del ESP32', () => {
  const confirmRes = barrierService.confirmPhysicalExecution(
    barrierService.activeCommand.commandId,
    'OPENED',
    'esp32'
  );

  assert.strictEqual(confirmRes.success, true);
  assert.strictEqual(barrierService.physicalState, 'OPENED', 'Estado confirmado físicamente');
  assert.strictEqual(barrierService.commandProcessState, 'IDLE');
  assert.strictEqual(barrierService.activeCommand.phase, 'CONFIRMED_BY_HARDWARE');

  // Reactivar simulación automática
  barrierService.setSimulationAutoConfirm(true);
});

// 7. Prueba del payload completo como lo enviará el ESP32
runTest('Payload completo estilo ESP32: {"parking": {"P1": 0, "P2": 1, "P3": 0, "P4": 1}}', () => {
  const payload = {
    parking: {
      P1: 0,
      P2: 1,
      P3: 0,
      P4: 1
    }
  };

  const result = parkingService.updateMultipleSpots(payload, 'esp32');
  assert.strictEqual(result.summary.free, 2);
  assert.strictEqual(result.summary.occupied, 2);
  assert.strictEqual(result.summary.error, 0);
  assert.strictEqual(result.spots['P1'].status, 0);
  assert.strictEqual(result.spots['P2'].status, 1);
  assert.strictEqual(result.spots['P3'].status, 0);
  assert.strictEqual(result.spots['P4'].status, 1);
});

// Resumen de pruebas
setTimeout(() => {
  console.log('\n======================================================');
  console.log(`📊 RESULTADOS: ${passedTests} aprobadas | ${failedTests} fallidas`);
  console.log('======================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}, 100);
