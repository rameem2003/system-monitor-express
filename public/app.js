const MAX_HISTORY_SECONDS = 15 * 60;
const SAMPLE_INTERVAL = 2000;
const history = [];
let selectedRange = 60;
let latestMetrics = null;

const $ = (id) => document.getElementById(id);
function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function formatDuration(seconds) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return { days, hours, minutes };
}

function setStatus(element, value, label) {
  if (!element) return;
  element.textContent = label;
  element.classList.toggle('warning', value >= 75 && value < 90);
  element.classList.toggle('critical', value >= 90);
  element.classList.toggle('normal', value < 75);
}

function updateMetrics(metrics) {
  latestMetrics = metrics;
  const { cpu, memory, system, app } = metrics;

  $('cpu-value').textContent = cpu.usage.toFixed(1);
  $('cpu-cores').textContent = `${cpu.cores} ${cpu.cores === 1 ? 'core' : 'cores'}`;
  $('cpu-model').textContent = cpu.model;
  setStatus(document.querySelector('.cpu-card .status-tag'), cpu.usage, cpu.usage >= 90 ? 'HIGH' : cpu.usage >= 75 ? 'ELEVATED' : 'NORMAL');

  $('memory-value').textContent = memory.usage.toFixed(1);
  $('memory-used').textContent = formatBytes(memory.used);
  $('memory-total').textContent = formatBytes(memory.total);
  $('memory-used-legend').textContent = formatBytes(memory.used);
  $('memory-free-legend').textContent = formatBytes(memory.free);
  $('memory-bar-fill').style.width = `${memory.usage}%`;
  setStatus(document.querySelector('.memory-card .status-tag'), memory.usage, memory.usage >= 90 ? 'HIGH' : memory.usage >= 75 ? 'ELEVATED' : 'NORMAL');

  const uptime = formatDuration(system.uptime);
  $('uptime-days').textContent = String(uptime.days).padStart(2, '0');
  $('uptime-hours').textContent = String(uptime.hours).padStart(2, '0');
  $('uptime-minutes').textContent = String(uptime.minutes).padStart(2, '0');
  $('boot-time').textContent = new Date(Date.now() - system.uptime * 1000).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  $('sidebar-host').textContent = system.hostname;
  $('sidebar-platform').textContent = `${system.platform} ${system.release}`;
  $('footer-host').textContent = system.hostname;
  $('info-host').textContent = system.hostname;
  $('info-os').textContent = `${system.platform} ${system.release}`;
  $('info-processor').textContent = cpu.model;
  $('info-arch').textContent = system.architecture;
  $('info-node').textContent = system.nodeVersion;
  $('update-label').textContent = `Live · ${new Date(metrics.timestamp).toLocaleTimeString()}`;

  history.push({ time: metrics.timestamp, cpu: cpu.usage, memory: memory.usage });
  const cutoff = metrics.timestamp - MAX_HISTORY_SECONDS * 1000;
  while (history.length > 1 && history[0].time < cutoff) history.shift();
  drawCharts();
}

async function refreshMetrics() {
  const button = $('refresh-button');
  button?.classList.add('spinning');
  try {
    const response = await fetch('/api/metrics', { cache: 'no-store' });
    if (!response.ok) throw new Error(`Server returned ${response.status}`);
    updateMetrics(await response.json());
    $('update-label').classList.remove('error-state');
  } catch (error) {
    console.error('Unable to fetch system metrics:', error);
    $('update-label').textContent = 'Host unavailable · retrying';
    $('update-label').classList.add('error-state');
  } finally {
    button?.classList.remove('spinning');
  }
}

function setupCanvas(canvas) {
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return null;
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.round(bounds.width * scale);
  const height = Math.round(bounds.height * scale);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, bounds.width, bounds.height);
  return { ctx, width: bounds.width, height: bounds.height };
}

function drawLine(ctx, points, width, height, key, color, lineWidth = 1.7, fillColor = null, domainStart, domainEnd) {
  if (!points.length) return;
  const startTime = domainStart ?? points[0].time;
  const endTime = domainEnd ?? points[points.length - 1].time;
  const span = Math.max(endTime - startTime, SAMPLE_INTERVAL);
  const coords = points.map((point) => ({
    x: 1 + ((point.time - startTime) / span) * (width - 2),
    y: height - 1 - (Math.max(0, Math.min(100, point[key])) / 100) * (height - 3),
  }));
  if (fillColor && coords.length > 1) {
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, fillColor);
    gradient.addColorStop(1, 'rgba(169,232,117,0)');
    ctx.beginPath();
    ctx.moveTo(coords[0].x, height);
    coords.forEach((point) => ctx.lineTo(point.x, point.y));
    ctx.lineTo(coords[coords.length - 1].x, height);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();
  }
  ctx.beginPath();
  coords.forEach((point, index) => index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y));
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.shadowColor = color;
  ctx.shadowBlur = 7;
  ctx.stroke();
  ctx.shadowBlur = 0;
  const last = coords[coords.length - 1];
  ctx.beginPath();
  ctx.arc(last.x, last.y, lineWidth + .1, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function drawCharts() {
  const endTime = latestMetrics?.timestamp || Date.now();
  const cutoff = endTime - selectedRange * 1000;
  const visible = history.filter((point) => point.time >= cutoff);
  const points = visible.length ? visible : history.slice(-1);

  const mini = setupCanvas($('cpu-chart'));
  const miniStart = endTime - 60_000;
  const miniPoints = history.filter((point) => point.time >= miniStart);
  if (mini) drawLine(mini.ctx, miniPoints.length ? miniPoints : history.slice(-1), mini.width, mini.height, 'cpu', '#a9e875', 1.6, 'rgba(169,232,117,.16)', miniStart, endTime);

  const large = setupCanvas($('performance-chart'));
  if (large) {
    drawLine(large.ctx, points, large.width, large.height, 'memory', '#7ebba1', 1.45, null, cutoff, endTime);
    drawLine(large.ctx, points, large.width, large.height, 'cpu', '#a9e875', 1.65, 'rgba(169,232,117,.07)', cutoff, endTime);
  }

  const start = cutoff;
  const middle = cutoff + selectedRange * 500;
  $('chart-start').textContent = start ? new Date(start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—';
  $('chart-middle').textContent = middle ? new Date(middle).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—';
}

function updateClock() {
  const now = new Date();
  $('clock').textContent = now.toLocaleTimeString([], { hour12: false });
  $('date-label').textContent = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

document.querySelectorAll('.range-button').forEach((button) => {
  button.addEventListener('click', () => {
    selectedRange = Number(button.dataset.range);
    document.querySelectorAll('.range-button').forEach((item) => item.classList.toggle('active', item === button));
    drawCharts();
  });
});

$('refresh-button').addEventListener('click', refreshMetrics);
window.addEventListener('resize', drawCharts);

updateClock();
setInterval(updateClock, 1000);
refreshMetrics();
setInterval(refreshMetrics, SAMPLE_INTERVAL);
