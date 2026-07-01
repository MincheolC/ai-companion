import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { NextResponse } from "next/server";
import { z, ZodError } from "zod";

export const runtime = "nodejs";

const EVENT_LOG_DIR = "tmp/realtime-spike-events";
const MAX_EVENTS_PER_SAVE = 500;

const eventLogEntrySchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  receivedAt: z.string().min(1),
  payload: z.unknown(),
});

const eventLogSaveRequestSchema = z.object({
  clientSavedAt: z.string().min(1),
  expiresAt: z.number().nullable(),
  micDiagnostics: z.unknown(),
  model: z.string().nullable(),
  summary: z.unknown(),
  events: z.array(eventLogEntrySchema).max(MAX_EVENTS_PER_SAVE),
});

type EventLogSaveResponse = Readonly<{
  eventCount: number;
  filePath: string;
  relativePath: string;
}>;

type EventLogSaveErrorResponse = Readonly<{
  error: string;
}>;

export async function POST(
  request: Request,
): Promise<NextResponse<EventLogSaveResponse | EventLogSaveErrorResponse>> {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json(
      {
        error: "Realtime event log saving is only available in local development.",
      },
      { status: 403 },
    );
  }

  let payload: z.infer<typeof eventLogSaveRequestSchema>;

  try {
    payload = eventLogSaveRequestSchema.parse(await request.json());
  } catch (error) {
    if (error instanceof ZodError || error instanceof SyntaxError) {
      return NextResponse.json(
        {
          error: "Realtime event log payload is invalid.",
        },
        { status: 400 },
      );
    }

    throw error;
  }

  const savedAt = new Date();
  const relativePath = `${EVENT_LOG_DIR}/${formatTimestampForFileName(savedAt)}.json`;
  const filePath = join(process.cwd(), relativePath);

  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(
    filePath,
    `${JSON.stringify(
      {
        ...payload,
        serverSavedAt: savedAt.toISOString(),
      },
      null,
      2,
    )}\n`,
    "utf8",
  );

  return NextResponse.json({
    eventCount: payload.events.length,
    filePath,
    relativePath,
  });
}

function formatTimestampForFileName(value: Date): string {
  return value.toISOString().replaceAll(":", "-").replaceAll(".", "-");
}
