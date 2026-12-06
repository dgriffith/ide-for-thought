/**
 * The arm that lets ONE `getDisplayMedia` get loopback audio (#2985): spent
 * once, fresh for `LOOPBACK_ARM_MS`, keyed by frame; and the frame test the
 * grant also needs — the app's own top frame, asking for audio.
 */
import { describe, it, expect, afterEach } from 'vitest';
import {
  LOOPBACK_ARM_MS, armSystemAudioLoopback, takeSystemAudioLoopbackArm, frameKey, eligibleForLoopback,
  _clearSystemAudioLoopbackArmsForTests,
} from '../../src/main/system-audio-loopback';

afterEach(() => _clearSystemAudioLoopbackArmsForTests());

const own = (url: string) => url.startsWith('app://minerva');

describe('the loopback arm', () => {
  it('is spent by the first take, and only while fresh', () => {
    armSystemAudioLoopback('1:2', 1_000);
    expect(takeSystemAudioLoopbackArm('1:2', 1_000 + LOOPBACK_ARM_MS)).toBe(true);
    expect(takeSystemAudioLoopbackArm('1:2', 1_000 + LOOPBACK_ARM_MS)).toBe(false);
    armSystemAudioLoopback('1:2', 1_000);
    expect(takeSystemAudioLoopbackArm('1:2', 1_000 + LOOPBACK_ARM_MS + 1)).toBe(false);
  });

  it("is per frame: one window's arm can't be spent by another", () => {
    armSystemAudioLoopback(frameKey({ processId: 1, routingId: 2 }));
    expect(takeSystemAudioLoopbackArm(frameKey({ processId: 1, routingId: 3 }))).toBe(false);
    expect(takeSystemAudioLoopbackArm(frameKey({ processId: 1, routingId: 2 }))).toBe(true);
  });

  it('is nothing until armed', () => {
    expect(takeSystemAudioLoopbackArm('9:9')).toBe(false);
  });
});

describe('eligibleForLoopback', () => {
  const ask = { frameUrl: 'app://minerva/index.html', isTopFrame: true, audioRequested: true };
  it('is the own top frame asking for audio', () => {
    expect(eligibleForLoopback(ask, own)).toBe(true);
  });
  it('refuses a plugin frame, a foreign origin, no frame, and a video-only ask', () => {
    expect(eligibleForLoopback({ ...ask, frameUrl: 'minerva-plugin://hostile/index.html' }, own)).toBe(false);
    expect(eligibleForLoopback({ ...ask, isTopFrame: false }, own)).toBe(false);
    expect(eligibleForLoopback({ ...ask, frameUrl: 'https://evil.example' }, own)).toBe(false);
    expect(eligibleForLoopback({ ...ask, frameUrl: null }, own)).toBe(false);
    expect(eligibleForLoopback({ ...ask, audioRequested: false }, own)).toBe(false);
  });
});
