import os from "node:os";

export interface ProcessMetrics {
  sampledAt: number;
  rssBytes: number;
  heapUsedBytes: number;
  heapTotalBytes: number;
  externalBytes: number;
  arrayBuffersBytes: number;
  uptimeSeconds: number;
  cpuUserMicros: number;
  cpuSystemMicros: number;
  cpuPercent: number | null;
  cpuBusySinceBoot: number;
  loadAverage1m: number;
}

/**
 * Small, dependency-free process sampler. cpuPercent is calculated from the
 * delta since the previous sample, so the first sample intentionally reports
 * null instead of inventing a value.
 */
export class ProcessMetricsSampler {
  private previousCpu = process.cpuUsage();
  private previousAt = process.hrtime.bigint();

  sample(): ProcessMetrics {
    const now = process.hrtime.bigint();
    const cpu = process.cpuUsage();
    const elapsedMicros = Number(now - this.previousAt) / 1_000;
    const cpuDeltaMicros = (cpu.user - this.previousCpu.user) + (cpu.system - this.previousCpu.system);
    const cpuPercent = elapsedMicros > 0 ? Number(((cpuDeltaMicros / elapsedMicros) * 100).toFixed(2)) : null;
    this.previousAt = now;
    this.previousCpu = cpu;
    const memory = process.memoryUsage();
    return {
      sampledAt: Date.now(),
      rssBytes: memory.rss,
      heapUsedBytes: memory.heapUsed,
      heapTotalBytes: memory.heapTotal,
      externalBytes: memory.external,
      arrayBuffersBytes: memory.arrayBuffers,
      uptimeSeconds: process.uptime(),
      cpuUserMicros: cpu.user,
      cpuSystemMicros: cpu.system,
      cpuPercent,
      cpuBusySinceBoot: Number(((cpu.user + cpu.system) / Math.max(process.uptime() * 1_000_000, 1)).toFixed(4)),
      loadAverage1m: os.loadavg()[0] ?? 0,
    };
  }
}
