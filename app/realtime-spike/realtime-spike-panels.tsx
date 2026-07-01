import type { RealtimeEventSummary } from "@/lib/realtime/realtime-event-summary";

export type RealtimeEventLog = Readonly<{
  id: string;
  type: string;
  receivedAt: string;
  payload: unknown;
}>;

export type AudioInputDevice = Readonly<{
  deviceId: string;
  label: string;
}>;

export type MicDiagnostics = Readonly<{
  trackLabel: string;
  trackEnabled: boolean | null;
  trackMuted: boolean | null;
  trackReadyState: MediaStreamTrackState | null;
  level: number;
}>;

export function SessionPanel({
  status,
  turnState,
  model,
  expiresAt,
  eventCount,
  lastEventType,
  responseDoneCount,
  eventLogSaveStatus,
  savedEventLogPath,
  errorMessage,
}: Readonly<{
  status: string;
  turnState: string;
  model: string | null;
  expiresAt: number | null;
  eventCount: number;
  lastEventType: string | null;
  responseDoneCount: number;
  eventLogSaveStatus: string;
  savedEventLogPath: string | null;
  errorMessage: string | null;
}>) {
  return (
    <div className="rounded-lg border border-border bg-card p-4 text-card-foreground">
      <h2 className="text-lg font-semibold">Session</h2>
      <dl className="mt-4 grid gap-3 text-sm">
        <SummaryRow label="Status" value={status} />
        <SummaryRow label="Turn" value={turnState} />
        <SummaryRow label="Model" value={model ?? "-"} />
        <SummaryRow label="Expires" value={expiresAt ? String(expiresAt) : "-"} />
        <SummaryRow label="Events" value={String(eventCount)} />
        <SummaryRow label="Last event" value={lastEventType ?? "-"} />
        <SummaryRow label="Responses" value={String(responseDoneCount)} />
        <SummaryRow label="Save" value={eventLogSaveStatus} />
        <SummaryRow label="Saved file" value={savedEventLogPath ?? "-"} />
      </dl>
      {errorMessage ? (
        <p className="mt-4 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}

export function TranscriptPanel({
  inputTranscript,
  assistantAudioTranscript,
  outputText,
}: Readonly<{
  inputTranscript: string;
  assistantAudioTranscript: string;
  outputText: string;
}>) {
  return (
    <div className="rounded-lg border border-border bg-card p-4 text-card-foreground">
      <h2 className="text-lg font-semibold">Transcript</h2>
      <div className="mt-4 grid gap-3">
        <TranscriptBlock label="User" value={inputTranscript} />
        <TranscriptBlock label="Assistant audio" value={assistantAudioTranscript} />
        <TranscriptBlock label="Assistant text" value={outputText} />
      </div>
    </div>
  );
}

export function MicDiagnosticsPanel({
  devices,
  diagnostics,
  disabled,
  selectedDeviceId,
  onRefreshDevices,
  onSelectDevice,
}: Readonly<{
  devices: readonly AudioInputDevice[];
  diagnostics: MicDiagnostics;
  disabled: boolean;
  selectedDeviceId: string;
  onRefreshDevices: () => Promise<void>;
  onSelectDevice: (deviceId: string) => void;
}>) {
  const levelPercent = Math.round(diagnostics.level * 100);

  return (
    <section className="rounded-lg border border-border bg-card p-4 text-card-foreground">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,0.7fr)]">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">Microphone</h2>
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            <SummaryRow label="Device" value={diagnostics.trackLabel} />
            <SummaryRow label="Ready" value={diagnostics.trackReadyState ?? "-"} />
            <SummaryRow label="Enabled" value={formatNullableBoolean(diagnostics.trackEnabled)} />
            <SummaryRow label="Muted" value={formatNullableBoolean(diagnostics.trackMuted)} />
          </dl>
        </div>
        <div className="min-w-0">
          <label className="text-sm font-medium text-muted-foreground" htmlFor="audio-input-device">
            Input
          </label>
          <div className="mt-2 flex gap-2">
            <select
              className="h-9 min-w-0 flex-1 rounded-md border border-border bg-background px-3 text-sm disabled:cursor-not-allowed disabled:opacity-50"
              disabled={disabled}
              id="audio-input-device"
              value={selectedDeviceId}
              onChange={(event) => onSelectDevice(event.currentTarget.value)}
            >
              <option value="">System default</option>
              {devices.map((device) => (
                <option key={device.deviceId || device.label} value={device.deviceId}>
                  {device.label}
                </option>
              ))}
            </select>
            <button
              className="h-9 rounded-md border border-border px-3 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50"
              disabled={disabled}
              type="button"
              onClick={() => void onRefreshDevices()}
            >
              새로고침
            </button>
          </div>
          <div className="mt-4 h-3 overflow-hidden rounded-full bg-background">
            <div
              aria-label={`Mic level ${levelPercent}%`}
              aria-valuemax={100}
              aria-valuemin={0}
              aria-valuenow={levelPercent}
              className="h-full rounded-full bg-primary transition-[width] duration-75"
              role="meter"
              style={{ width: `${levelPercent}%` }}
            />
          </div>
          <p className="mt-2 text-sm text-muted-foreground">{levelPercent}%</p>
        </div>
      </div>
    </section>
  );
}

export function ObservationGrid({ summary }: Readonly<{ summary: RealtimeEventSummary }>) {
  return (
    <section className="grid gap-4 lg:grid-cols-2">
      <JsonPanel title="Response usage" value={summary.lastUsage} />
      <JsonPanel
        title="Input transcription usage"
        value={summary.lastInputTranscriptionUsage}
      />
      <JsonPanel title="Response output" value={summary.lastResponseOutput} />
      <JsonPanel title="Rate limits" value={summary.lastRateLimits} />
      <JsonPanel title="Event types" value={summary.sessionEventTypes} />
    </section>
  );
}

export function RawEventsPanel({
  eventLogs,
  onReset,
}: Readonly<{
  eventLogs: readonly RealtimeEventLog[];
  onReset: () => void;
}>) {
  return (
    <section className="rounded-lg border border-border bg-card p-4 text-card-foreground">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lg font-semibold">Raw events</h2>
        <button
          className="h-8 rounded-md border border-border px-3 text-sm font-medium"
          type="button"
          onClick={onReset}
        >
          초기화
        </button>
      </div>
      <div className="mt-4 grid gap-3">
        {eventLogs.length === 0 ? (
          <p className="text-sm text-muted-foreground">No events.</p>
        ) : (
          eventLogs.map((eventLog) => (
            <details
              className="rounded-md border border-border bg-background p-3"
              key={eventLog.id}
            >
              <summary className="cursor-pointer text-sm font-medium">
                {eventLog.type} · {eventLog.receivedAt}
              </summary>
              <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap text-xs text-muted-foreground">
                {formatJson(eventLog.payload)}
              </pre>
            </details>
          ))
        )}
      </div>
    </section>
  );
}

function SummaryRow({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words font-medium">{value}</dd>
    </div>
  );
}

function TranscriptBlock({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <div className="rounded-md border border-border bg-background p-3">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="mt-2 min-h-6 whitespace-pre-wrap text-sm">{value || "-"}</p>
    </div>
  );
}

function formatNullableBoolean(value: boolean | null): string {
  if (value === null) {
    return "-";
  }

  return value ? "true" : "false";
}

function JsonPanel({ title, value }: Readonly<{ title: string; value: unknown }>) {
  return (
    <div className="rounded-lg border border-border bg-card p-4 text-card-foreground">
      <h2 className="text-lg font-semibold">{title}</h2>
      <pre className="mt-4 max-h-72 overflow-auto whitespace-pre-wrap rounded-md bg-background p-3 text-xs text-muted-foreground">
        {formatJson(value)}
      </pre>
    </div>
  );
}

function formatJson(value: unknown): string {
  return JSON.stringify(value ?? null, null, 2);
}
