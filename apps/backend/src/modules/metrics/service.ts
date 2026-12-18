import { hostname, networkInterfaces, uptime } from 'node:os';
import si from 'systeminformation';
import type { DiskMetrics, SystemMetrics } from '@devcontrol/shared';

// Recolector con cachés por frecuencia: CPU/RAM/red en cada ciclo (2 s),
// temperatura cada 5 s y discos cada 30 s, para no gastar CPU en datos que cambian poco.
const TEMP_TTL = 5_000;
const DISK_TTL = 30_000;
const IGNORED_FS = /^(tmpfs|devtmpfs|squashfs|overlay|efivarfs|ramfs|fuse\..*|devfs|autofs|nullfs)$/;
const IS_MAC = process.platform === 'darwin';

// macOS (APFS): "/" es la instantánea sellada del sistema y los datos del usuario están en
// /System/Volumes/Data; el resto de /System/Volumes (VM, Preboot, Update…) y los volúmenes de
// simuladores de Xcode comparten contenedor y solo ensucian la lista. Data se muestra como "/".
function macMount(mount: string): string | null {
  if (mount === '/System/Volumes/Data') return '/';
  if (mount.startsWith('/Volumes/')) return mount;
  return null;
}

export class MetricsCollector {
  private iface: string | null;
  private temp = { v: null as number | null, at: 0 };
  private disks = { v: [] as DiskMetrics[], at: 0 };

  constructor(iface: string | null) {
    this.iface = iface;
  }

  private async temperature(): Promise<number | null> {
    if (Date.now() - this.temp.at < TEMP_TTL) return this.temp.v;
    try {
      const t = await si.cpuTemperature();
      this.temp = { v: typeof t.main === 'number' && t.main > 0 ? Math.round(t.main) : null, at: Date.now() };
    } catch {
      this.temp = { v: null, at: Date.now() };
    }
    return this.temp.v;
  }

  private async diskUsage(): Promise<DiskMetrics[]> {
    if (Date.now() - this.disks.at < DISK_TTL) return this.disks.v;
    try {
      const fs = await si.fsSize();
      const seen = new Set<string>();
      this.disks = {
        v: fs
          .filter((d) => !IGNORED_FS.test(d.type) && d.size > 512 * 1024 * 1024 && !seen.has(d.fs) && seen.add(d.fs))
          .map((d) => ({ mount: IS_MAC ? macMount(d.mount) : d.mount, sizeB: d.size, usedB: d.used }))
          .filter((d): d is DiskMetrics => d.mount !== null),
        at: Date.now(),
      };
    } catch {
      this.disks.at = Date.now();
    }
    return this.disks.v;
  }

  private ipv4(iface: string): string | null {
    return networkInterfaces()[iface]?.find((a) => a.family === 'IPv4')?.address ?? null;
  }

  async collect(): Promise<SystemMetrics> {
    const [load, mem, tempC, disks, net] = await Promise.all([
      si.currentLoad(),
      si.mem(),
      this.temperature(),
      this.diskUsage(),
      this.iface ? si.networkStats(this.iface).catch(() => []) : Promise.resolve([]),
    ]);
    const n = net[0];
    return {
      cpu: {
        loadPct: Math.round(load.currentLoad),
        coresPct: load.cpus.map((c) => Math.round(c.load)),
        tempC,
      },
      mem: { totalB: mem.total, usedB: mem.active, swapTotalB: mem.swaptotal, swapUsedB: mem.swapused },
      disks,
      net: this.iface
        ? {
            iface: this.iface,
            ipv4: this.ipv4(this.iface),
            rxBps: Math.max(0, Math.round(n?.rx_sec ?? 0)),
            txBps: Math.max(0, Math.round(n?.tx_sec ?? 0)),
          }
        : null,
      uptimeS: Math.round(uptime()),
      hostname: hostname(),
      ts: Date.now(),
    };
  }
}
