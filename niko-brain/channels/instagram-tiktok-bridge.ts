import {
  routeSocialInboundMessage,
  type SocialInboundAction,
  type SocialPlatform,
} from "../autopilot/social";

export interface SocialWebhookEvent {
  platform: SocialPlatform;
  senderHandle: string;
  messageText: string;
  timestamp: string;
}

export interface SocialWebhookResponse {
  received: boolean;
  autoReply: string | null;
  actionTriggered: SocialInboundAction;
  tag?: "price_waitlist";
  followUpDueAt?: string;
}

export class SocialBridgeManager {
  handleInboundWebhook(event: SocialWebhookEvent): SocialWebhookResponse {
    const result = routeSocialInboundMessage({
      message: event.messageText,
      receivedAt: new Date(event.timestamp),
      baseUrl: "https://niko-insurance.ai",
    });
    return {
      received: true,
      autoReply: result.reply,
      actionTriggered: result.action,
      ...(result.tag ? { tag: result.tag } : {}),
      ...(result.followUpDueAt ? { followUpDueAt: result.followUpDueAt } : {}),
    };
  }
}

export const socialBridgeManager = new SocialBridgeManager();
