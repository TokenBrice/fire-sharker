import type { EventEmitter } from 'node:events';

export const RELAY_WEAPONS: readonly string[];
export const GRACE_MS: number;
export const IDLE_LOBBY_TTL_MS: number;
export const WATCHDOG_MS: number;
export const MAX_SOCKETS: number;

export interface AttachRoomsOptions {
  readonly maxSockets?: number | undefined;
  /** Open sockets per client address (an IPv6 /64 counts as one). More are refused with HTTP 429. */
  readonly maxSocketsPerIp?: number | undefined;
  /** Live rooms one client address may own. */
  readonly maxRoomsPerIp?: number | undefined;
  /** New rooms per client address in each `createWindowMs`. */
  readonly createLimit?: number | undefined;
  readonly createWindowMs?: number | undefined;
  /** Read the client address from `X-Forwarded-For` / `Forwarded`. Only behind a proxy that sets them. */
  readonly trustProxy?: boolean | undefined;
  readonly now?: (() => number) | undefined;
  readonly randomHex?: ((byteLength: number) => string) | undefined;
  readonly randomUint32?: (() => number) | undefined;
  readonly sweepIntervalMs?: number | undefined;
}

export interface AttachedRooms {
  close(): void;
  roomCount(): number;
  sweep(): void;
}

export function attachRooms(
  server: EventEmitter,
  allowedOrigins?: string | readonly string[],
  options?: AttachRoomsOptions,
): AttachedRooms;
