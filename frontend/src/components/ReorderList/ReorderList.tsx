import { ChevronDown, ChevronUp } from 'lucide-react';

import { cn } from '@/shared/lib/utils';

import { statesOf, type ForceState } from '../force-state';
import { LabelBox } from '../LabelBox';
import { ReorderGrip, SortableItem, SortableList } from './SortableList';

export { ReorderMessagesContext, type ReorderMessages } from './reorder-messages';
export { ReorderGrip, SortableItem, SortableList };

export type ReorderItem = {
  id: string;
  label: string;
};

export type ReorderListProps = {
  /** The accessible name of the list. */
  label: string;
  items: readonly ReorderItem[];
  /** Accessible names of the visual-only controls; each gets the row label. */
  labels: {
    grip: (item: string) => string;
    up: (item: string) => string;
    down: (item: string) => string;
  };
  onReorder?: (items: readonly ReorderItem[]) => void;
  /** Forces a row state for the gallery. */
  forceState?: ForceState;
  /** Shows that forced state on one row only. */
  forceItem?: string;
  className?: string;
};

/**
 * A list whose rows move by a grip drag or by the up and down controls. The
 * row keeps 44 height. The grip is 32 wide and the move controls are 36; the
 * shared transparent ring fills each to 44 and the 12 gaps keep the rings from
 * touching.
 */
export function ReorderList({
  label,
  items,
  labels,
  onReorder,
  forceState,
  forceItem,
  className,
}: ReorderListProps) {
  const forced = statesOf(forceState);
  const forcedAttr = forced.length > 0 ? forced.join(' ') : undefined;

  const move = (from: number, to: number) => {
    if (onReorder === undefined || from < 0 || to < 0 || to >= items.length || from === to) return;
    const next = [...items];
    next.splice(to, 0, next.splice(from, 1)[0]!);
    onReorder(next);
  };

  return (
    <SortableList ids={items.map((item) => item.id)} onMove={(id, index) => move(items.findIndex((item) => item.id === id), index)}>
      <ul className={cn('reorder-list', className)} aria-label={label}>
        {items.map((item, index) => (
          <SortableItem key={item.id} id={item.id}>
            {({ setNodeRef, style, dragging, grip }) => (
              <li
                ref={setNodeRef}
                style={style}
                className="reorder-row"
                data-row-state={dragging ? 'dragging' : undefined}
                data-force-state={
                  forceItem === undefined || forceItem === item.id ? forcedAttr : undefined
                }
              >
                <ReorderGrip
                  {...grip}
                  aria-label={labels.grip(item.label)}
                  data-force-state={
                    forceItem === undefined || forceItem === item.id ? forcedAttr : undefined
                  }
                />
                <span className="reorder-row__label">
                  <LabelBox>{item.label}</LabelBox>
                </span>
                <span className="reorder-row__moves">
                  <button
                    type="button"
                    className="reorder-row__move hit-area focus-ring"
                    aria-label={labels.up(item.label)}
                    disabled={index === 0}
                    onClick={() => move(index, index - 1)}
                  >
                    <ChevronUp aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="reorder-row__move hit-area focus-ring"
                    aria-label={labels.down(item.label)}
                    disabled={index === items.length - 1}
                    onClick={() => move(index, index + 1)}
                  >
                    <ChevronDown aria-hidden="true" />
                  </button>
                </span>
              </li>
            )}
          </SortableItem>
        ))}
      </ul>
    </SortableList>
  );
}
