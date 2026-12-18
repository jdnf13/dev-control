import type { Server } from 'socket.io';
import type { Topic, TopicPayloads } from '@devcontrol/shared';
import { log } from '../core/log.ts';

// Planificador por tema. Cada tema se sondea SOLO mientras su sala de Socket.IO
// tiene clientes; sin tablet conectada el backend no consume CPU en recolectar.
export interface TopicDef<T> {
  intervalMs: number;
  collect: () => Promise<T>;
}

type Defs = { [K in Topic]: TopicDef<TopicPayloads[K]> };

interface State {
  value: unknown;
  at: number;
  inflight: Promise<unknown> | null;
  timer: NodeJS.Timeout | null;
}

export class Hub {
  private seq = 0;
  private io: Server | null = null;
  private defs: Defs;
  private state = new Map<Topic, State>();

  constructor(defs: Defs) {
    this.defs = defs;
    for (const t of Object.keys(defs) as Topic[]) this.state.set(t, { value: null, at: 0, inflight: null, timer: null });
  }

  attach(io: Server): void {
    this.io = io;
  }

  private subscribers(topic: Topic): number {
    return this.io?.sockets.adapter.rooms.get(topic)?.size ?? 0;
  }

  /** Devuelve el último valor si está fresco; si no, recolecta (sin duplicar peticiones en curso). */
  async get<K extends Topic>(topic: K, maxAgeMs?: number): Promise<TopicPayloads[K] | null> {
    const st = this.state.get(topic)!;
    const age = Date.now() - st.at;
    if (st.value !== null && age < (maxAgeMs ?? this.defs[topic].intervalMs)) return st.value as TopicPayloads[K];
    return this.refresh(topic);
  }

  async refresh<K extends Topic>(topic: K): Promise<TopicPayloads[K] | null> {
    const st = this.state.get(topic)!;
    if (!st.inflight) {
      st.inflight = this.defs[topic]
        .collect()
        .then((v) => {
          st.value = v;
          st.at = Date.now();
          return v;
        })
        .catch((e: Error) => {
          log.warn(`recolección fallida: ${topic}`, { error: e.message });
          return st.value; // se mantiene el último valor conocido
        })
        .finally(() => {
          st.inflight = null;
        });
    }
    return (await st.inflight) as TopicPayloads[K] | null;
  }

  /** Se llama cuando un socket se une a la sala del tema. */
  async onSubscribe(topic: Topic, emitTo: (value: unknown, seq: number) => void): Promise<void> {
    const v = await this.get(topic, this.defs[topic].intervalMs * 2);
    if (v !== null) emitTo(v, ++this.seq);
    this.ensureLoop(topic);
  }

  private ensureLoop(topic: Topic): void {
    const st = this.state.get(topic)!;
    if (st.timer) return;
    const tick = async () => {
      if (this.subscribers(topic) === 0) {
        st.timer = null; // nadie escucha: se detiene el sondeo
        return;
      }
      const v = await this.refresh(topic);
      if (v !== null) this.io?.to(topic).emit(`${topic}:update` as const, { seq: ++this.seq, ts: Date.now(), data: v } as never);
      st.timer = setTimeout(tick, this.defs[topic].intervalMs);
    };
    st.timer = setTimeout(tick, this.defs[topic].intervalMs);
  }

  stop(): void {
    for (const st of this.state.values()) if (st.timer) clearTimeout(st.timer);
  }
}
