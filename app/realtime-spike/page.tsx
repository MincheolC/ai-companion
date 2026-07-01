import type { Metadata } from "next";

import { RealtimeSpikeClient } from "./realtime-spike-client";

export const metadata: Metadata = {
  title: "Realtime Spike | AI Companion",
  description: "OpenAI Realtime WebRTC spike page for AI Companion.",
};

export default function RealtimeSpikePage() {
  return <RealtimeSpikeClient />;
}
