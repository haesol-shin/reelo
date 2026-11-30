import { finalArtifactId } from '@/features/export/model';
import { readProject, readVideo, type Language, type VideoView } from '@/shared/api/client';
import type { Translate } from '@/shared/lib/i18n/locale';

import type { Stage } from './shell-config';

/** The head revision's timestamp records the last edit, not the video's creation order. */
export async function readLatestProjectVideo(projectId: string, signal: AbortSignal): Promise<VideoView | null> {
  const project = await readProject(projectId, signal);
  const views = await Promise.all(project.video_ids.map((id) => readVideo(id, signal)));
  let latest: VideoView | null = null;
  for (const view of views) {
    if (latest === null || Date.parse(view.video.created_at) >= Date.parse(latest.video.created_at)) latest = view;
  }
  return latest;
}

export function savedStage(view: VideoView): Stage {
  switch (view.video.stage) {
    case 'draft': return 'concept';
    case 'concept_confirmed': return 'script';
    case 'script_confirmed': return 'edit';
    case 'scenes_confirmed': return finalArtifactId(view) !== null ? 'export' : 'edit';
  }
}

const timeZone = 'Asia/Seoul';
const dayInSeoul = new Intl.DateTimeFormat('ko-KR', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' });
const formats = {
  ko: {
    date: new Intl.DateTimeFormat('ko-KR', { timeZone, month: 'long', day: 'numeric' }),
    time: new Intl.DateTimeFormat('ko-KR', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
  },
  en: {
    date: new Intl.DateTimeFormat('en', { timeZone, month: 'short', day: 'numeric' }),
    time: new Intl.DateTimeFormat('en', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
  },
};

export function editedDate(when: string, today: Date, language: Language, t: Translate): string {
  const date = new Date(when);
  const day = dayInSeoul.format(date);
  const yesterday = new Date(today.getTime() - 86_400_000);
  const relative = day === dayInSeoul.format(today) ? 'today' : day === dayInSeoul.format(yesterday) ? 'yesterday' : null;
  const format = formats[language];
  return t('shell.myVideos.edited', {
    date: relative === null ? format.date.format(date) : t(`shell.myVideos.${relative}`, { time: format.time.format(date) }),
  });
}
