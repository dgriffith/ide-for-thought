/**
 * @vitest-environment happy-dom
 *
 * The system-audio stream sources (#2985), with `navigator.mediaDevices`
 * faked: loopback arms main before asking `getDisplayMedia`; the monitor
 * source picks the sink's monitor among the input devices and opens it raw;
 * and every way either can fail becomes `SystemAudioUnavailableError` with a
 * reason, so the recorder records the mic alone rather than failing.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  loopbackSource, monitorSource, pickMonitorDevice, NO_MONITOR_REASON, SystemAudioUnavailableError,
} from '../../../src/renderer/lib/voice/system-audio-sources';

const media = {
  getDisplayMedia: vi.fn(),
  getUserMedia: vi.fn(),
  enumerateDevices: vi.fn(),
};

beforeEach(() => {
  media.getDisplayMedia.mockReset().mockResolvedValue('display-stream');
  media.getUserMedia.mockReset().mockResolvedValue('monitor-stream');
  media.enumerateDevices.mockReset().mockResolvedValue([]);
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: media });
});

const dev = (kind: string, label: string, deviceId = label) => ({ kind, label, deviceId });

describe('pickMonitorDevice', () => {
  it('takes an audio input labelled as a monitor, preferring the default sink\'s', () => {
    const devices = [
      dev('audioinput', 'Built-in Microphone'),
      dev('audiooutput', 'Monitor of Speakers'), // an output, not a capture
      dev('audioinput', 'Monitor of HDMI Output', 'hdmi'),
      dev('audioinput', 'Monitor of Built-in Audio Analog Stereo', 'builtin'),
    ];
    expect(pickMonitorDevice(devices)?.deviceId).toBe('builtin');
    expect(pickMonitorDevice(devices.slice(0, 3))?.deviceId).toBe('hdmi');
  });

  it('is null with no monitor — a system without PipeWire or Pulse, or before the mic permission (blank labels)', () => {
    expect(pickMonitorDevice([dev('audioinput', ''), dev('audioinput', 'Mic')])).toBeNull();
  });
});

describe('loopbackSource (Windows)', () => {
  it('arms main, then asks getDisplayMedia for video and audio', async () => {
    const order: string[] = [];
    const arm = vi.fn(async () => { order.push('arm'); });
    media.getDisplayMedia.mockImplementation(async () => { order.push('getDisplayMedia'); return 'display-stream'; });
    await expect(loopbackSource(arm).open()).resolves.toBe('display-stream');
    expect(order).toEqual(['arm', 'getDisplayMedia']);
    expect(media.getDisplayMedia).toHaveBeenCalledWith({ video: true, audio: true });
  });

  it('turns a refused request into mic-only with a reason, not a failed recording', async () => {
    media.getDisplayMedia.mockRejectedValue(new DOMException('Permission denied', 'NotAllowedError'));
    const err = await loopbackSource(async () => {}).open().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SystemAudioUnavailableError);
    expect((err as SystemAudioUnavailableError).reason).toMatch(/couldn't be captured \(Permission denied\).*microphone only/);
  });

  it('does the same when arming fails (main refused: not the loopback platform)', async () => {
    const err = await loopbackSource(async () => { throw new Error('System audio isn\'t captured through loopback on this system.'); }).open().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SystemAudioUnavailableError);
    expect(media.getDisplayMedia).not.toHaveBeenCalled();
  });
});

describe('monitorSource (Linux)', () => {
  it('opens the monitor device by exact id, with voice processing off', async () => {
    media.enumerateDevices.mockResolvedValue([dev('audioinput', 'Mic', 'm'), dev('audioinput', 'Monitor of Speakers', 'mon')]);
    await expect(monitorSource().open()).resolves.toBe('monitor-stream');
    expect(media.getUserMedia).toHaveBeenCalledWith({
      audio: { deviceId: { exact: 'mon' }, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  });

  it('is mic-only, saying so, when there is no monitor device', async () => {
    media.enumerateDevices.mockResolvedValue([dev('audioinput', 'Mic', 'm')]);
    const err = await monitorSource().open().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SystemAudioUnavailableError);
    expect((err as SystemAudioUnavailableError).reason).toBe(NO_MONITOR_REASON);
    expect(media.getUserMedia).not.toHaveBeenCalled();
  });

  it('is mic-only, naming the device, when the monitor refuses to open', async () => {
    media.enumerateDevices.mockResolvedValue([dev('audioinput', 'Monitor of Speakers', 'mon')]);
    media.getUserMedia.mockRejectedValue(new DOMException('Could not start audio source', 'NotReadableError'));
    const err = await monitorSource().open().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SystemAudioUnavailableError);
    expect((err as SystemAudioUnavailableError).reason).toMatch(/"Monitor of Speakers" couldn't be opened \(Could not start audio source\)/);
  });
});
