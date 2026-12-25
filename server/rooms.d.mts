import type { EventEmitter } from 'node:events';

export const RELAY_WEAPONS: readonly string[];
export const GRACE_MS: number;
export const IDLE_LOBBY_TTL_MS: number;
export const WATCHDOG_MS: number;
export const MAX_SOCKETS: number;

export interface AttachRoomsOptions {
  readonly maxSockets?: number | undefined;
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
