/**
 * statistics.js
 * Módulo para visualización de estadísticas, gráfico de ocupación horaria
 * y registro de eventos en tiempo real.
 */

const Statistics = (function () {
  let chartCanvas = null;
  let chartCtx = null;

  function init() {
    chartCanvas = document.getElementById('hourly-occupancy-chart');
    if (chartCanvas) {
      chartCtx = chartCanvas.getContext('2d');
      // Redibujar si cambia el tamaño de ventana
      window.addEventListener('resize', debounce(() => {
        if (window.lastStatsData) {
          renderChart(window.lastStatsData.hourlyDistribution || []);
        }
      }, 200));
    }
  }

  /**
   * Actualiza todos los widgets estadísticos y el gráfico.
   */
  function update(stats) {
    if (!stats) return;
    window.lastStatsData = stats;

    // 1. Tiempo promedio
    const avgDurationEl = document.getElementById('stat-avg-duration');
    const avgSubEl = document.getElementById('stat-avg-sub');
    if (avgDurationEl) {
      avgDurationEl.textContent = stats.averageStayDurationFormatted || '0s';
    }
    if (avgSubEl) {
      const secs = stats.averageStayDurationSeconds || 0;
      avgSubEl.textContent = secs > 0 ? `Promedio: ${(secs / 60).toFixed(1)} min por vehículo` : 'Sin sesiones completadas aún';
    }

    // 2. Sesiones completadas
    const totalSessionsEl = document.getElementById('stat-total-sessions');
    if (totalSessionsEl) {
      totalSessionsEl.textContent = stats.totalCompletedSessions || 0;
    }

    // 3. Horas de mayor ocupación
    const peakHoursContainer = document.getElementById('stat-peak-hours');
    if (peakHoursContainer) {
      if (!stats.peakHours || stats.peakHours.length === 0) {
        peakHoursContainer.innerHTML = '<span class="empty-peaks">Sin datos de tráfico aún</span>';
      } else {
        peakHoursContainer.innerHTML = stats.peakHours.map((peak, idx) => `
          <div class="peak-badge-item">
            <span>#${idx + 1} &bull; ${peak.label}</span>
            <span class="peak-count">${peak.count} vehículos</span>
          </div>
        `).join('');
      }
    }

    // 4. Renderizar gráfico de 24 horas
    renderChart(stats.hourlyDistribution || new Array(24).fill(0));

    // 5. Historial reciente
    updateActivityTable(stats.recentSessions, stats.recentEvents);
  }

  /**
   * Dibuja un gráfico de barras elegante y responsivo en HTML5 Canvas
   * sin dependencias externas.
   */
  function renderChart(hourlyData) {
    if (!chartCanvas || !chartCtx) return;

    // Ajustar escala para pantallas Retina/HiDPI
    const dpr = window.devicePixelRatio || 1;
    const rect = chartCanvas.getBoundingClientRect();
    const width = (rect.width > 0 ? rect.width : (chartCanvas.parentElement ? chartCanvas.parentElement.clientWidth : 600));
    const height = (rect.height > 0 ? rect.height : 180);

    chartCanvas.width = width * dpr;
    chartCanvas.height = height * dpr;
    chartCtx.scale(dpr, dpr);

    chartCtx.clearRect(0, 0, width, height);

    const padding = { top: 25, right: 15, bottom: 30, left: 35 };
    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;

    const maxVal = Math.max(5, ...hourlyData);
    const numBars = 24;
    const barSpacing = 4;
    const barWidth = Math.max(3, (chartWidth / numBars) - barSpacing);

    // Dibujar líneas de cuadrícula horizontales
    chartCtx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    chartCtx.lineWidth = 1;
    chartCtx.fillStyle = '#64748b';
    chartCtx.font = '10px monospace';
    chartCtx.textAlign = 'right';

    const gridLines = 4;
    for (let i = 0; i <= gridLines; i++) {
      const y = padding.top + (chartHeight / gridLines) * i;
      const val = Math.round(maxVal - (maxVal / gridLines) * i);
      
      chartCtx.beginPath();
      chartCtx.moveTo(padding.left, y);
      chartCtx.lineTo(width - padding.right, y);
      chartCtx.stroke();

      chartCtx.fillText(val, padding.left - 8, y + 3);
    }

    // Hora actual para resaltado
    const currentHour = new Date().getHours();

    // Dibujar barras de cada hora (0h a 23h)
    hourlyData.forEach((count, hour) => {
      const x = padding.left + hour * (chartWidth / numBars) + (barSpacing / 2);
      const barH = count > 0 ? (count / maxVal) * chartHeight : 2;
      const y = padding.top + chartHeight - barH;

      // Gradiente de la barra
      const gradient = chartCtx.createLinearGradient(0, y, 0, y + barH);
      if (hour === currentHour) {
        gradient.addColorStop(0, '#38bdf8');
        gradient.addColorStop(1, '#0284c7');
      } else if (count === maxVal && maxVal > 0) {
        gradient.addColorStop(0, '#f59e0b');
        gradient.addColorStop(1, '#d97706');
      } else {
        gradient.addColorStop(0, '#3b82f6');
        gradient.addColorStop(1, '#1d4ed8');
      }

      chartCtx.fillStyle = gradient;
      chartCtx.beginPath();
      chartCtx.roundRect(x, y, barWidth, barH, [3, 3, 0, 0]);
      chartCtx.fill();

      // Si tiene valor > 0, dibujar el número arriba
      if (count > 0) {
        chartCtx.fillStyle = '#f8fafc';
        chartCtx.font = 'bold 9px monospace';
        chartCtx.textAlign = 'center';
        chartCtx.fillText(count, x + barWidth / 2, y - 4);
      }

      // Etiquetas de horas en el eje X (cada 3 horas para evitar solapamiento)
      if (hour % 3 === 0 || hour === 23) {
        chartCtx.fillStyle = hour === currentHour ? '#38bdf8' : '#64748b';
        chartCtx.font = hour === currentHour ? 'bold 10px monospace' : '9px monospace';
        chartCtx.textAlign = 'center';
        chartCtx.fillText(`${hour}h`, x + barWidth / 2, height - 10);
      }
    });
  }

  /**
   * Actualiza la tabla de actividad reciente.
   */
  function updateActivityTable(sessions = [], events = []) {
    const tbody = document.getElementById('activity-log-body');
    if (!tbody) return;

    if ((!sessions || sessions.length === 0) && (!events || events.length === 0)) {
      tbody.innerHTML = `<tr><td colspan="5" class="table-empty">Esperando movimientos de vehículos...</td></tr>`;
      return;
    }

    // Combinar y ordenar sesiones y eventos
    const items = [];

    (sessions || []).slice(0, 10).forEach(s => {
      items.push({
        time: s.exitTime,
        spotId: s.spotId,
        type: 'EXIT',
        label: 'SALIDA',
        duration: s.formattedDuration,
        source: s.source
      });
    });

    (events || []).slice(0, 10).forEach(e => {
      if (e.type === 'VEHICLE_ENTRY') {
        items.push({
          time: e.timestamp,
          spotId: e.details.spotId || 'P?',
          type: 'ENTRY',
          label: 'ENTRADA',
          duration: 'En curso...',
          source: e.details.source || 'sistema'
        });
      } else if (e.type === 'SENSOR_ERROR') {
        items.push({
          time: e.timestamp,
          spotId: e.details.spotId || 'P?',
          type: 'ERROR',
          label: 'FALLA SENSOR',
          duration: '--',
          source: e.details.source || 'sistema'
        });
      }
    });

    // Ordenar de más reciente a más antiguo
    items.sort((a, b) => new Date(b.time) - new Date(a.time));

    tbody.innerHTML = items.slice(0, 8).map(item => {
      const timeStr = new Date(item.time).toLocaleTimeString('es-ES', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      });

      let badgeClass = 'entry';
      if (item.type === 'EXIT') badgeClass = 'exit';
      if (item.type === 'ERROR') badgeClass = 'error';

      return `
        <tr>
          <td>${timeStr}</td>
          <td><strong>${item.spotId}</strong></td>
          <td><span class="event-badge ${badgeClass}">${item.label}</span></td>
          <td>${item.duration}</td>
          <td><span style="color:#94a3b8">${item.source}</span></td>
        </tr>
      `;
    }).join('');
  }

  function debounce(fn, wait) {
    let t;
    return function (...args) {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, args), wait);
    };
  }

  return {
    init,
    update
  };
})();
