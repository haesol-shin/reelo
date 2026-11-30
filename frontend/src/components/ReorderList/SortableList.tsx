import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  horizontalListSortingStrategy,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { GripVertical } from 'lucide-react';
import { forwardRef, useContext, useRef, type ComponentPropsWithoutRef, type ComponentPropsWithRef, type CSSProperties, type ReactNode } from 'react';

import { cn } from '@/shared/lib/utils';

import './ReorderList.css';
import { ReorderMessagesContext } from './reorder-messages';

export function SortableList({
  ids,
  onMove,
  horizontal = false,
  children,
}: {
  ids: string[];
  onMove: (id: string, index: number) => void;
  horizontal?: boolean;
  children: ReactNode;
}) {
  const keyboardTarget = useRef<string>();
  const messages = useContext(ReorderMessagesContext);
  const place = (id: string | number) => [ids.indexOf(String(id)) + 1, ids.length] as const;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      scrollBehavior: 'instant',
      coordinateGetter(event, { active, context, currentCoordinates }) {
        const previous = horizontal ? 'ArrowLeft' : 'ArrowUp';
        const next = horizontal ? 'ArrowRight' : 'ArrowDown';
        if (event.code !== previous && event.code !== next) return undefined;
        event.preventDefault();
        if (typeof active !== 'string') return undefined;
        const index = ids.indexOf(keyboardTarget.current ?? active);
        const target = index === -1 ? undefined : ids[index + (event.code === next ? 1 : -1)];
        if (target === undefined) return undefined;
        // The logical drop index must not depend on when the browser repaints
        // after scrolling or when the neighbouring rows finish transitioning.
        keyboardTarget.current = target;
        const rect = context.droppableRects.get(target);
        return rect === undefined ? currentCoordinates : { x: rect.left, y: rect.top };
      },
    }),
  );

  return (
    <DndContext
      sensors={sensors}
      accessibility={messages === undefined ? undefined : {
        screenReaderInstructions: { draggable: messages.instructions },
        announcements: {
          onDragStart: ({ active }) => messages.pickedUp(...place(active.id)),
          onDragOver: ({ over }) => over === null ? undefined : messages.movedTo(...place(over.id)),
          onDragEnd: ({ over }) => over === null ? messages.cancelled : messages.droppedAt(...place(over.id)),
          onDragCancel: () => messages.cancelled,
        },
      }}
      collisionDetection={(args) => {
        if (args.pointerCoordinates !== null) return pointerWithin(args);
        return keyboardTarget.current === undefined ? closestCenter(args) : [{ id: keyboardTarget.current }];
      }}
      onDragCancel={() => { keyboardTarget.current = undefined; }}
      onDragEnd={({ active, over, activatorEvent }) => {
        const target = activatorEvent instanceof KeyboardEvent ? keyboardTarget.current : over?.id;
        keyboardTarget.current = undefined;
        if (target === undefined || active.id === target || typeof active.id !== 'string') return;
        const index = typeof target === 'string' ? ids.indexOf(target) : -1;
        if (index !== -1 && ids.includes(active.id)) onMove(active.id, index);
      }}
    >
      <SortableContext items={ids} strategy={horizontal ? horizontalListSortingStrategy : verticalListSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  );
}

export function SortableItem({
  id,
  disabled = false,
  children,
}: {
  id: string;
  disabled?: boolean;
  children: (item: {
    setNodeRef: (node: HTMLElement | null) => void;
    style: CSSProperties;
    dragging: boolean;
    grip: ComponentPropsWithRef<'button'>;
  }) => ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id, disabled });

  return children({
    setNodeRef,
    // Move the original element at its own size, without an overlay or scale.
    style: {
      transform: transform === null ? undefined : `translate3d(${transform.x}px, ${transform.y}px, 0)`,
      transition,
      zIndex: isDragging ? 1 : undefined,
    },
    dragging: isDragging,
    grip: { ...attributes, ...listeners, disabled, ref: setActivatorNodeRef },
  });
}

export const ReorderGrip = forwardRef<HTMLButtonElement, ComponentPropsWithoutRef<'button'>>(
  function ReorderGrip({ className, ...props }, ref) {
    return (
      <button {...props} ref={ref} type="button" className={cn('reorder-row__grip hit-area focus-ring', className)}>
        <GripVertical aria-hidden="true" />
      </button>
    );
  },
);
