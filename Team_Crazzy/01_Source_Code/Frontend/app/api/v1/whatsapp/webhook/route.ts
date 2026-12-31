import { after } from "next/server";
import { handleMessage } from "@/lib/bot/handler";
import { receiveWebhook, verifyWebhook } from "@/lib/bot/webhook";

export const maxDuration = 60;

export function GET(request: Request): Response {
  return verifyWebhook(request, process.env);
}

export function POST(request: Request): Promise<Response> {
  return receiveWebhook(request, {
    env: process.env,
    defer: after,
    respond: (message, send) => handleMessage(message, process.env, send),
  });
}
