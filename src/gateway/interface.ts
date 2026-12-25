import type { IncomingMessage, OutboundMessage } from "../shared/types.js";

export interface ZaloGateway {
  readonly kind: "mock" | "zca-js";
  start(): Promise<void>;
  stop(): Promise<void>;
  getGroups(): Promise<Array<{ id: string; name: string }>>;
  send(message: OutboundMessage): Promise<"sent" | "unknown">;
  onMessage(handler: (message: IncomingMessage) => void): () => void;
  loginQr?(onQr: (qr: { imageDataUrl: string; expiresAt: number }) => void): Promise<void>;
  restoreSession?(): Promise<boolean>;
  logout?(): Promise<void>;
  getConnectionState?(): string;
  getConnectionError?(): string | undefined;
  getQr?(): { imageDataUrl: string; expiresAt: number } | undefined;
  onConnectionState?(handler: (state: string, error?: string) => void): () => void;
}
