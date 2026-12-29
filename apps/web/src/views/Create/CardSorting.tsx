import {
    closestCenter,
    DndContext,
    type DragEndEvent,
    KeyboardSensor,
    PointerSensor,
    useSensor,
    useSensors,
} from '@dnd-kit/core';
import {
    SortableContext,
    sortableKeyboardCoordinates,
    useSortable,
    verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { memo, useLayoutEffect } from 'react';

// The id of dnd-kit's hidden instructions.
const DRAG_HINT_ID = 'card-drag-hint';

/** What useSortable would put on a handle. aria-pressed is set below. */
export const HANDLE_ATTRIBUTES = {
    role: 'button',
    tabIndex: 0,
    'aria-disabled': false,
    'aria-roledescription': 'sortable',
    'aria-describedby': DRAG_HINT_ID,
};

/**
 * Where the handles' tooltips go. In <body>, a tooltip that closes makes
 * dnd-kit measure the dragged card again, and after a scroll it then draws the
 * card in the wrong place until the pointer moves.
 */
const TOOLTIPS_ID = 'card-drag-tooltips';
export const HANDLE_POPPER_PROPS = {
    container: () => document.getElementById(TOOLTIPS_ID),
};

// dnd-kit compares sensor options by identity, and a new object re-renders
// every sortable card.
const KEYBOARD_OPTIONS = { coordinateGetter: sortableKeyboardCoordinates };

/** What a card in the editor shares with its sorting. */
export type SortSlot = {
    /** The card's outermost element: the one measured and moved. */
    card: HTMLElement | null;
    handle: HTMLElement | null;
    /** The card's position now. Kept here so a change renders nothing. */
    at: number;
    listeners?: ReturnType<typeof useSortable>['listeners'];
};
export type SortSlots = Map<string, SortSlot>;

/** Moves one card. Sets its styles directly, so the card doesn't render. */
const SortableCard = memo(function SortableCard({
    id,
    slot,
}: {
    id: string;
    slot: SortSlot;
}) {
    const {
        listeners,
        setNodeRef,
        setActivatorNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({ id });

    useLayoutEffect(() => {
        setNodeRef(slot.card);
        setActivatorNodeRef(slot.handle);
        return () => {
            setNodeRef(null);
            setActivatorNodeRef(null);
        };
    }, [slot, setNodeRef, setActivatorNodeRef]);

    useLayoutEffect(() => {
        slot.listeners = listeners;
    }, [slot, listeners]);

    const moved = CSS.Transform.toString(transform) ?? '';
    useLayoutEffect(() => {
        if (!slot.card) return;
        slot.card.style.transform = moved;
        slot.card.style.transition = transition ?? '';
    }, [slot, moved, transition]);

    useLayoutEffect(() => {
        if (!isDragging) return;
        const { card, handle } = slot;
        card?.setAttribute('data-dragging', '');
        handle?.setAttribute('aria-pressed', 'true');
        return () => {
            card?.removeAttribute('data-dragging');
            handle?.removeAttribute('aria-pressed');
        };
    }, [slot, isDragging]);

    return null;
});

type Props = {
    /** Each card's UUID, in order. */
    ids: string[];
    /** Each card's React key, in the same order. */
    keys: string[];
    /** The keys of the cards on the page: the rest have nothing to move yet. */
    shown: Set<string>;
    slots: SortSlots;
    onDragEnd: (event: DragEndEvent) => void;
};

/**
 * Drag and drop for the editor's cards. It sits next to the cards, not around
 * them: a drag changes dnd-kit's contexts, and React would then search every
 * card below them for users, which takes a second on a large set (#618).
 */
const CardSorting = ({ ids, keys, shown, slots, onDragEnd }: Props) => {
    const sensors = useSensors(
        useSensor(PointerSensor),
        useSensor(KeyboardSensor, KEYBOARD_OPTIONS)
    );
    return (
        <>
            <div
                id={TOOLTIPS_ID}
                style={{ position: 'absolute', left: 0, right: 0 }}
            />
            <DndContext
                id={DRAG_HINT_ID}
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={onDragEnd}
            >
                <SortableContext
                    items={ids}
                    strategy={verticalListSortingStrategy}
                >
                    {keys.map((key, i) => {
                        const slot = slots.get(key);
                        return (
                            slot &&
                            shown.has(key) && (
                                <SortableCard
                                    key={key}
                                    id={ids[i]!}
                                    slot={slot}
                                />
                            )
                        );
                    })}
                </SortableContext>
            </DndContext>
        </>
    );
};

export default memo(CardSorting);
