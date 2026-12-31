export const GRACE_MS: number;
export const HELLO_TIMEOUT_MS: number;
export const IDLE_LOBBY_TTL_MS: number;
export const WATCHDOG_MS: number;
export const MAX_ROOM_SOCKETS: number;
export const SNAPSHOT_HEARTBEAT_MS: number;

export interface CoopWorkerEnv {
  readonly COOP_ORIGINS?: string | undefined;
  readonly COOP_CREATE_LIMIT?: string | number | undefined;
  readonly COOP_CREATE_WINDOW_MS?: string | number | undefined;
  /** Set to `1` only behind a proxy that overwrites `x-forwarded-for`. */
  readonly TRUST_XFF?: string | undefined;
  readonly COOP_ROOMS: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(request: Request): Promise<Response> };
  };
}

export interface CoopWorkerOptions {
  readonly randomHex?: ((byteLength: number) => string) | undefined;
}

export interface CoopRoomsOptions {
  readonly now?: (() => number) | undefined;
  readonly randomHex?: ((byteLength: number) => string) | undefined;
  readonly randomUint32?: (() => number) | undefined;
  readonly maxSockets?: number | undefined;
  readonly createWebSocketPair?: (() => readonly [unknown, unknown]) | undefined;
  readonly createUpgradeResponse?: ((client: unknown) => Response) | undefined;
}

export interface CoopWorker {
  fetch(request: Request, env: CoopWorkerEnv): Promise<Response>;
}

export function createWorker(options?: CoopWorkerOptions): CoopWorker;

export class CoopRooms {
  readonly hub: {
    roomCount(): number;
    hasRoom(code: string): boolean;
    canReattach(reattach: unknown): boolean;
    reconcileDisconnectedSeats(): boolean;
    sweep(): void;
    nextDeadline(): number | null;
    exportSnapshot(): unknown;
    importSnapshot(snapshot: unknown): void;
  };
  readonly alarmAt: number | null;
  constructor(ctx: unknown, env: unknown, options?: CoopRoomsOptions);
  fetch(request: Request): Promise<Response>;
  webSocketMessage(ws: unknown, message: string | ArrayBuffer): Promise<void>;
  webSocketClose(ws: unknown, code?: number, reason?: string, wasClean?: boolean): Promise<void>;
  webSocketError(ws: unknown, error?: unknown): Promise<void>;
  alarm(): Promise<void>;
}

declare const worker: CoopWorker;
export default worker;
