/**
 * Whether this machine can record system audio for a meeting recording
 * (#2731, #2985), and when it can't, why — in the words the recording UI
 * shows. Both processes read it: main decides (`system-audio-tap.ts`), the
 * renderer records the microphone alone and says so.
 */
export type SystemAudioSupport =
  | { supported: true }
  | { supported: false; reason: string };
