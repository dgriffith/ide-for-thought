/**
 * System audio on Windows (#2985): Chromium's WASAPI loopback, which
 * `getDisplayMedia` delivers only beside a screen track. `security.ts` answers
 * that request with the primary screen plus `audio: 'loopback'` — but only for
 * a frame the renderer ARMED moments before, once, and only the app's own top
 * frame (plugin frames and everything else are refused). The arm is what
 * keeps `getDisplayMedia` from being a general screen-capture grant: without
 * it the request is denied, as it always was (`docs/electron-origin-model.md`).
 *
 * `register-app.ts` arms on `app:armSystemAudioLoopback`; the handler takes
 * the arm. Keyed by the frame's identity, so one window's arm can't be spent
 * by another. Electron-free, so the state machine is unit-tested as is.
 */

/** How long an arm stays good: the renderer calls `getDisplayMedia` right after. */
export const LOOPBACK_ARM_MS = 5_000;

/** The parts of a `WebFrameMain` that identify it. */
export interface FrameIdentity {
  processId: number;
  routingId: number;
}

export function frameKey(frame: FrameIdentity): string {
  return `${frame.processId}:${frame.routingId}`;
}

/** Frame key → the time its arm expires. */
const arms = new Map<string, number>();

/** Let the next `getDisplayMedia` from this frame, within `LOOPBACK_ARM_MS`, get loopback audio. */
export function armSystemAudioLoopback(key: string, now = Date.now()): void {
  arms.set(key, now + LOOPBACK_ARM_MS);
}

/** Spend this frame's arm: true once, and only while it's fresh. */
export function takeSystemAudioLoopbackArm(key: string, now = Date.now()): boolean {
  const until = arms.get(key);
  if (until === undefined) return false;
  arms.delete(key);
  return now <= until;
}

/** What a `getDisplayMedia` request must be for the loopback grant, besides being armed. */
export interface DisplayMediaAsk {
  /** The requesting frame's URL; null when Chromium reports no frame. */
  frameUrl: string | null;
  /** The frame is its window's top frame, not a plugin frame inside it. */
  isTopFrame: boolean;
  audioRequested: boolean;
}

/** True when `ask` comes from the app's own top frame and wants audio. */
export function eligibleForLoopback(ask: DisplayMediaAsk, ownOrigin: (url: string) => boolean): boolean {
  return ask.frameUrl !== null && ownOrigin(ask.frameUrl) && ask.isTopFrame && ask.audioRequested;
}

export function _clearSystemAudioLoopbackArmsForTests(): void {
  arms.clear();
}
