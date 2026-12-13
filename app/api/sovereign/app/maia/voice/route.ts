// @ts-nocheck
export const dynamic = 'force-dynamic';
// backend: app/api/sovereign/app/maia/voice/route.ts

import { NextRequest, NextResponse } from "next/server";

export const revalidate = false;
import { synthesizeMaiaVoice } from "@/lib/voice/maiaVoiceService";
import { getMemberIdFromRequest } from "@/lib/auth/getMemberFromRequest";
import { checkMaiaTurnAllowance, maiaVoiceTextWithinLimit, MAIA_LIMIT_MESSAGES } from "@/lib/limits/maiaTurnAllowance";

// Skip during static export (Capacitor builds)

export const runtime = "nodejs";

type VoiceRequestBody = {
  text: string;
  format?: "mp3" | "opus";
  voice?: string;
};

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as VoiceRequestBody;

    if (!body?.text || typeof body.text !== "string") {
      return NextResponse.json(
        { error: "Missing 'text' in body" },
        { status: 400 }
      );
    }

    // USAGE-LIMITS-01 — per-member usage limits, decided before any voice
    // provider call. Voice shares the member's daily allowance with text.
    // Counts and length only; the reply text is never stored or logged.
    const memberId = await getMemberIdFromRequest(req);
    if (!memberId) {
      return NextResponse.json(
        { error: "Please sign in to hear MAIA's voice.", code: "SIGN_IN_REQUIRED" },
        { status: 401 }
      );
    }
    if (!maiaVoiceTextWithinLimit(body.text)) {
      return NextResponse.json(
        { message: MAIA_LIMIT_MESSAGES.voiceLength, usagePause: { kind: "length" } },
        { status: 413 }
      );
    }
    const allowance = await checkMaiaTurnAllowance({ memberId, surface: "voice" });
    if (!allowance.allowed) {
      const headers: Record<string, string> = { "Cache-Control": "no-store" };
      if (allowance.retryAfterSeconds) headers["Retry-After"] = String(allowance.retryAfterSeconds);
      return NextResponse.json(
        {
          message: allowance.message,
          usagePause: { kind: allowance.kind, retryAfterSeconds: allowance.retryAfterSeconds },
        },
        { status: 429, headers }
      );
    }

    const format = body.format ?? "mp3";
    const voice = body.voice;
    const audioBuffer = await synthesizeMaiaVoice(body.text, { format, voice });

    const contentType =
      format === "opus" ? "audio/ogg; codecs=opus" : "audio/mpeg";

    return new NextResponse(audioBuffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(audioBuffer.length),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("❌ MAIA TTS error:", error);
    return NextResponse.json(
      { error: "Failed to generate voice" },
      { status: 500 }
    );
  }
}