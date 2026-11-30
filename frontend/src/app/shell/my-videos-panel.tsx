import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/Button/Button';
import { EmptyState } from '@/components/EmptyState/EmptyState';
import { ScrollPane } from '@/components/ScrollPane/ScrollPane';
import { Tag } from '@/components/Tag/Tag';
import { listProjects, type ProjectSummary } from '@/shared/api/client';
import { useLocale } from '@/shared/lib/i18n/locale';

import { editedDate } from './saved-project';
import '@/components/MenuButton/MenuButton.css';
import '@/components/SettingsRow/SettingsRow.css';
import './my-videos-panel.css';

type Projects = { state: 'loading' } | { state: 'error' } | { state: 'ready'; items: ProjectSummary[] };

export function MyVideosPanel({ onClose, onNewVideo, onOpenProject }: {
  onClose: () => void;
  onNewVideo: () => void;
  onOpenProject: (id: string) => void;
}) {
  const { language, t } = useLocale();
  const [projects, setProjects] = useState<Projects>({ state: 'loading' });
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void listProjects(signal).then(
      (items) => { if (!signal.aborted) setProjects({ state: 'ready', items }); },
      () => { if (!signal.aborted) setProjects({ state: 'error' }); },
    );
    heading.current?.focus();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [onClose]);

  const title = t('shell.nav.myVideos');
  const today = new Date();
  return (
    <>
      <div className="my-videos-dismiss" data-slot="my-videos-dismiss" aria-hidden="true" onClick={onClose} />
      <section id="my-videos" className="my-videos" aria-labelledby="my-videos-heading">
        <div className="my-videos__heading">
          <h1 id="my-videos-heading" ref={heading} tabIndex={-1}>{title}</h1>
          <Button onClick={onNewVideo}>{t('shell.myVideos.new')}</Button>
        </div>
        {projects.state === 'loading' ? (
          <p className="my-videos__message" role="status">{t('shell.myVideos.loading')}</p>
        ) : projects.state === 'error' ? (
          <EmptyState className="my-videos__empty" tone="error" title={null}>{t('shell.myVideos.loadError')}</EmptyState>
        ) : projects.items.length === 0 ? (
          <EmptyState className="my-videos__empty" title={null}>{t('shell.myVideos.empty')}</EmptyState>
        ) : (
          <ScrollPane label={t('shell.myVideos.projects')} jumpLabel={t('shell.scroll.jump')}>
            <ul className="my-videos__rows">
              {projects.items.map((project) => (
                <li key={project.id}>
                  <button
                    type="button"
                    className="menu-item focus-ring focus-ring--inset my-videos__row"
                    disabled={project.video_count === 0}
                    data-disabled={project.video_count === 0 || undefined}
                    onClick={() => onOpenProject(project.id)}
                  >
                    <span className="settings-row__label my-videos__name">{project.title}</span>
                    <span className="my-videos__meta">
                      <time className="settings-row__description" dateTime={project.updated_at}>
                        {editedDate(project.updated_at, today, language, t)}
                      </time>
                      <Tag>{t('shell.myVideos.count', { count: project.video_count })}</Tag>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </ScrollPane>
        )}
      </section>
    </>
  );
}
