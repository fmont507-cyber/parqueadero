# 🅿️ SMART PARKING - Sistema Inteligente de Estacionamiento IoT

Sistema integral de gestión de estacionamiento para cuatro plazas (**P1, P2, P3 y P4**), con control remoto de barrera vehicular, dashboard web interactivo con plano 2D en tiempo real, cálculo de tiempo de permanencia, métricas estadísticas horarias y arquitectura preparada para microcontroladores **ESP32**.

---

## 🚀 Características Principales

1. **Monitoreo en Tiempo Real**: Visualización inmediata del estado de las plazas vía **Socket.IO**.
2. **Plano 2D Interactivo**: Visualización arquitectónica con vehículos en vista superior, iluminación LED y animación del brazo de la barrera.
3. **Control de Barrera con Protocolo de 3 Fases**:
   - Fase 1: Orden solicitada por la interfaz.
   - Fase 2: Orden enviada hacia el ESP32.
   - Fase 3: Confirmación física real validada por sensores de fin de carrera del ESP32.
4. **Tolerancia a Fallos de Sensores**: Las plazas con error (`-1` o estado desconocido) **nunca** se contabilizan como libres.
5. **Métricas y Análisis Estadístico**:
   - Registro de entradas, salidas y duración exacta de permanencia de cada vehículo.
   - Cálculo del tiempo promedio de permanencia en formato legible.
   - Detección de horas pico de ocupación.
   - Gráfico de barras interactivo de las 24 horas del día.
6. **Consola de Simulación Completa**:
   - Permite alternar cada plaza manualmente (Libre / Ocupada / Falla de Sensor).
   - Escenarios predefinidos de prueba: *Todas Libres*, *Estacionamiento Lleno*, *Falla en P3* y *Carga de Tráfico Histórico*.
   - Emulación de la respuesta del ESP32.

---

## 📂 Estructura del Proyecto

```text
SMART-PARKING/
│
├── backend/
│   ├── server.js                      # Servidor Express, Socket.IO y static hosting
│   ├── package.json                   # Dependencias y scripts
│   ├── routes/
│   │   ├── parkingRoutes.js           # Endpoints de plazas y estadísticas
│   │   ├── barrierRoutes.js           # Endpoints de control de barrera
│   │   └── simulationRoutes.js        # Endpoints para la consola de pruebas
│   ├── controllers/
│   │   ├── parkingController.js       # Lógica HTTP de estacionamiento
│   │   ├── barrierController.js       # Lógica HTTP de barrera
│   │   └── simulationController.js    # Lógica HTTP de simulación
│   ├── services/
│   │   ├── parkingService.js          # Gestión de estado de plazas P1..P4
│   │   ├── statisticsService.js       # Cálculo de permanencia y horas pico
│   │   └── barrierService.js          # Máquina de estados de la barrera (3 fases)
│   └── socket/
│       └── socketHandler.js           # Eventos WebSocket bidireccionales
│
├── frontend/
│   ├── index.html                     # Dashboard principal y plano 2D
│   ├── css/
│   │   └── styles.css                 # Tema oscuro tecnológico y responsive
│   ├── js/
│   │   ├── app.js                     # Inicialización, reloj y notificaciones
│   │   ├── dashboard.js               # Renderizado del plano 2D y barrera
│   │   ├── statistics.js              # Gráfico de canvas 24h y métricas
│   │   └── socket.js                  # Conexión Socket.IO y listeners
│   └── assets/                        # Recursos visuales
│
├── docs/
│   └── api-documentation.md           # Documentación detallada de API y ESP32
│
├── README.md                          # Este archivo
└── .gitignore
```

---

## 🛠️ Tecnologías Utilizadas

- **Backend**: Node.js, Express.js, Socket.IO, CORS, Morgan.
- **Frontend**: HTML5 Semántico, CSS3 moderno (Variables, CSS Grid, Flexbox, Keyframe Animations), JavaScript Vanilla (ES6+), Socket.IO Client.
- **Microcontrolador Objetivo**: ESP32 (Wi-Fi, HTTP REST / WebSockets).

---

## ⚙️ Requisitos e Instalación

### Requisitos Previos:
- **Node.js** (versión 16 o superior).

### Paso 1: Clonar o posicionarse en la carpeta
```bash
cd SMART-PARKING/backend
```

### Paso 2: Instalar dependencias
```bash
npm install
```

### Paso 3: Iniciar el servidor
```bash
npm start
```

Para modo desarrollo con recarga automática:
```bash
npm run dev
```

El servidor iniciará en el puerto **3000**:
```
====================================================
  🅿️  SMART PARKING - SISTEMA DE ESTACIONAMIENTO
====================================================
🚀 Servidor ejecutándose en: http://localhost:3000
🌐 Dashboard web disponible en: http://localhost:3000
📡 Endpoints ESP32 listos en: http://localhost:3000/api/parking/update
⚡ Comunicación en tiempo real Socket.IO: ACTIVADA
====================================================
```

---

## 🖥️ Acceso a la Aplicación Web

Abre cualquier navegador web y visita:
👉 **`http://localhost:3000`**

---

## 🧪 Cómo Utilizar el Modo de Simulación

El sistema incluye una consola de pruebas lista para usar directamente desde la interfaz web o mediante peticiones HTTP:

### 1. Desde la Página Web:
- **Clic directo en el Plano 2D**: Haz clic sobre cualquier plaza (**P1**, **P2**, **P3**, **P4**) para cambiarla al instante entre Libre y Ocupada.
- **Consola Lateral de Simulación**:
  - Botón **Alternar**: Cambia el estado de una plaza específica.
  - Botón **Falla**: Provoca un error de sensor (`-1`) en la plaza seleccionada (se mostrará en ámbar y no contará como libre).
  - Botón **Todas Libres**: Desocupa todo el estacionamiento.
  - Botón **Todas Ocupadas**: Llena las 4 plazas.
  - Botón **Falla en P3**: Configura un escenario de prueba con sensor averiado.
  - Botón **+ Tráfico Histórico**: Simula entradas y salidas anteriores para poblar el gráfico de 24 horas y el tiempo promedio de permanencia.
- **Control de Barrera**:
  - Presiona **"Abrir Barrera"** o **"Cerrar Barrera"**. Observa cómo el indicador avanza por las 3 fases (*Solicitada* &rarr; *Enviada ESP32* &rarr; *Física Real*), el brazo de la barrera se levanta/baja en el plano 2D y el LED cambia de color.

### 2. Desde la Terminal (cURL / Postman / ESP32):
Simular envío de telemetría completa de plazas:
```bash
curl -X POST http://localhost:3000/api/parking/update \
  -H "Content-Type: application/json" \
  -d '{"parking": {"P1": 1, "P2": 0, "P3": 1, "P4": 0}, "source": "esp32"}'
```

Solicitar apertura de barrera:
```bash
curl -X POST http://localhost:3000/api/barrier/command \
  -H "Content-Type: application/json" \
  -d '{"action": "OPEN", "source": "web"}'
```

Confirmar físicamente la posición desde el ESP32:
```bash
curl -X POST http://localhost:3000/api/barrier/confirm \
  -H "Content-Type: application/json" \
  -d '{"status": "OPENED", "source": "esp32"}'
```

---

## 🔌 Hoja de Ruta para Integrar el ESP32 Real

Cuando el firmware del microcontrolador esté listo:
1. Conectar el ESP32 a la misma red Wi-Fi local que la computadora donde corre el backend.
2. Configurar la IP del servidor en el código de Arduino (`http://<IP_LOCAL>:3000/api/parking/update`).
3. En el bucle de lectura de los sensores ultrasónicos o infrarrojos, enviar el objeto JSON con las lecturas (`0` para desocupado, `1` para ocupado, `-1` si la distancia leída es anómala).
4. El backend recibirá la información real y actualizará el dashboard web sin requerir ningún cambio en la arquitectura.
