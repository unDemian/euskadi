import { EventEmitter } from "node:events";

const startupEvents = new EventEmitter();
const BOOTSTRAP_COMPLETE_EVENT = "bootstrap-complete";

export function onBootstrapComplete(listener: () => void): void {
  startupEvents.once(BOOTSTRAP_COMPLETE_EVENT, listener);
}

export function emitBootstrapComplete(): void {
  startupEvents.emit(BOOTSTRAP_COMPLETE_EVENT);
}
