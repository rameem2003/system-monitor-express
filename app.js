const express = require('express');
const os = require('node:os');
const path = require('node:path');

const app = express();
const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || '127.0.0.1';
const startedAt = Date.now();

app.disable('x-powered-by');
app.use(express.static(path.join(__dirname, 'public')));

let previousCpu = os.cpus();

function cpuUsage() {
  const currentCpu = os.cpus();
  if (!previousCpu || currentCpu.length !== previousCpu.length) {
    previousCpu = currentCpu;
    return 0;
  }

  let idle = 0;
  let total = 0;
  currentCpu.forEach((cpu, index) => {
    const before = previousCpu[index].times;
    const now = cpu.times;
    const idleDelta = now.idle - before.idle;
    const totalDelta = Object.keys(now).reduce((sum, key) => sum + now[key] - before[key], 0);
    idle += idleDelta;
    total += totalDelta;
  });
  previousCpu = currentCpu;
  return total > 0 ? Math.max(0, Math.min(100, (1 - idle / total) * 100)) : 0;
}

function formatPlatform() {
  const names = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' };
  return names[process.platform] || process.platform;
}

function getNetworkInterfaces() {
  const interfaces = os.networkInterfaces();
  return Object.entries(interfaces).flatMap(([name, addresses]) =>
    (addresses || [])
      .filter((address) => !address.internal && address.family === 'IPv4')
      .map((address) => ({ name, address: address.address }))
  );
}

app.get('/api/metrics', (_req, res) => {
  const totalMemory = os.totalmem();
  const freeMemory = os.freemem();
  const load = os.loadavg();
  const cpus = os.cpus();
  const appMemory = process.memoryUsage();

  res.set('Cache-Control', 'no-store');
  res.json({
    timestamp: Date.now(),
    cpu: { usage: Number(cpuUsage().toFixed(1)), cores: cpus.length, model: cpus[0]?.model || 'Unknown processor', loadAverage: load },
    memory: { total: totalMemory, used: totalMemory - freeMemory, free: freeMemory, usage: Number((((totalMemory - freeMemory) / totalMemory) * 100).toFixed(1)) },
    system: {
      hostname: os.hostname(), platform: formatPlatform(), release: os.release(), architecture: os.arch(),
      uptime: os.uptime(), nodeVersion: process.version, startedAt,
      network: getNetworkInterfaces(),
    },
    app: { pid: process.pid, memory: appMemory.rss, uptime: process.uptime() },
  });
});

app.get('/api/health', (_req, res) => res.json({ status: 'ok', uptime: process.uptime() }));

app.listen(port, host, () => {
  console.log(`System monitor running at http://localhost:${port}`);
});
