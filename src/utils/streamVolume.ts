// Per-stream playback volume (0–1), kept outside React so it survives the tiles unmounting,
// e.g. while the PiP window replaces the layout, and so PiP can play each stream at it.
const volumes = new Map<string, number>();

export const getStreamVolume = (streamId: string): number => volumes.get(streamId) ?? 1;

export const setStreamVolume = (streamId: string, volume: number): void => {
  volumes.set(streamId, volume);
};

export const applyStreamVolume = (video: HTMLVideoElement, volume: number): void => {
  video.volume = volume;
  video.muted = volume === 0;
};
