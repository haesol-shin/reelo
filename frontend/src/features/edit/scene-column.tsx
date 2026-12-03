import { Plus, Trash2 } from 'lucide-react';
import { useContext } from 'react';

import { Card } from '@/components/Card/Card';
import { IconButton } from '@/components/IconButton/IconButton';
import { ReorderGrip, ReorderMessagesContext, SortableItem, SortableList } from '@/components/ReorderList/ReorderList';
import { ScrollPane } from '@/components/ScrollPane/ScrollPane';
import { useLocale } from '@/shared/lib/i18n/locale';

import { artifactUrl } from './api';
import type { EditValue } from './edit-context';
import { estimatedSeconds, stillPicture, type Scene } from './model';

function SceneCard({
  scene,
  index,
  edit,
  compact,
}: {
  scene: Scene;
  index: number;
  edit: EditValue;
  compact: boolean;
}) {
  const { t } = useLocale();
  const selected = scene.id === edit.selectedId;
  const number = index + 1;
  const picture = stillPicture(edit.build, scene.id);
  // A redraw of changed scenes marks only those; a full still build marks every scene.
  const redrawing = edit.redrawingIds.includes(scene.id);
  const busy = edit.redrawingIds.length > 0 ? redrawing : edit.phase === 'stills';
  const media =
    picture === null ? undefined : (
      <img
        data-slot="scene-still"
        data-state={edit.build?.scenes[scene.id]?.still.state}
        src={artifactUrl(picture.id)}
        alt=""
        className="h-full w-full object-cover"
        draggable={false}
      />
    );

  return (
    <SortableItem id={scene.id} disabled={edit.scenes.length < 2}>
      {({ setNodeRef, style, dragging, grip }) => (
        <div
          ref={setNodeRef}
          style={style}
          data-row-state={dragging ? 'dragging' : undefined}
          data-slot="scene-card"
          data-scene-id={scene.id}
          className="relative isolate shrink-0 self-start"
        >
          <Card
            variant="scene"
            label={scene.beat_label}
            media={media}
            number={number}
            duration={t('edit.scene.estimated', { seconds: estimatedSeconds(scene) })}
            selected={selected}
            busy={busy}
            busyLabel={t(redrawing ? 'edit.scene.redrawing' : 'edit.scene.busy')}
            onClick={() => edit.selectScene(scene.id)}
            className={compact ? 'w-24' : 'edit-scene-card'}
          />
          <ReorderGrip
            {...grip}
            aria-label={t('edit.scene.grip', { number })}
            data-slot="edit-scene-grip"
            className="absolute top-0 right-0"
          />
          {edit.unseen.includes(scene.id) ? (
            <span
              data-slot="scene-unseen"
              aria-hidden="true"
              className="absolute top-3 left-10 size-[10px] rounded-[var(--radius-pill)] bg-[var(--emphasis)]"
            />
          ) : null}
          <IconButton
            size="24"
            label={t('edit.scene.deleteLabel', { number })}
            onClick={() => edit.requestDelete(scene.id)}
            className="scene-delete"
          >
            <Trash2 aria-hidden size={14} />
          </IconButton>
          {/* This mark follows the selection even when none of the pictures are ready. */}
          {selected ? (
            <span
              aria-hidden="true"
              data-slot="scene-selected"
              className="edit-scene-selection pointer-events-none absolute inset-0 rounded-[var(--radius-content)] p-1"
            />
          ) : null}
        </div>
      )}
    </SortableItem>
  );
}

// The cards keep the rail's canon inset on the left; the jump control and the add button
// take the cards' own width, so all three share one center line.
const RAIL_INSET = '-ml-1 mr-6';

export function SceneColumn({ edit }: { edit: EditValue }) {
  const { t } = useLocale();
  return (
    <aside
      data-slot="scene-column"
      className="edit-scene-column hidden shrink-0 flex-col gap-3 rounded-l-[var(--radius-column)] bg-[var(--surface-muted)] pt-[var(--layout-gutter)] pr-0 pb-5 pl-[var(--layout-gutter)] md:flex"
    >
      <h2 className="edit-column-title">
        <span>{t('edit.scene.list')}</span>
      </h2>
      <ScrollPane label={t('edit.scene.list')} jumpLabel={t('shell.scroll.jump')} className={`scroll-pane--focus-room min-h-0 flex-1 ${RAIL_INSET}`}>
        <SortableList ids={edit.scenes.map((scene) => scene.id)} onMove={edit.requestReorderTo}>
          <div className="flex flex-col gap-2">
            {edit.scenes.length === 0 ? (
              <p className="text-[15px] text-[var(--text-muted)]">{t('edit.scene.empty')}</p>
            ) : (
              edit.scenes.map((scene, index) => (
                <SceneCard key={scene.id} scene={scene} index={index} edit={edit} compact={false} />
              ))
            )}
          </div>
        </SortableList>
      </ScrollPane>
      <div className={`flex justify-center ${RAIL_INSET}`}>
        <IconButton label={t('edit.scene.add')} onClick={edit.requestAdd}>
          <Plus aria-hidden size={20} />
        </IconButton>
      </div>
    </aside>
  );
}

export function SceneStrip({ edit }: { edit: EditValue }) {
  const { t } = useLocale();
  const messages = useContext(ReorderMessagesContext);
  return (
    <ReorderMessagesContext.Provider value={messages && {
      ...messages, instructions: t('shell.reorder.horizontalInstructions'),
    }}>
      <SortableList ids={edit.scenes.map((scene) => scene.id)} onMove={edit.requestReorderTo} horizontal>
        <div
          data-slot="scene-strip"
          aria-label={t('edit.scene.list')}
          className="flex w-full shrink-0 items-center gap-2 overflow-x-auto p-2 md:hidden"
        >
          {edit.scenes.length === 0 ? (
            <p className="shrink-0 px-1 text-[15px] text-[var(--text-muted)]">{t('edit.scene.empty')}</p>
          ) : (
            edit.scenes.map((scene, index) => (
              <div key={scene.id} className="shrink-0">
                <SceneCard scene={scene} index={index} edit={edit} compact />
              </div>
            ))
          )}
          <IconButton label={t('edit.scene.add')} onClick={edit.requestAdd} className="shrink-0">
            <Plus aria-hidden size={20} />
          </IconButton>
        </div>
      </SortableList>
    </ReorderMessagesContext.Provider>
  );
}
