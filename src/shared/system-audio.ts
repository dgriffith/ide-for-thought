/**
 * Whether this machine can record system audio for a meeting recording
 * (#2731, #2985), and when it can't, why — in the words the recording UI
 * shows. Both processes read it: main decides (`system-audio-tap.ts`), the
 * renderer opens the matching source, or records the microphone alone and
 * says so.
 *
 * - `tap`: macOS 14.2+, main's Core Audio tap helper, PCM over IPC.
 * - `loopback`: Windows, Chromium's WASAPI loopback through `getDisplayMedia`,
 *   granted by main only to an armed request from the app's own top frame.
 * - `monitor`: Linux, the default sink's PipeWire / PulseAudio monitor source,
 *   opened as an input device; absent one, the recording is mic-only.
 */
export type SystemAudioVia = 'tap' | 'loopback' | 'monitor';

export type SystemAudioSupport =
  | { supported: true; via: SystemAudioVia }
  | { supported: false; reason: string };
