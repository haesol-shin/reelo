import { useEffect, useId, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';

import { Button } from '@/components/Button/Button';
import { ConfirmDialog } from '@/components/ConfirmDialog/ConfirmDialog';
import { Dialog, DialogClose } from '@/components/Dialog/Dialog';
import { EmptyState } from '@/components/EmptyState/EmptyState';
import { IconButton } from '@/components/IconButton/IconButton';
import { MenuButton } from '@/components/MenuButton/MenuButton';
import { Notice } from '@/components/Notice/Notice';
import { ScrollPane } from '@/components/ScrollPane/ScrollPane';
import { Tag } from '@/components/Tag/Tag';
import { TextField } from '@/components/TextField/TextField';
import {
  deleteProject,
  listProjects,
  messageKeyOf,
  renameProject,
  type ProjectSummary,
} from '@/shared/api/client';
import { useLocale } from '@/shared/lib/i18n/locale';

import { editedDate } from './saved-project';
import '@/components/MenuButton/MenuButton.css';
import '@/components/SettingsRow/SettingsRow.css';
import './my-videos-panel.css';

type Projects = { state: 'loading' } | { state: 'error' } | { state: 'ready'; items: ProjectSummary[] };

type Action = { kind: 'rename' | 'delete'; project: ProjectSummary };

function RenameDialog({ project, onClose, onRenamed }: {
  project: ProjectSummary;
  onClose: () => void;
  onRenamed: (title: string) => void;
}) {
  const { t } = useLocale();
  const formId = useId();
  const [title, setTitle] = useState(project.title);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const next = title.trim();
    if (next === '') {
      setErrorKey('shell.myVideos.renameEmpty');
      return;
    }
    if (next === project.title) {
      onClose();
      return;
    }
    setBusy(true);
    try {
      const renamed = await renameProject(project.id, next);
      onRenamed(renamed.title);
      onClose();
    } catch (error) {
      setErrorKey(`errors.${messageKeyOf(error)}`);
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      title={t('shell.myVideos.renameTitle')}
      actions={
        <>
          <DialogClose render={<Button variant="secondary">{t('shell.myVideos.cancel')}</Button>} />
          <Button type="submit" form={formId} disabled={busy}>{t('shell.myVideos.renameSave')}</Button>
        </>
      }
    >
      <form id={formId} onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <TextField
          label={t('shell.myVideos.renameLabel')}
          value={title}
          maxLength={80}
          autoComplete="off"
          error={errorKey === null ? undefined : t(errorKey)}
          onChange={(event) => { setTitle(event.target.value); setErrorKey(null); }}
        />
      </form>
    </Dialog>
  );
}

export function MyVideosPanel({ openProjectId = null, onClose, onNewVideo, onOpenProject }: {
  /** The project of the video on screen; deleting it leaves for the first screen. */
  openProjectId?: string | null;
  onClose: () => void;
  onNewVideo: () => void;
  onOpenProject: (id: string) => void;
}) {
  const { language, t } = useLocale();
  const [projects, setProjects] = useState<Projects>({ state: 'loading' });
  const [action, setAction] = useState<Action | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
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
      if (event.key === 'Escape' && !event.defaultPrevented && action === null) {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [onClose, action]);

  const edit = (id: string, change: (project: ProjectSummary) => ProjectSummary | null) =>
    setProjects((current) => current.state !== 'ready' ? current : {
      state: 'ready',
      items: current.items.flatMap((project) => {
        const next = project.id === id ? change(project) : project;
        return next === null ? [] : [next];
      }),
    });

  const remove = async (project: ProjectSummary) => {
    setErrorKey(null);
    try {
      await deleteProject(project.id);
    } catch (error) {
      setErrorKey(`errors.${messageKeyOf(error)}`);
      return;
    }
    edit(project.id, () => null);
    if (project.id === openProjectId) onNewVideo();
  };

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
        {errorKey === null ? null : <Notice tone="error" className="my-videos__notice">{t(errorKey)}</Notice>}
        {projects.state === 'loading' ? (
          <p className="my-videos__message" role="status">{t('shell.myVideos.loading')}</p>
        ) : projects.state === 'error' ? (
          <EmptyState className="my-videos__empty" tone="error" title={null}>{t('shell.myVideos.loadError')}</EmptyState>
        ) : projects.items.length === 0 ? (
          <EmptyState className="my-videos__empty" title={null}>{t('shell.myVideos.empty')}</EmptyState>
        ) : (
          <ScrollPane label={t('shell.myVideos.projects')} jumpLabel={t('shell.scroll.jump')} className="scroll-pane--focus-room">
            <ul className="my-videos__rows">
              {projects.items.map((project) => (
                <li key={project.id} className="my-videos__item">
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
                  <MenuButton
                    className="my-videos__actions-menu"
                    label={t('shell.myVideos.actionsMenu')}
                    trigger={
                      <IconButton size="compact" label={t('shell.myVideos.actions', { title: project.title })}>
                        <MoreHorizontal aria-hidden size={20} />
                      </IconButton>
                    }
                    items={[
                      { value: 'rename', label: t('shell.myVideos.rename') },
                      { value: 'delete', label: t('shell.myVideos.delete') },
                    ]}
                    onSelect={(kind) => setAction({ kind: kind === 'rename' ? 'rename' : 'delete', project })}
                  />
                </li>
              ))}
            </ul>
          </ScrollPane>
        )}
      </section>
      {action?.kind === 'rename' ? (
        <RenameDialog
          key={action.project.id}
          project={action.project}
          onClose={() => setAction(null)}
          onRenamed={(renamed) => edit(action.project.id, (project) => ({ ...project, title: renamed }))}
        />
      ) : null}
      {action?.kind === 'delete' ? (
        <ConfirmDialog
          open
          title={t('shell.myVideos.deleteTitle', { title: action.project.title })}
          confirmLabel={t('shell.myVideos.delete')}
          cancelLabel={t('shell.myVideos.cancel')}
          onOpenChange={(open) => { if (!open) setAction(null); }}
          onConfirm={() => void remove(action.project)}
        >
          {t('shell.myVideos.deleteBody')}
        </ConfirmDialog>
      ) : null}
    </>
  );
}
