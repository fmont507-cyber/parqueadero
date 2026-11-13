/**
 * server.js
 * Servidor principal de SMART PARKING.
 * Integra Express.js, Socket.IO, APIs REST y sirve los archivos estáticos del frontend.
 */

const express = require('express');
const http = require('http');
const path = require('path');
const cors = require('cors');
const morgan = require('morgan');
const { Server } = require('socket.io');

// Importar rutas
const parkingRoutes = require('./routes/parkingRoutes');
const barrierRoutes = require('./routes/barrierRoutes');
const simulationRoutes = require('./routes/simulationRoutes');

// Importar controladores para inyectar Socket.IO
const parkingController = require('./controllers/parkingController');
const barrierController = require('./controllers/barrierController');
const simulationController = require('./controllers/simulationController');

// Importar manejador de Socket.IO
const { initSocket } = require('./socket/socketHandler');

const app = express();
const server = http.createServer(app);

// Configurar Socket.IO con CORS amplio para desarrollo local y microcontroladores
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE']
  }
});

// Inyectar la instancia de Socket.IO en los controladores
parkingController.setIoEmitter(io);
barrierController.setIoEmitter(io);
simulationController.setIoEmitter(io);

// Inicializar eventos de Socket.IO
initSocket(io);

// Middlewares
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(morgan('dev'));

// Servir archivos estáticos del frontend directamente
const frontendPath = path.join(__dirname, '..', 'frontend');
app.use(express.static(frontendPath));

// Rutas de la API REST
app.use('/api/parking', parkingRoutes);
app.use('/api/barrier', barrierRoutes);
app.use('/api/simulation', simulationRoutes);

// Endpoint de diagnóstico del sistema
app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'ONLINE',
    service: 'Smart Parking IoT Backend',
    version: '1.0.0',
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

// Redirigir cualquier otra petición de navegación a la aplicación frontend
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) {
    return next();
  }
  res.sendFile(path.join(frontendPath, 'index.html'));
});

// Manejador de errores global
app.use((err, req, res, next) => {
  console.error('[Error no controlado]', err);
  res.status(500).json({
    success: false,
    error: err.message || 'Error interno del servidor'
  });
});

// Configuración de puerto y host
const PORT = process.env.PORT || 3000;
const HOST = '0.0.0.0';

function startServer(port = PORT, host = HOST) {
  return new Promise((resolve) => {
    server.listen(port, host, () => {
      console.log('====================================================');
      console.log('  🅿️  SMART PARKING - SISTEMA DE ESTACIONAMIENTO');
      console.log('====================================================');
      console.log(`🚀 Servidor ejecutándose en: http://${host}:${port}`);
      console.log(`🌐 Dashboard web disponible en: http://localhost:${port}`);
      console.log(`📡 Endpoints ESP32 listos en: http://localhost:${port}/api/parking/update`);
      console.log(`⚡ Comunicación en tiempo real Socket.IO: ACTIVADA`);
      console.log('====================================================');
      resolve(server);
    });
  });
}

// Iniciar servidor automáticamente si se ejecuta directamente
if (require.main === module) {
  startServer(PORT, HOST);
}

// Manejo de apagado elegante
process.on('SIGINT', () => {
  console.log('\nCerrando servidor Smart Parking...');
  server.close(() => {
    console.log('Servidor finalizado limpiamente.');
    process.exit(0);
  });
});

module.exports = { app, server, io, startServer };
