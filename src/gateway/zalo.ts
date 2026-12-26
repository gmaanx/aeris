import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { Zalo, LoginQRCallbackEventType, ThreadType, type Message, type LoginQRCallbackEvent, type SendMessageQuote } from "zca-js";
import type { IncomingMessage, OutboundMessage } from "../shared/types.js";
import type { ZaloGateway } from "./interface.js";
import { decryptSession, encryptSession } from "../security/session-crypto.js";

export interface ZaloGatewayOptions {
  sessionFile: string;
  encryptionKey: string;
  userAgent?: string;
  qrPath?: string;
  qrTtlMs?: number;
}

type PersistedCredentials = Parameters<Zalo["login"]>[0];

export class ZaloJsGateway implements ZaloGateway {
  readonly kind = "zca-js" as const;
  private client: Zalo | undefined;
  private api: Awaited<ReturnType<Zalo["login"]>> | undefined;
  private state = "DISCONNECTED";
  private error: string | undefined;
  private started = false;
  private registeredApi: NonNullable<typeof this.api> | undefined;
  private listenerHandlers: Array<{ event: string; handler: (...args: never[]) => void }> = [];
  private generation = 0;
  private readonly handlers = new Set<(message: IncomingMessage) => void>();
  private readonly stateHandlers = new Set<(state: string, error?: string) => void>();
  private readonly quotes = new Map<string, SendMessageQuote>();
  private readonly qrTtlMs: number;
  private qr: { imageDataUrl: string; expiresAt: number } | undefined;
  private loginPromise: Promise<void> | undefined;

  constructor(private readonly options: ZaloGatewayOptions) {
    if (options.encryptionKey.length < 16) throw new Error("Zalo session encryption key must be at least 16 characters");
    this.qrTtlMs = options.qrTtlMs ?? 120_000;
  }

  getConnectionState(): string { return this.state; }
  getConnectionError(): string | undefined { return this.error; }
  onConnectionState(handler: (state: string, error?: string) => void): () => void { this.stateHandlers.add(handler); return () => this.stateHandlers.delete(handler); }
  private emitState(): void { for (const handler of this.stateHandlers) handler(this.state, this.error); }
  getQr(): { imageDataUrl: string; expiresAt: number } | undefined {
    if (this.qr && this.qr.expiresAt <= Date.now()) return undefined;
    return this.qr ? { ...this.qr } : undefined;
  }

  async start(): Promise<void> {
    if (!this.api) throw new Error("Zalo gateway is not authenticated; start QR login or restore an encrypted session first");
    if (this.started && this.registeredApi === this.api) return;
    this.started = true;
    this.state = "RECONNECTING";
    this.emitState();
    const api = this.api;
    const connected = () => { if (this.api === api) { this.state = "CONNECTED"; this.error = undefined; this.emitState(); } };
    const disconnected = ((code: number, reason: string) => {
      if (this.api !== api) return;
      this.state = code === 3003 || code === 3000 ? "SESSION_EXPIRED" : "RECONNECTING";
      this.error = `Zalo listener disconnected (${code}): ${String(reason).slice(0, 200)}`;
      this.emitState();
    }) as (...args: never[]) => void;
    const closed = ((code: number, reason: string) => {
      if (this.api !== api) return;
      this.state = code === 3003 || code === 3000 ? "SESSION_EXPIRED" : "DEGRADED";
      this.error = `Zalo listener closed (${code}): ${String(reason).slice(0, 200)}`;
      this.emitState();
    }) as (...args: never[]) => void;
    const error = ((cause: unknown) => {
      if (this.api !== api) return;
      this.state = "DEGRADED";
      this.error = `Zalo listener error: ${cause instanceof Error ? cause.message : "unknown error"}`;
      this.emitState();
    }) as (...args: never[]) => void;
    const message = ((raw: Message) => this.handleRawMessage(raw)) as (...args: never[]) => void;
    api.listener.on("connected", connected);
    api.listener.on("disconnected", disconnected as unknown as (code: import("zca-js").CloseReason, reason: string) => void);
    api.listener.on("closed", closed as unknown as (code: import("zca-js").CloseReason, reason: string) => void);
    api.listener.on("error", error as unknown as (error: unknown) => void);
    api.listener.on("message", message as unknown as (message: Message) => void);
    this.registeredApi = api;
    this.listenerHandlers = [{ event: "connected", handler: connected }, { event: "disconnected", handler: disconnected }, { event: "closed", handler: closed }, { event: "error", handler: error }, { event: "message", handler: message }];
    api.listener.start({ retryOnClose: true });
  }

  async stop(): Promise<void> {
    this.generation += 1;
    if (this.api) {
      for (const item of this.listenerHandlers) this.api.listener.off(item.event as never, item.handler as never);
      this.listenerHandlers = [];
      this.registeredApi = undefined;
      this.api.listener.stop();
    }
    this.started = false;
    this.state = this.api ? "PAUSED" : "DISCONNECTED";
    this.emitState();
    this.loginPromise = undefined;
  }

  async restoreSession(): Promise<boolean> {
    let envelope: string;
    try { envelope = await readFile(this.options.sessionFile, "utf8"); }
    catch { return false; }
    try {
      const credentials = JSON.parse(decryptSession(envelope, this.options.encryptionKey)) as PersistedCredentials;
      if (!credentials || typeof credentials.imei !== "string" || typeof credentials.userAgent !== "string" || !credentials.cookie) throw new Error("Invalid stored session structure");
      const client = new Zalo({ selfListen: true, checkUpdate: false, logging: false });
      this.state = "AUTHENTICATING";
      this.emitState();
      this.api = await client.login(credentials);
      if (!this.api) throw new Error("Session restoration did not produce an API session");
      this.client = client;
      this.state = "PAUSED";
      this.emitState();
      await this.start();
      return true;
    } catch {
      this.api = undefined;
      this.client = undefined;
      this.state = "SESSION_EXPIRED";
      this.error = "Stored Zalo session is invalid or expired; QR login is required";
      this.emitState();
      return false;
    }
  }

  async loginQr(onQr: (qr: { imageDataUrl: string; expiresAt: number }) => void): Promise<void> {
    if (this.loginPromise) return this.loginPromise;
    this.loginPromise = this.beginLoginQr(onQr);
    return this.loginPromise;
  }

  private async beginLoginQr(onQr: (qr: { imageDataUrl: string; expiresAt: number }) => void): Promise<void> {
    await this.stop();
    const generation = this.generation;
    const client = new Zalo({ selfListen: true, checkUpdate: false, logging: false });
    this.client = client;
    this.state = "AUTHENTICATING";
    this.error = undefined;
    this.emitState();
    this.qr = undefined;
    let persisted: PersistedCredentials | undefined;
    let loginRejected: string | undefined;
    let qrCallback: ((event: LoginQRCallbackEvent) => void) | undefined;
    let resolveLogin!: (api: Awaited<ReturnType<Zalo["loginQR"]>>) => void;
    let rejectLogin!: (error: Error) => void;
    const apiPromise = new Promise<Awaited<ReturnType<Zalo["loginQR"]>>>((resolve, reject) => { resolveLogin = resolve; rejectLogin = reject; });
    qrCallback = (event) => {
      if (generation !== this.generation) { if (event.type === LoginQRCallbackEventType.QRCodeGenerated) event.actions.abort(); return; }
      if (event.type === LoginQRCallbackEventType.QRCodeGenerated) {
        this.qr = { imageDataUrl: event.data.image, expiresAt: Date.now() + this.qrTtlMs };
        this.emitState();
        onQr({ ...this.qr });
      } else if (event.type === LoginQRCallbackEventType.GotLoginInfo) {
        const { cookie, imei, userAgent } = event.data;
        persisted = { cookie: cookie as PersistedCredentials["cookie"], imei, userAgent, language: "vi" };
      } else if (event.type === LoginQRCallbackEventType.QRCodeDeclined) {
        loginRejected = "QR login was declined";
        rejectLogin(new Error(loginRejected));
      } else if (event.type === LoginQRCallbackEventType.QRCodeExpired) {
        this.qr = undefined;
        rejectLogin(new Error("QR login expired; request a new code"));
        onQr({ imageDataUrl: "", expiresAt: Date.now() });
      }
    };
    const expiresTimer = setTimeout(() => {
      if (generation === this.generation && this.state === "AUTHENTICATING") {
        this.qr = undefined;
        this.error = "QR login expired; request a new code";
        this.state = "DISCONNECTED";
        this.generation += 1;
        this.loginPromise = undefined;
        rejectLogin(new Error("QR login expired; request a new code"));
        this.emitState();
      }
    }, this.qrTtlMs);
    expiresTimer.unref?.();
    void client.loginQR({ ...(this.options.userAgent ? { userAgent: this.options.userAgent } : {}), language: "vi", ...(this.options.qrPath ? { qrPath: this.options.qrPath } : {}) }, qrCallback)
      .then((api) => resolveLogin(api)).catch((cause: unknown) => rejectLogin(cause instanceof Error ? cause : new Error("QR login failed")));
    const completion = (async () => { try {
      const api = await apiPromise;
      if (generation !== this.generation) { api?.listener.stop(); throw new Error("QR login was cancelled"); }
      if (!api || !persisted || loginRejected) throw new Error(loginRejected ?? "QR login did not return session credentials");
      this.api = api;
      await mkdir(dirname(this.options.sessionFile), { recursive: true, mode: 0o700 });
      await writeFile(this.options.sessionFile, encryptSession(JSON.stringify(persisted), this.options.encryptionKey), { mode: 0o600 });
      this.state = "PAUSED";
      this.emitState();
      clearTimeout(expiresTimer);
    } catch (cause) {
      clearTimeout(expiresTimer);
      try { this.api?.listener.stop(); } catch { /* already closed */ }
      if (!this.api) this.qr = undefined;
      if (generation === this.generation) {
        this.api = undefined;
        this.state = "DISCONNECTED";
        this.error = cause instanceof Error ? cause.message : "QR login failed";
        this.emitState();
      }
      throw cause;
    } })();
    try { await completion; } finally { if (this.generation === generation) this.loginPromise = undefined; }
  }

  async getGroups(): Promise<Array<{ id: string; name: string }>> {
    if (!this.api) throw new Error("Zalo is not authenticated");
    const { gridVerMap } = await this.api.getAllGroups();
    const ids = Object.keys(gridVerMap ?? {});
    if (!ids.length) return [];
    const info = await this.api.getGroupInfo(ids);
    return ids.map((id) => ({ id, name: info.gridInfoMap[id]?.name ?? "Unnamed Zalo group" }));
  }

  async send(message: OutboundMessage): Promise<"sent" | "unknown"> {
    if (!this.api || this.state !== "CONNECTED") throw new Error("Zalo is not connected; outbound send refused");
    const content: { msg: string; quote?: SendMessageQuote } = { msg: message.text };
    if (message.replyToId) {
      const quote = message.quote ?? this.quotes.get(`${message.groupId}:${message.replyToId}`);
      if (!quote) throw new Error("Quoted reply requires verified original Zalo quote fields");
      content.quote = quote;
    }
    try {
      const response = await this.api.sendMessage(content, message.groupId, ThreadType.Group);
      return response.message ? "sent" : "unknown";
    } catch { return "unknown"; }
  }

  onMessage(handler: (message: IncomingMessage) => void): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  async logout(): Promise<void> {
    await this.stop();
    const api = this.api;
    let logoutError: string | undefined;
    if (api) {
      try { const result = await api.logout(); if (!result.status) logoutError = "Zalo logout did not confirm session invalidation"; }
      catch { logoutError = "Local session removed; Zalo logout request failed"; }
    }
    this.api = undefined;
    this.client = undefined;
    await rm(this.options.sessionFile, { force: true });
    this.state = "DISCONNECTED";
    this.error = logoutError;
    this.emitState();
  }

  private handleRawMessage(message: Message): void {
    const isGroup = message.type === ThreadType.Group;
    const text = typeof message.data.content === "string" ? message.data.content : "";
    const ownId = this.api?.getOwnId();
    const mentionOwner = isGroup && Boolean(message.data.mentions?.some((mention) => mention.uid === ownId));
    const ts = Number(message.data.ts);
    if (isGroup && message.data.msgId) {
      this.quotes.set(`${message.threadId}:${message.data.msgId}`, {
        content: message.data.content,
        msgType: message.data.msgType,
        propertyExt: message.data.propertyExt,
        uidFrom: message.data.uidFrom,
        msgId: message.data.msgId,
        cliMsgId: message.data.cliMsgId,
        ts: message.data.ts,
        ttl: message.data.ttl,
      });
      while (this.quotes.size > 2_000) this.quotes.delete(this.quotes.keys().next().value!);
    }
    const normalized: IncomingMessage = {
      id: String(message.data.msgId || message.data.cliMsgId || ""),
      groupId: isGroup ? message.threadId : "",
      senderId: message.data.uidFrom,
      senderIsSelf: message.isSelf,
      isGroup,
      text: text.slice(0, 20_000),
      timestamp: Number.isFinite(ts) ? ts : Date.now(),
      mentionOwner,
      ...(isGroup && message.data.quote ? { quote: { content: message.data.quote.msg, msgType: message.data.msgType, propertyExt: message.data.propertyExt, uidFrom: message.data.quote.ownerId, msgId: String(message.data.quote.globalMsgId), cliMsgId: String(message.data.quote.cliMsgId), ts: String(message.data.quote.ts), ttl: message.data.quote.ttl } } : {}),
      ...(isGroup && message.data.quote?.ownerId ? { ownerReply: true } : {}),
    };
    if (!normalized.id || !normalized.groupId || !normalized.senderId || !normalized.text) return;
    for (const handler of this.handlers) handler(structuredClone(normalized));
  }
}
