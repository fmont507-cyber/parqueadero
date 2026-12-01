/**
 * statistics.js
 * Módulo para visualización de estadísticas, gráfico neon de ocupación horaria 24h
 * y registro de auditoría en tiempo real.
 */

const Statistics = (function () {
  let chartCanvas = null;
  let chartCtx = null;
  let resizeAttached = false;

  function init() {
    chartCanvas = document.getElementById('hourly-occupancy-chart');
    if (chartCanvas) {
      chartCtx = chartCanvas.getContext('2d');
      if (!resizeAttached) {
        resizeAttached = true;
        window.addEventListener('resize', debounce(() => {
          if (window.lastStatsData) {
            renderChart(window.lastStatsData.hourlyDistribution || []);
          }
        }, 180));
      }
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
      avgSubEl.textContent = secs > 0
        ? `Promedio: ${(secs / 60).toFixed(1)} min por vehículo`
        : 'Sin sesiones completadas aún';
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
        peakHoursContainer.innerHTML = '<span class="empty-peaks-text">Sin datos de tráfico aún</span>';
      } else {
        peakHoursContainer.innerHTML = stats.peakHours.map((peak, idx) => `
          <div class="peak-badge-item">
            <span>#${idx + 1} &bull; ${peak.label}</span>
            <span class="peak-count">${peak.count} veh.</span>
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
   * Dibuja un gráfico de barras neon responsivo en HTML5 Canvas sin dependencias externas.
   */
  function renderChart(hourlyData) {
    if (!chartCanvas || !chartCtx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = chartCanvas.getBoundingClientRect();
    const width = rect.width > 0
      ? rect.width
      : (chartCanvas.parentElement ? chartCanvas.parentElement.clientWidth : 600);
    const height = rect.height > 0 ? rect.height : 180;

    chartCanvas.width = width * dpr;
    chartCanvas.height = height * dpr;
    chartCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    chartCtx.clearRect(0, 0, width, height);

    const padding = { top: 24, right: 14, bottom: 28, left: 34 };
    const chartWidth = Math.max(60, width - padding.left - padding.right);
    const chartHeight = Math.max(40, height - padding.top - padding.bottom);

    const safeData = Array.isArray(hourlyData) && hourlyData.length === 24
      ? hourlyData
      : new Array(24).fill(0);
    const maxVal = Math.max(4, ...safeData);
    const numBars = 24;
    const barSpacing = 5;
    const barWidth = Math.max(4, (chartWidth / numBars) - barSpacing);

    // Cuadrícula horizontal sutil en tono violeta
    chartCtx.strokeStyle = 'rgba(168, 85, 247, 0.12)';
    chartCtx.lineWidth = 1;
    chartCtx.fillStyle = '#9b8bb8';
    chartCtx.font = '10px "JetBrains Mono", monospace';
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

    const currentHour = new Date().getHours();

    safeData.forEach((count, hour) => {
      const x = padding.left + hour * (chartWidth / numBars) + (barSpacing / 2);
      const barH = count > 0 ? Math.max(6, (count / maxVal) * chartHeight) : 3;
      const y = padding.top + chartHeight - barH;

      const gradient = chartCtx.createLinearGradient(0, y, 0, y + barH);
      let glowColor = 'rgba(168, 85, 247, 0.3)';

      if (hour === currentHour) {
        gradient.addColorStop(0, '#f0abfc');
        gradient.addColorStop(1, '#c026d3');
        glowColor = 'rgba(232, 121, 249, 0.7)';
      } else if (count === maxVal && count > 0) {
        gradient.addColorStop(0, '#fbbf24');
        gradient.addColorStop(1, '#d97706');
        glowColor = 'rgba(251, 191, 36, 0.55)';
      } else if (count > 0) {
        gradient.addColorStop(0, '#c084fc');
        gradient.addColorStop(1, '#7e22ce');
        glowColor = 'rgba(168, 85, 247, 0.5)';
      } else {
        gradient.addColorStop(0, 'rgba(168, 85, 247, 0.22)');
        gradient.addColorStop(1, 'rgba(126, 34, 206, 0.08)');
        glowColor = 'transparent';
      }

      chartCtx.save();
      chartCtx.shadowColor = glowColor;
      chartCtx.shadowBlur = count > 0 || hour === currentHour ? 11 : 0;
      chartCtx.fillStyle = gradient;
      chartCtx.beginPath();
      if (typeof chartCtx.roundRect === 'function') {
        chartCtx.roundRect(x, y, barWidth, barH, [4, 4, 0, 0]);
      } else {
        chartCtx.rect(x, y, barWidth, barH);
      }
      chartCtx.fill();
      chartCtx.restore();

      if (count > 0) {
        chartCtx.fillStyle = '#faf5ff';
        chartCtx.font = 'bold 9px "JetBrains Mono", monospace';
        chartCtx.textAlign = 'center';
        chartCtx.fillText(count, x + barWidth / 2, y - 5);
      }

      if (hour % 3 === 0 || hour === 23) {
        chartCtx.fillStyle = hour === currentHour ? '#f0abfc' : '#8b7aa8';
        chartCtx.font = hour === currentHour ? 'bold 10px "JetBrains Mono", monospace' : '9px "JetBrains Mono", monospace';
        chartCtx.textAlign = 'center';
        chartCtx.fillText(`${hour}h`, x + barWidth / 2, height - 9);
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
      tbody.innerHTML = '<tr><td colspan="5" class="table-placeholder">Esperando movimientos de vehículos...</td></tr>';
      return;
    }

    const items = [];

    (sessions || []).slice(0, 10).forEach((s) => {
      items.push({
        time: s.exitTime,
        spotId: s.spotId,
        type: 'EXIT',
        label: 'SALIDA (S2→S1)',
        duration: s.formattedDuration,
        source: s.source
      });
    });

    (events || []).slice(0, 10).forEach((e) => {
      if (e.type === 'VEHICLE_ENTRY') {
        items.push({
          time: e.timestamp,
          spotId: e.details?.spotId || 'P?',
          type: 'ENTRY',
          label: 'ENTRADA (S1→S2)',
          duration: 'En curso...',
          source: e.details?.source || 'sistema'
        });
      } else if (e.type === 'SENSOR_ERROR') {
        items.push({
          time: e.timestamp,
          spotId: e.details?.spotId || 'P?',
          type: 'ERROR',
          label: 'FALLA SENSOR',
          duration: '--',
          source: e.details?.source || 'sistema'
        });
      }
    });

    items.sort((a, b) => new Date(b.time) - new Date(a.time));

    if (items.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="table-placeholder">Sin registros de vehículos todavía...</td></tr>';
      return;
    }

    tbody.innerHTML = items.slice(0, 8).map((item) => {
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
          <td><span class="source-pill">${item.source}</span></td>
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
