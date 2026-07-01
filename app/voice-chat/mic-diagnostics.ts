export type VoiceMicDiagnostics = Readonly<{
  level: number;
  trackEnabled: boolean | null;
  trackMuted: boolean | null;
  trackReadyState: MediaStreamTrackState | null;
}>;

export function createEmptyVoiceMicDiagnostics(): VoiceMicDiagnostics {
  return {
    level: 0,
    trackEnabled: null,
    trackMuted: null,
    trackReadyState: null,
  };
}

export function startVoiceMicDiagnostics(
  localStream: MediaStream,
  onDiagnostics: (diagnostics: VoiceMicDiagnostics) => void,
): () => void {
  const [track] = localStream.getAudioTracks();
  let animationFrameId: number | null = null;
  let audioContext: AudioContext | null = null;

  const updateTrackState = (level: number): void => {
    onDiagnostics({
      level: track?.enabled === false ? 0 : level,
      trackEnabled: track?.enabled ?? null,
      trackMuted: track?.muted ?? null,
      trackReadyState: track?.readyState ?? null,
    });
  };

  if (!track || !("AudioContext" in window)) {
    updateTrackState(0);
    return () => undefined;
  }

  audioContext = new AudioContext();
  const source = audioContext.createMediaStreamSource(localStream);
  const analyserNode = audioContext.createAnalyser();
  analyserNode.fftSize = 512;
  const samples = new Uint8Array(analyserNode.fftSize);
  source.connect(analyserNode);

  const tick = (): void => {
    analyserNode.getByteTimeDomainData(samples);
    let sum = 0;

    for (const sample of samples) {
      const normalizedSample = (sample - 128) / 128;
      sum += normalizedSample * normalizedSample;
    }

    const rms = Math.sqrt(sum / samples.length);
    updateTrackState(Math.min(1, rms * 8));
    animationFrameId = window.requestAnimationFrame(tick);
  };

  const handleTrackChange = (): void => updateTrackState(0);
  track.addEventListener("mute", handleTrackChange);
  track.addEventListener("unmute", handleTrackChange);
  track.addEventListener("ended", handleTrackChange);
  tick();

  return () => {
    if (animationFrameId !== null) {
      window.cancelAnimationFrame(animationFrameId);
    }

    track.removeEventListener("mute", handleTrackChange);
    track.removeEventListener("unmute", handleTrackChange);
    track.removeEventListener("ended", handleTrackChange);
    void audioContext?.close();
  };
}
