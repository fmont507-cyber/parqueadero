/**
 * socket-test.js
 * Prueba integral de la conexión y eventos en tiempo real con Socket.IO Client.
 */

const { io: Client } = require('socket.io-client');
const { startServer, server } = require('../server');

const TEST_PORT = 3002;

async function testSocketIo() {
  console.log('\n======================================================');
  console.log('⚡ PROBANDO COMUNICACIÓN EN TIEMPO REAL SOCKET.IO');
  console.log('======================================================\n');

  await startServer(TEST_PORT);

  const clientSocket = Client(`http://localhost:${TEST_PORT}`, {
    transports: ['websocket', 'polling']
  });

  let receivedInitial = false;
  let receivedParkingUpdate = false;
  let receivedBarrierUpdate = false;

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error('Timeout esperando eventos de Socket.IO'));
    }, 6000);

    clientSocket.on('connect', () => {
      console.log('  ✅ Cliente Socket.IO conectado con ID:', clientSocket.id);
    });

    clientSocket.on('initial_state', (data) => {
      console.log('  ✅ Evento "initial_state" recibido con 4 plazas y barrera');
      if (data && data.parking && data.barrier) {
        receivedInitial = true;
      }
      // Emitir comando para probar bidireccionalidad
      clientSocket.emit('simulation_toggle_spot', { spotId: 'P2', targetStatus: 1 });
    });

    clientSocket.on('parking_update', (data) => {
      if (data && data.spots && data.spots.P2 && data.spots.P2.status === 1) {
        console.log('  ✅ Evento "parking_update" recibido: P2 cambió a OCUPADA');
        receivedParkingUpdate = true;
        // Probar comando de barrera por socket
        clientSocket.emit('barrier_command', { action: 'OPEN' });
      }
    });

    clientSocket.on('barrier_update', (data) => {
      console.log(`  ✅ Evento "barrier_update" recibido: Estado ${data.physicalState} / Fase ${data.commandProcessState}`);
      receivedBarrierUpdate = true;
      if (receivedInitial && receivedParkingUpdate && receivedBarrierUpdate) {
        clearTimeout(timeout);
        resolve();
      }
    });

    clientSocket.on('connect_error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });

  clientSocket.disconnect();
  console.log('\n======================================================');
  console.log('🎉 PRUEBAS DE SOCKET.IO FINALIZADAS CON ÉXITO');
  console.log('======================================================\n');

  server.close(() => {
    process.exit(0);
  });
}

testSocketIo().catch((err) => {
  console.error('\n❌ ERROR EN SOCKET.IO TEST:', err.message);
  server.close(() => process.exit(1));
});
