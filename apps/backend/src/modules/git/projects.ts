import type { ProjectDetail, ProjectStatus } from '@devcontrol/shared';
import type { AppConfig } from '../../core/config.ts';
import { discoverProjects, type ProjectRef } from './discovery.ts';
import { inspectAll, inspectDetail } from './service.ts';

const RESCAN_MS = 10 * 60_000;

export class ProjectsService {
  private cfg: AppConfig['projects'];
  private refs: ProjectRef[] = [];
  private scannedAt = 0;
  private scanning: Promise<ProjectRef[]> | null = null;

  constructor(cfg: AppConfig['projects']) {
    this.cfg = cfg;
  }

  async list(force = false): Promise<ProjectRef[]> {
    if (!force && this.scannedAt && Date.now() - this.scannedAt < RESCAN_MS) return this.refs;
    if (!this.scanning) {
      this.scanning = discoverProjects(this.cfg)
        .then((r) => {
          this.refs = r;
          this.scannedAt = Date.now();
          return r;
        })
        .finally(() => {
          this.scanning = null;
        });
    }
    return this.scanning;
  }

  async statusAll(): Promise<ProjectStatus[]> {
    return inspectAll(await this.list());
  }

  async detail(id: string): Promise<ProjectDetail | null> {
    const ref = (await this.list()).find((r) => r.id === id);
    return ref ? inspectDetail(ref) : null;
  }
}
