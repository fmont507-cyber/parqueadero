/**
 * phase2-interactive-test.js
 * Valida de forma rigurosa las 10 pruebas obligatorias solicitadas por el usuario:
 * 1. Alternar P1 de libre a ocupada.
 * 2. Alternar P1 de ocupada a libre.
 * 3. Ocupar las cuatro plazas (FULL).
 * 4. Liberar las cuatro plazas (EMPTY).
 * 5. Colocar P3 en estado de error (-1).
 * 6. Comprobar que los contadores se actualizan.
 * 7. Comprobar que el historial registra los cambios.
 * 8. Comprobar que Socket.IO actualiza la interfaz.
 * 9. Probar apertura y cierre de barrera en simulación.
 * 10. Recargar la página (GET /api/parking/status) y verificar persistencia de estados.
 */

const assert = require('assert');
const http = require('http');
const { io: Client } = require('socket.io-client');
const { startServer, server } = require('../server');

const TEST_PORT = 3003;

function request(options, postData = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data) });
        } catch (e) {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });
    req.on('error', reject);
    if (postData) {
      req.write(JSON.stringify(postData));
    }
    req.end();
  });
}

async function run10MandatoryTests() {
  console.log('\n======================================================');
  console.log('🧪 EJECUTANDO LAS 10 PRUEBAS OBLIGATORIAS (FASE 2)');
  console.log('======================================================\n');

  await startServer(TEST_PORT);

  // Conectar cliente Socket.IO para verificar recepción en tiempo real
  const socketClient = Client(`http://localhost:${TEST_PORT}`, {
    transports: ['websocket', 'polling']
  });

  const socketEvents = [];
  socketClient.on('parking_update', (data) => socketEvents.push({ type: 'parking', data }));
  socketClient.on('barrier_update', (data) => socketEvents.push({ type: 'barrier', data }));
  socketClient.on('statistics_update', (data) => socketEvents.push({ type: 'stats', data }));

  await new Promise(r => socketClient.on('connect', r));
  console.log('⚡ Socket.IO conectado y listo para escuchar eventos.\n');

  // 0. Restablecer simulación a estado limpio inicial
  await request({
    hostname: '127.0.0.1',
    port: TEST_PORT,
    path: '/api/simulation/reset',
    method: 'POST'
  });

  // PRUEBA 1: Alternar P1 de libre a ocupada
  console.log('1. Probando: Alternar P1 de libre a ocupada...');
  const t1 = await request({
    hostname: '127.0.0.1',
    port: TEST_PORT,
    path: '/api/simulation/toggle-spot',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { spotId: 'P1' });

  assert.strictEqual(t1.status, 200);
  assert.strictEqual(t1.body.data.spot.status, 1, 'P1 debe estar ocupada (1)');
  assert.strictEqual(t1.body.data.summary.occupied, 1);
  assert.strictEqual(t1.body.data.summary.free, 3);
  console.log('   ✅ P1 cambió exitosamente a OCUPADA (1). Contadores: 3 Libres, 1 Ocupada');

  // PRUEBA 2: Alternar P1 de ocupada a libre
  console.log('2. Probando: Alternar P1 de ocupada a libre...');
  const t2 = await request({
    hostname: '127.0.0.1',
    port: TEST_PORT,
    path: '/api/simulation/toggle-spot',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { spotId: 'P1' });

  assert.strictEqual(t2.status, 200);
  assert.strictEqual(t2.body.data.spot.status, 0, 'P1 debe estar libre (0)');
  assert.strictEqual(t2.body.data.summary.occupied, 0);
  assert.strictEqual(t2.body.data.summary.free, 4);
  console.log('   ✅ P1 volvió exitosamente a LIBRE (0). Contadores: 4 Libres, 0 Ocupadas');

  // PRUEBA 3: Ocupar las cuatro plazas (FULL)
  console.log('3. Probando: Ocupar las cuatro plazas (Escenario FULL)...');
  const t3 = await request({
    hostname: '127.0.0.1',
    port: TEST_PORT,
    path: '/api/simulation/scenario',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { scenario: 'FULL' });

  assert.strictEqual(t3.status, 200);
  assert.strictEqual(t3.body.data.summary.occupied, 4);
  assert.strictEqual(t3.body.data.summary.free, 0);
  assert.strictEqual(t3.body.data.spots.P1.status, 1);
  assert.strictEqual(t3.body.data.spots.P2.status, 1);
  assert.strictEqual(t3.body.data.spots.P3.status, 1);
  assert.strictEqual(t3.body.data.spots.P4.status, 1);
  console.log('   ✅ Las cuatro plazas (P1..P4) pasaron a OCUPADAS (4 ocupadas, 0 libres)');

  // PRUEBA 4: Liberar las cuatro plazas (EMPTY)
  console.log('4. Probando: Liberar las cuatro plazas (Escenario EMPTY)...');
  const t4 = await request({
    hostname: '127.0.0.1',
    port: TEST_PORT,
    path: '/api/simulation/scenario',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { scenario: 'EMPTY' });

  assert.strictEqual(t4.status, 200);
  assert.strictEqual(t4.body.data.summary.occupied, 0);
  assert.strictEqual(t4.body.data.summary.free, 4);
  console.log('   ✅ Las cuatro plazas pasaron a LIBRES (0 ocupadas, 4 libres)');

  // PRUEBA 5: Colocar P3 en estado de error
  console.log('5. Probando: Colocar P3 en estado de error (-1)...');
  const t5 = await request({
    hostname: '127.0.0.1',
    port: TEST_PORT,
    path: '/api/simulation/toggle-spot',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { spotId: 'P3', targetStatus: -1 });

  assert.strictEqual(t5.status, 200);
  assert.strictEqual(t5.body.data.spot.status, -1);
  assert.strictEqual(t5.body.data.spot.hasSensorError, true);
  console.log('   ✅ P3 colocado en ERROR (-1)');

  // PRUEBA 6: Comprobar que los contadores se actualizan y que el error no computa como libre
  console.log('6. Probando: Comprobación de contadores con error presente...');
  const t6 = await request({
    hostname: '127.0.0.1',
    port: TEST_PORT,
    path: '/api/parking/status',
    method: 'GET'
  });

  assert.strictEqual(t6.body.data.summary.total, 4);
  assert.strictEqual(t6.body.data.summary.error, 1, 'Debe haber 1 error');
  assert.strictEqual(t6.body.data.summary.free, 3, 'Plazas libres deben ser 3, NO 4');
  console.log(`   ✅ Contadores correctos: Total: 4, Libres: ${t6.body.data.summary.free}, Ocupadas: ${t6.body.data.summary.occupied}, Error: ${t6.body.data.summary.error}`);

  // PRUEBA 7: Comprobar que el historial registra los cambios
  console.log('7. Probando: Comprobar que el historial y estadísticas registran los cambios...');
  const t7 = await request({
    hostname: '127.0.0.1',
    port: TEST_PORT,
    path: '/api/parking/statistics',
    method: 'GET'
  });

  assert.ok(t7.body.data.totalCompletedSessions >= 4, 'Debe haber al menos 4 sesiones completadas por las liberaciones');
  assert.ok(t7.body.data.recentSessions.length > 0, 'Debe haber historial de sesiones');
  assert.ok(t7.body.data.recentEvents.length > 0, 'Debe haber log de eventos');
  console.log(`   ✅ Historial validado: ${t7.body.data.totalCompletedSessions} sesiones completadas, Promedio: ${t7.body.data.averageStayDurationFormatted}`);

  // PRUEBA 8: Comprobar que Socket.IO actualiza la interfaz
  console.log('8. Probando: Comprobar que Socket.IO emitió actualizaciones en tiempo real...');
  assert.ok(socketEvents.length > 0, 'Socket debe haber recibido eventos');
  const parkingEventsCount = socketEvents.filter(e => e.type === 'parking').length;
  console.log(`   ✅ Socket.IO transmitió exitosamente ${socketEvents.length} eventos en tiempo real (${parkingEventsCount} parking updates)`);

  // PRUEBA 9: Probar apertura y cierre de barrera en simulación
  console.log('9. Probando: Apertura y cierre de barrera en simulación...');
  // 9a. Solicitar Apertura (Fase 1 y 2)
  const bOpen = await request({
    hostname: '127.0.0.1',
    port: TEST_PORT,
    path: '/api/barrier/command',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { action: 'OPEN' });

  assert.strictEqual(bOpen.status, 200);
  assert.strictEqual(bOpen.body.data.commandProcessState, 'DISPATCHED_TO_ESP32');
  assert.strictEqual(bOpen.body.data.logicalState, 'OPENED');
  console.log('   ✅ Orden OPEN registrada y despachada a ESP32 (Fase 2)');

  // 9b. Confirmación Física manual simulada (Fase 3)
  const bConfirm = await request({
    hostname: '127.0.0.1',
    port: TEST_PORT,
    path: '/api/simulation/confirm-barrier',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { status: 'OPENED' });

  assert.strictEqual(bConfirm.status, 200);
  assert.strictEqual(bConfirm.body.data.physicalState, 'OPENED');
  assert.strictEqual(bConfirm.body.data.commandProcessState, 'IDLE');
  console.log('   ✅ Confirmación física OPENED validada (Fase 3)');

  // 9c. Solicitar Cierre
  const bClose = await request({
    hostname: '127.0.0.1',
    port: TEST_PORT,
    path: '/api/barrier/command',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { action: 'CLOSE' });
  assert.strictEqual(bClose.status, 200);
  assert.strictEqual(bClose.body.data.commandProcessState, 'DISPATCHED_TO_ESP32');

  // Confirmar Cierre
  const bCloseConfirm = await request({
    hostname: '127.0.0.1',
    port: TEST_PORT,
    path: '/api/simulation/confirm-barrier',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { status: 'CLOSED' });
  assert.strictEqual(bCloseConfirm.body.data.physicalState, 'CLOSED');
  console.log('   ✅ Orden CLOSE y confirmación física CLOSED completadas con éxito');

  // PRUEBA 10: Recargar la página y verificar persistencia de estados
  console.log('10. Probando: Recargar la página (GET / y GET /api/parking/status) y verificar estados...');
  const htmlCheck = await request({
    hostname: '127.0.0.1',
    port: TEST_PORT,
    path: '/',
    method: 'GET'
  });
  assert.strictEqual(htmlCheck.status, 200);
  assert.ok(htmlCheck.body.includes('SMART PARKING'));

  const statusReload = await request({
    hostname: '127.0.0.1',
    port: TEST_PORT,
    path: '/api/parking/status',
    method: 'GET'
  });
  assert.strictEqual(statusReload.status, 200);
  assert.strictEqual(statusReload.body.data.spots.P3.status, -1, 'P3 debe seguir en estado de error');
  console.log('   ✅ Recarga de página verificada. Los estados persisten coherentemente.');

  socketClient.disconnect();

  console.log('\n======================================================');
  console.log('🎉 LAS 10 PRUEBAS OBLIGATORIAS FUERON SUPERADAS CON ÉXITO (10/10)');
  console.log('======================================================\n');

  server.close(() => {
    process.exit(0);
  });
}

run10MandatoryTests().catch(err => {
  console.error('\n❌ ERROR EN PRUEBAS OBLIGATORIAS:', err);
  server.close(() => process.exit(1));
});
