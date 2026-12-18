import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import type { DockerStatus, ServiceStatus } from '@devcontrol/shared';
import { PATHS } from './config.ts';

// Cliente del broker local (127.0.0.1, token). El backend no tiene acceso directo
// a Docker ni a systemd: todo pasa por estas dos consultas fijas.
export class BrokerClient {
  private port: number;
  private token: string | null = null;

  constructor(port: number) {
    this.port = port;
  }

  private getToken(): string {
    // El broker crea el token al arrancar; se relee si aún no existía.
    if (!this.token) this.token = readFileSync(PATHS.brokerToken, 'utf8').trim();
    return this.token;
  }

  private get<T>(path: string): Promise<T> {
    return new Promise((resolve, reject) => {
      let token: string;
      try {
        token = this.getToken();
      } catch {
        reject(new Error('broker sin token (¿está arrancado?)'));
        return;
      }
      const req = request(
        { host: '127.0.0.1', port: this.port, path, method: 'GET', timeout: 8000, headers: { Authorization: `Bearer ${token}` } },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => {
            if (res.statusCode === 401) this.token = null;
            if (res.statusCode !== 200) return reject(new Error(`broker respondió ${res.statusCode}`));
            try {
              resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as T);
            } catch {
              reject(new Error('respuesta del broker ilegible'));
            }
          });
        },
      );
      req.on('timeout', () => req.destroy(new Error('broker: timeout')));
      req.on('error', (e: NodeJS.ErrnoException) =>
        reject(new Error(e.code === 'ECONNREFUSED' ? 'broker no disponible' : `broker: ${e.message}`)),
      );
      req.end();
    });
  }

  async docker(): Promise<DockerStatus> {
    try {
      return await this.get<DockerStatus>('/v1/docker');
    } catch (e) {
      return { available: false, reason: (e as Error).message, containers: [] };
    }
  }

  services(): Promise<ServiceStatus[]> {
    return this.get<ServiceStatus[]>('/v1/services');
  }
}
