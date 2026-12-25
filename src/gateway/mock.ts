import type { IncomingMessage, OutboundMessage } from "../shared/types.js";
import type { ZaloGateway } from "./interface.js";

export class MockGateway implements ZaloGateway {
  readonly kind = "mock" as const;
  readonly sent: OutboundMessage[] = [];
  private readonly handlers = new Set<(message: IncomingMessage) => void>();
  private running = false;
  private readonly stateHandlers = new Set<(state: string, error?: string) => void>();

  async start(): Promise<void> { this.running = true; for (const handler of this.stateHandlers) handler("CONNECTED"); }
  async stop(): Promise<void> { this.running = false; for (const handler of this.stateHandlers) handler("PAUSED"); }
  onConnectionState(handler: (state: string, error?: string) => void): () => void { this.stateHandlers.add(handler); return () => this.stateHandlers.delete(handler); }
  getConnectionState(): string { return this.running ? "CONNECTED" : "PAUSED"; }

  async getGroups(): Promise<Array<{ id: string; name: string }>> {
    return [];
  }

  async send(message: OutboundMessage): Promise<"sent" | "unknown"> {
    if (!this.running) return "unknown";
    this.sent.push(structuredClone(message));
    return "sent";
  }

  onMessage(handler: (message: IncomingMessage) => void): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  emit(message: IncomingMessage): void {
    for (const handler of this.handlers) handler(structuredClone(message));
  }
}
