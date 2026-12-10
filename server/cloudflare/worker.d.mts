export interface CoopWorkerEnv {
  readonly COOP_ORIGINS?: string;
  readonly COOP_ROOMS: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(request: Request): Promise<Response> };
  };
}

export interface CoopRoomsOptions {
  readonly now?: () => number;
  readonly randomHex?: (byteLength: number) => string;
  readonly randomUint32?: () => number;
  readonly createWebSocketPair?: () => readonly [unknown, unknown];
  readonly createUpgradeResponse?: (client: unknown) => Response;
}

export class CoopRooms {
  readonly hub: { roomCount(): number; sweep(): void };
  readonly sweepTimer: ReturnType<typeof setInterval> | null;
  constructor(state: unknown, env: unknown, options?: CoopRoomsOptions);
  fetch(request: Request): Promise<Response>;
}

declare const worker: {
  fetch(request: Request, env: CoopWorkerEnv): Promise<Response>;
};
export default worker;
