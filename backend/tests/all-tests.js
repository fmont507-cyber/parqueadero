/**
 * all-tests.js
 * Ejecuta toda la batería de pruebas: unitarias, integración HTTP y WebSockets.
 */

const { fork } = require('child_process');
const path = require('path');

const suites = [
  { name: 'Pruebas Unitarias y Lógica de Negocio', file: 'test-runner.js' },
  { name: 'Pruebas de Servidor HTTP y Endpoints REST', file: 'server-test.js' },
  { name: 'Pruebas de Comunicación en Tiempo Real Socket.IO', file: 'socket-test.js' },
  { name: '10 Pruebas Obligatorias de Interacción y Simulación', file: 'phase2-interactive-test.js' }
];

async function runAll() {
  console.log('===========================================================');
  console.log('🚀 INICIANDO SUITE COMPLETA DE PRUEBAS - SMART PARKING');
  console.log('===========================================================');

  for (const suite of suites) {
    console.log(`\n▶️  Ejecutando: ${suite.name}...`);
    const code = await new Promise((resolve) => {
      const child = fork(path.join(__dirname, suite.file), { stdio: 'inherit' });
      child.on('close', resolve);
    });

    if (code !== 0) {
      console.error(`\n❌ La suite '${suite.name}' falló con código ${code}.`);
      process.exit(code);
    }
  }

  console.log('\n===========================================================');
  console.log('🏆 TODAS LAS SUITES SE EJECUTARON EXITOSAMENTE (100% OK)');
  console.log('===========================================================\n');
}

runAll();
