/**
 * server-test.js
 * Inicia el servidor HTTP / Socket.IO, realiza peticiones reales contra él
 * y valida la entrega de la API y de los archivos estáticos del frontend.
 */

const http = require('http');
const { app, server, startServer } = require('../server');

const TEST_PORT = 3001;

function request(options, postData = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: data
        });
      });
    });

    req.on('error', reject);

    if (postData) {
      req.write(typeof postData === 'string' ? postData : JSON.stringify(postData));
    }
    req.end();
  });
}

async function runServerSuite() {
  console.log('\n======================================================');
  console.log('🌐 INICIANDO PRUEBAS DE SERVIDOR HTTP Y ENDPOINTS');
  console.log('======================================================\n');

  await startServer(TEST_PORT);

  try {
    // 1. Probar salud del backend
    console.log('1. Probando GET /api/health ...');
    const health = await request({
      hostname: '127.0.0.1',
      port: TEST_PORT,
      path: '/api/health',
      method: 'GET'
    });
    console.log(`   Status: ${health.statusCode}`);
    const healthJson = JSON.parse(health.body);
    if (health.statusCode === 200 && healthJson.status === 'ONLINE') {
      console.log('   ✅ GET /api/health OK');
    } else {
      throw new Error(`Health check falló: ${health.body}`);
    }

    // 2. Probar servicio del frontend HTML
    console.log('2. Probando GET / (Frontend HTML) ...');
    const indexRes = await request({
      hostname: '127.0.0.1',
      port: TEST_PORT,
      path: '/',
      method: 'GET'
    });
    console.log(`   Status: ${indexRes.statusCode}`);
    if (indexRes.statusCode === 200 && indexRes.body.includes('SMART PARKING')) {
      console.log('   ✅ Frontend HTML servido correctamente');
    } else {
      throw new Error(`Frontend no sirvió index.html esperado`);
    }

    // 3. Probar GET /api/parking/status
    console.log('3. Probando GET /api/parking/status ...');
    const parkingStatus = await request({
      hostname: '127.0.0.1',
      port: TEST_PORT,
      path: '/api/parking/status',
      method: 'GET'
    });
    const pJson = JSON.parse(parkingStatus.body);
    if (parkingStatus.statusCode === 200 && pJson.data && pJson.data.spots.P1) {
      console.log(`   ✅ GET /api/parking/status OK (Plazas: ${Object.keys(pJson.data.spots).join(', ')})`);
    } else {
      throw new Error(`Status de parking inválido: ${parkingStatus.body}`);
    }

    // 4. Probar POST /api/parking/update (Simulación envío ESP32)
    console.log('4. Probando POST /api/parking/update (Payload ESP32) ...');
    const updateRes = await request({
      hostname: '127.0.0.1',
      port: TEST_PORT,
      path: '/api/parking/update',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      }
    }, {
      parking: { P1: 1, P2: 0, P3: 1, P4: 0 },
      source: 'test_esp32_simulator'
    });
    const uJson = JSON.parse(updateRes.body);
    if (updateRes.statusCode === 200 && uJson.data.summary.occupied === 2 && uJson.data.summary.free === 2) {
      console.log('   ✅ POST /api/parking/update procesado exitosamente (Ocupadas: 2, Libres: 2)');
    } else {
      throw new Error(`Update falló: ${updateRes.body}`);
    }

    // 5. Probar POST /api/barrier/command
    console.log('5. Probando POST /api/barrier/command (Apertura) ...');
    const barrierRes = await request({
      hostname: '127.0.0.1',
      port: TEST_PORT,
      path: '/api/barrier/command',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      }
    }, {
      action: 'OPEN',
      source: 'test_client'
    });
    const bJson = JSON.parse(barrierRes.body);
    if (barrierRes.statusCode === 200 && bJson.data.commandProcessState === 'DISPATCHED_TO_ESP32') {
      console.log('   ✅ POST /api/barrier/command procesado (Fase: DISPATCHED_TO_ESP32)');
    } else {
      throw new Error(`Barrier command falló: ${barrierRes.body}`);
    }

    // 6. Probar GET /api/parking/statistics
    console.log('6. Probando GET /api/parking/statistics ...');
    const statsRes = await request({
      hostname: '127.0.0.1',
      port: TEST_PORT,
      path: '/api/parking/statistics',
      method: 'GET'
    });
    const sJson = JSON.parse(statsRes.body);
    if (statsRes.statusCode === 200 && Array.isArray(sJson.data.hourlyDistribution)) {
      console.log(`   ✅ GET /api/parking/statistics OK (Distribución 24h: ${sJson.data.hourlyDistribution.length} horas)`);
    } else {
      throw new Error(`Estadísticas inválidas: ${statsRes.body}`);
    }

    console.log('\n======================================================');
    console.log('🎉 TODAS LAS PRUEBAS DE SERVIDOR COMPLETADAS CON ÉXITO');
    console.log('======================================================\n');
  } catch (err) {
    console.error('\n❌ ERROR EN LAS PRUEBAS DE SERVIDOR:', err.message);
    process.exitCode = 1;
  } finally {
    server.close(() => {
      console.log('[Test Server] Servidor de pruebas cerrado.');
      process.exit(process.exitCode || 0);
    });
  }
}

runServerSuite();
