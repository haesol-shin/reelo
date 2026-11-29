import type { Video } from '../client';

// Mock edit keeps its own video snapshot. The preset endpoint saves those settings.
export const editedVideoSettings = new Map<string, Video['settings']>();

// The concept step of a mock run owns the format and the look of its video; a preset saved from the video takes them from here.
export const conceptSettings = new Map<string, Video['settings']>();
