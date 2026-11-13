# 📚 Documentación Técnica de API y Protocolo IoT - Smart Parking

Sistema de gestión y monitoreo inteligente de cuatro plazas (P1, P2, P3, P4) con barrera de acceso vehicular automatizada, comunicación Socket.IO en tiempo real y soporte para microcontrolador ESP32.

---

## 📑 Índice
1. [Arquitectura y Filosofía del Sistema](#1-arquitectura-y-filosofía-del-sistema)
2. [Convenciones de Datos de Plazas](#2-convenciones-de-datos-de-plazas)
3. [Protocolo de 3 Fases de la Barrera](#3-protocolo-de-3-fases-de-la-barrera)
4. [Especificación de Endpoints REST](#4-especificación-de-endpoints-rest)
   - [Plazas y Estacionamiento](#plazas-y-estacionamiento)
   - [Control de Barrera](#control-de-barrera)
   - [Consola de Simulación](#consola-de-simulación)
   - [Salud del Sistema](#salud-del-sistema)
5. [Eventos Socket.IO en Tiempo Real](#5-eventos-socketio-en-tiempo-real)
6. [Guía de Integración con Microcontrolador ESP32](#6-guía-de-integración-con-microcontrolador-esp32)

---

## 1. Arquitectura y Filosofía del Sistema

El backend actúa como el núcleo central de sincronización y procesamiento de datos:
- **Almacenamiento en memoria**: Estructuras limpias y desacopladas en servicios (`parkingService`, `barrierService`, `statisticsService`), preparadas para reemplazarse o respaldarse en bases de datos (MongoDB, PostgreSQL, SQLite).
- **Socket.IO Bidireccional**: Notifica a todos los navegadores conectados en milisegundos cuando un sensor detecta un cambio o cuando se acciona la barrera.
- **Tolerancia a fallos de sensores**: Un sensor con lectura anómala o nula pasa a estado `ERROR` (-1) y **bajo ninguna circunstancia** es contabilizado como plaza libre.

---

## 2. Convenciones de Datos de Plazas

| Código Numérico | Estado Lógico | Color UI | Significado |
| :---: | :---: | :---: | :---|
| `0` | `LIBRE` | Verde | Plaza desocupada disponible para estacionar. |
| `1` | `OCUPADA` | Rojo | Vehículo detectado sobre la plaza. Se inicia contador de tiempo. |
| `-1` (o desconocido) | `ERROR` | Ámbar / Alerta | Falla de sensor, cable desconectado o valor fuera de rango. **No cuenta como libre**. |

Identificadores válidos: `P1`, `P2`, `P3`, `P4`.

---

## 3. Protocolo de 3 Fases de la Barrera

Para evitar falsos positivos y accidentes, el backend distingue tres fases estrictas:

```
[Usuario / Web] ---- (1. Solicitud) ----> [Backend] ---- (2. Envío Comando) ----> [ESP32]
                                             |                                       |
                                             |<--- (3. Confirmación Física Real) <---|
```

1. **Orden solicitada (`REQUESTED`)**: El usuario hace clic en "Abrir" o "Cerrar". El sistema marca la orden como pendiente y la barrera como "En movimiento".
2. **Orden enviada al ESP32 (`DISPATCHED_TO_ESP32`)**: El comando se envía al microcontrolador a través de Wi-Fi.
3. **Confirmación física recibida (`CONFIRMED_BY_HARDWARE`)**: El ESP32 acciona el servomotor/relé y solo cuando los sensores de fin de carrera confirman que el brazo se levantó/bajó, envía la confirmación al backend.

---

## 4. Especificación de Endpoints REST

### Base URL:
`http://localhost:3000/api`

---

### Plazas y Estacionamiento

#### 1. Consultar estado general
- **Método**: `GET`
- **Ruta**: `/parking/status`
- **Respuesta Exitosa (200 OK)**:
```json
{
  "success": true,
  "data": {
    "spots": {
      "P1": {
        "id": "P1",
        "status": 0,
        "statusText": "LIBRE",
        "occupiedSince": null,
        "currentStayDurationSeconds": 0,
        "currentStayDurationFormatted": "0s",
        "lastUpdated": "2026-11-13T21:00:00.000Z",
        "source": "esp32",
        "hasSensorError": false,
        "sensorErrorMessage": null
      },
      "P2": {
        "id": "P2",
        "status": 1,
        "statusText": "OCUPADA",
        "occupiedSince": "2026-11-13T20:45:00.000Z",
        "currentStayDurationSeconds": 900,
        "currentStayDurationFormatted": "15m 0s",
        "lastUpdated": "2026-11-13T20:45:00.000Z",
        "source": "esp32",
        "hasSensorError": false,
        "sensorErrorMessage": null
      },
      "P3": { "id": "P3", "status": 0, "statusText": "LIBRE", "...": "..." },
      "P4": { "id": "P4", "status": -1, "statusText": "ERROR", "hasSensorError": true, "...": "..." }
    },
    "summary": {
      "total": 4,
      "free": 2,
      "occupied": 1,
      "error": 1,
      "occupancyPercentage": 25,
      "timestamp": "2026-11-13T21:00:00.000Z"
    }
  }
}
```

---

#### 2. Actualizar estado desde el ESP32 o Simulación
- **Método**: `POST`
- **Ruta**: `/parking/update`
- **Headers**: `Content-Type: application/json`
- **Cuerpo de la Petición**:
```json
{
  "parking": {
    "P1": 0,
    "P2": 1,
    "P3": 0,
    "P4": 1
  },
  "source": "esp32"
}
```
- **Respuesta (200 OK)**:
```json
{
  "success": true,
  "message": "Plazas actualizadas correctamente.",
  "data": {
    "spots": { "..." : "{...}" },
    "summary": { "total": 4, "free": 2, "occupied": 2, "error": 0 },
    "transitions": [
      {
        "type": "ENTRY",
        "spotId": "P4",
        "timestamp": "2026-11-13T21:05:00.000Z",
        "previousStatus": "LIBRE",
        "newStatus": "OCUPADA"
      }
    ]
  }
}
```

---

#### 3. Actualizar una plaza individual
- **Método**: `POST` o `PUT`
- **Ruta**: `/parking/spot/:id` (ej. `/parking/spot/P1`)
- **Cuerpo**:
```json
{
  "status": 1,
  "source": "manual"
}
```

---

#### 4. Consultar métricas y estadísticas
- **Método**: `GET`
- **Ruta**: `/parking/statistics`
- **Respuesta (200 OK)**:
```json
{
  "success": true,
  "data": {
    "totalCompletedSessions": 14,
    "averageStayDurationSeconds": 480,
    "averageStayDurationFormatted": "8m 0s",
    "peakHours": [
      { "hour": 14, "label": "14:00 - 15:00", "count": 6 },
      { "hour": 16, "label": "16:00 - 17:00", "count": 4 }
    ],
    "hourlyDistribution": [0,0,0,0,0,0,0,1,3,2,1,0,4,6,4,2,0,0,0,0,0,0,0,0],
    "recentSessions": [
      {
        "id": "SES-1700000000",
        "spotId": "P2",
        "entryTime": "2026-11-13T16:00:00.000Z",
        "exitTime": "2026-11-13T16:15:00.000Z",
        "durationSeconds": 900,
        "formattedDuration": "15m 0s",
        "source": "esp32"
      }
    ]
  }
}
```

---

### Control de Barrera

#### 1. Consultar estado de la barrera
- **Método**: `GET`
- **Ruta**: `/barrier/status`
- **Respuesta (200 OK)**:
```json
{
  "success": true,
  "data": {
    "physicalState": "CLOSED",
    "logicalState": "CLOSED",
    "commandProcessState": "IDLE",
    "activeCommand": null,
    "simulationAutoConfirm": true,
    "simulationDelayMs": 1500,
    "isMoving": false,
    "timestamp": "2026-11-13T21:00:00.000Z"
  }
}
```

---

#### 2. Solicitar comando de barrera (Paso 1)
- **Método**: `POST`
- **Ruta**: `/barrier/command`
- **Cuerpo**:
```json
{
  "action": "OPEN",
  "source": "web"
}
```
- **Respuesta (200 OK)**:
```json
{
  "success": true,
  "message": "Comando OPEN registrado. Esperando confirmación física del ESP32.",
  "data": {
    "physicalState": "MOVING",
    "logicalState": "OPENED",
    "commandProcessState": "DISPATCHED_TO_ESP32",
    "activeCommand": {
      "commandId": "CMD-1700000100-241",
      "action": "OPEN",
      "targetState": "OPENED",
      "requestedBy": "web",
      "requestedAt": "2026-11-13T21:01:00.000Z",
      "dispatchedAt": "2026-11-13T21:01:00.010Z",
      "confirmedAt": null,
      "phase": "DISPATCHED_TO_ESP32"
    }
  }
}
```

---

#### 3. Confirmación física devuelta por el ESP32 (Paso 3)
- **Método**: `POST`
- **Ruta**: `/barrier/confirm`
- **Cuerpo**:
```json
{
  "commandId": "CMD-1700000100-241",
  "status": "OPENED",
  "source": "esp32"
}
```
*(Valores de status válidos: `OPENED`, `CLOSED`, `ERROR`)*

---

### Consola de Simulación

#### 1. Alternar estado de una plaza
- **Método**: `POST`
- **Ruta**: `/simulation/toggle-spot`
- **Cuerpo**:
```json
{
  "spotId": "P1",
  "targetStatus": 1
}
```
*(Si no se especifica `targetStatus`, alterna automáticamente entre 0 y 1)*

---

#### 2. Aplicar escenario de prueba
- **Método**: `POST`
- **Ruta**: `/simulation/scenario`
- **Cuerpo**:
```json
{
  "scenario": "SENSOR_FAULT"
}
```
*Opciones disponibles:*
- `EMPTY`: Libera las 4 plazas.
- `FULL`: Ocupa las 4 plazas.
- `RANDOM`: Asigna estados aleatorios a cada plaza.
- `SENSOR_FAULT`: Simula fallo de sensor en P3 (-1) y plazas mixtas.
- `TRAFFIC_BURST`: Genera un lote de entradas y salidas históricas para poblar gráficos y métricas de permanencia.

---

## 5. Eventos Socket.IO en Tiempo Real

El servidor emite eventos a todos los clientes web conectados:

| Evento | Dirección | Descripción | Estructura Principal |
| :---| :---: | :---| :---|
| `initial_state` | Servidor &rarr; Cliente | Enviado al conectar un nuevo cliente | `{ parking, barrier, statistics, system }` |
| `parking_update` | Servidor &rarr; Cliente | Cambio en el estado de una o más plazas | `{ spots, summary, transitions, source, timestamp }` |
| `barrier_update` | Servidor &rarr; Cliente | Cambio en posición física o fase de comando | `{ physicalState, logicalState, activeCommand, ... }` |
| `statistics_update` | Servidor &rarr; Cliente | Actualización de promedio o histograma | `{ averageStayDurationFormatted, peakHours, ... }` |
| `barrier_command` | Cliente &rarr; Servidor | Solicitar apertura/cierre desde el navegador | `{ action: 'OPEN'\|'CLOSE' }` |
| `simulation_toggle_spot` | Cliente &rarr; Servidor | Alternar plaza desde la interfaz | `{ spotId: 'P1', targetStatus: 0\|1\|-1 }` |
| `request_refresh` | Cliente &rarr; Servidor | Forzar reenvío de todo el estado | (sin cuerpo) |

---

## 6. Guía de Integración con Microcontrolador ESP32

### Esquema Conceptual de Conexión de Hardware
```
+--------------------------------------------------------+
|                     ESP32 NodeMCU                      |
|                                                        |
| [GPIO 12, 13] ---> Sensor Ultrasónico P1 (HC-SR04)     |
| [GPIO 14, 27] ---> Sensor Ultrasónico P2 (HC-SR04)     |
| [GPIO 26, 25] ---> Sensor Ultrasónico P3 (HC-SR04)     |
| [GPIO 33, 32] ---> Sensor Ultrasónico P4 (HC-SR04)     |
|                                                        |
| [GPIO 18]     ---> Servomotor Barrera (PWM)            |
| [GPIO 19]     <--- Final de Carrera (Barrera Abierta)  |
| [GPIO 21]     <--- Final de Carrera (Barrera Cerrada)  |
|                                                        |
| [Wi-Fi 2.4G]  ---> Conexión HTTP/WebSocket al Backend  |
+--------------------------------------------------------+
```

### Ejemplo de Petición HTTP POST desde Arduino / ESP32 (C++):
```cpp
#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>

const char* ssid = "TU_WIFI";
const char* password = "TU_PASSWORD";
const char* serverUrl = "http://192.168.1.100:3000/api/parking/update";

void reportParkingState(int p1, int p2, int p3, int p4) {
  if (WiFi.status() == WL_CONNECTED) {
    HTTPClient http;
    http.begin(serverUrl);
    http.addHeader("Content-Type", "application/json");

    StaticJsonDocument<200> doc;
    JsonObject parking = doc.createNestedObject("parking");
    parking["P1"] = p1; // 0 o 1
    parking["P2"] = p2;
    parking["P3"] = p3;
    parking["P4"] = p4;
    doc["source"] = "esp32";

    String requestBody;
    serializeJson(doc, requestBody);

    int httpResponseCode = http.POST(requestBody);
    Serial.printf("HTTP Response code: %d\n", httpResponseCode);
    http.end();
  }
}
```
