export const GROUP_MODES = ["OFF", "MONITOR", "MENTION", "SMART", "APPROVAL", "RULE"] as const;
export type GroupMode = (typeof GROUP_MODES)[number];

export type ConnectionState =
  | "DISCONNECTED"
  | "AUTHENTICATING"
  | "CONNECTED"
  | "RECONNECTING"
  | "SESSION_EXPIRED"
  | "DEGRADED"
  | "PAUSED";

export interface IncomingMessage {
  id: string;
  groupId: string;
  senderId: string;
  senderIsSelf: boolean;
  isGroup: boolean;
  text: string;
  timestamp: number;
  replyToId?: string;
  mentionOwner: boolean;
  ownerReply?: boolean;
  quote?: {
    content: string | Record<string, unknown>;
    msgType: string;
    propertyExt: { color: number; size: number; type: number; subType: number; ext: string } | undefined;
    uidFrom: string;
    msgId: string;
    cliMsgId: string;
    ts: string;
    ttl: number;
  };
}

export interface GroupConfig {
  id: string;
  name: string;
  mode: GroupMode;
  enabled: boolean;
  externalAiAllowed: boolean;
  revision: number;
}

export type Decision =
  | { action: "IGNORE"; reason: string }
  | { action: "WAIT"; reason: string }
  | { action: "ESCALATE"; reason: string }
  | { action: "REPLY"; reason: string; text: string }
  | { action: "APPROVAL_REQUIRED"; reason: string; text: string };

export interface OutboundMessage {
  groupId: string;
  text: string;
  replyToId?: string;
  quote?: {
    content: string | Record<string, unknown>;
    msgType: string;
    propertyExt: { color: number; size: number; type: number; subType: number; ext: string } | undefined;
    uidFrom: string;
    msgId: string;
    cliMsgId: string;
    ts: string;
    ttl: number;
  };
  idempotencyKey: string;
}
