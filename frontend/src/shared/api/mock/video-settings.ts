import type { Video, VideoView } from '../client';

// Mock edit keeps its own video snapshot. The preset endpoint saves those settings.
export const editedVideoSettings = new Map<string, Video['settings']>();

// The concept step of a mock run owns the format and the look of its video; a preset saved from the video takes them from here.
export const conceptSettings = new Map<string, Video['settings']>();

// The mock workspace can close its edit provider without giving up the saved head and build.
export const mockEditHeads = new Map<string, VideoView>();

export const mockVideoEditedAt = new Map<string, string>();

export function markMockVideoEdited(videoId: string): string {
  const now = new Date().toISOString();
  mockVideoEditedAt.set(videoId, now);
  return now;
}
