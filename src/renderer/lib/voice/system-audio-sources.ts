/**
 * System audio as a `MediaStream` (#2985), for the platforms where it is one:
 *
 * - **Windows** — Chromium's WASAPI loopback. The renderer arms main
 *   (`app:armSystemAudioLoopback`), then asks `getDisplayMedia`, which
 *   `security.ts` answers once with the primary screen plus loopback audio;
 *   the recorder drops the screen track at once.
 * - **Linux** — the default sink's PipeWire / PulseAudio monitor source, which
 *   Chromium lists as an input device labelled "Monitor of …" once the mic
 *   permission has been granted (labels are blank before). Opened with
 *   `getUserMedia` by device id.
 *
 * Neither can be verified on a CI runner, which has no audio devices, so each
 * is small and fails SOFT: a source that can't open throws
 * `SystemAudioUnavailableError`, and the recorder records the microphone
 * alone and says why — never a failed recording after the click.
 */

/** A system-audio source the recorder mixes in as a stream, beside the mic. */
export interface SystemAudioStream {
  /** Resolves with the system's audio (a video track, if any, is stopped by the
   *  recorder). Throws `SystemAudioUnavailableError` to record mic-only. */
  open(): Promise<MediaStream>;
}

/** The system path isn't available here; `reason` is the line the UI shows. */
export class SystemAudioUnavailableError extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = 'SystemAudioUnavailableError';
  }
}

export const NO_MONITOR_REASON =
  'No system-audio monitor device was found (PipeWire or PulseAudio\'s "Monitor of …" source), so this records the microphone only.';

function unavailable(what: string, e: unknown): SystemAudioUnavailableError {
  const detail = e instanceof Error ? e.message || e.name : String(e);
  return new SystemAudioUnavailableError(`${what} (${detail}), so this records the microphone only.`);
}

/** Windows: `arm` main, then take Chromium's loopback through `getDisplayMedia`. */
export function loopbackSource(arm: () => Promise<void>): SystemAudioStream {
  return {
    async open() {
      try {
        await arm();
        return await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      } catch (e) {
        throw unavailable("System audio couldn't be captured", e);
      }
    },
  };
}

/** The sink monitor among `devices`, preferring the default sink's. Null when there is none. */
export function pickMonitorDevice<T extends Pick<MediaDeviceInfo, 'kind' | 'label' | 'deviceId'>>(devices: readonly T[]): T | null {
  const monitors = devices.filter((d) => d.kind === 'audioinput' && /\bmonitor\b/i.test(d.label));
  return monitors.find((d) => /default|built-in/i.test(d.label)) ?? monitors[0] ?? null;
}

/** Linux: the default sink's monitor source as an input device. */
export function monitorSource(): SystemAudioStream {
  return {
    async open() {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const monitor = pickMonitorDevice(devices);
      if (!monitor) throw new SystemAudioUnavailableError(NO_MONITOR_REASON);
      try {
        // Raw: processing meant for a voice would carve up the far side of a call.
        return await navigator.mediaDevices.getUserMedia({
          audio: { deviceId: { exact: monitor.deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        });
      } catch (e) {
        throw unavailable(`The monitor device "${monitor.label}" couldn't be opened`, e);
      }
    },
  };
}
