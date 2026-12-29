import type { DragEndEvent } from '@dnd-kit/core';
import { styled } from '@mui/system';
import {
    type ComponentProps,
    memo,
    useDeferredValue,
    useLayoutEffect,
    useMemo,
    useRef,
} from 'react';
import useGradualKeys from 'hooks/useGradualKeys';
import type { Card } from 'shared/types';
import { cardKeys } from 'shared/utilities/cardKeys';
import type { EditorDuplicate } from 'shared/utilities/duplicateCards';
import { useImageSearchEnabled } from 'state/api/imagesAPI';
import { useHeightsAtWidth } from './cardHeights';
import CardSorting, { type SortSlot, type SortSlots } from './CardSorting';
import NewCardInput from './NewCardInput/NewCardInput';

const CardList = styled('div')({
    display: 'flex',
    flexDirection: 'column',
    gap: '2rem',
});

type PerCard =
    | 'card'
    | 'duplicateKind'
    | 'duplicateOfNumber'
    | 'imageSearchEnabled'
    | 'index'
    | 'isLast'
    | 'slot';
// Everything in `shared` must be stable, or every card renders on every edit.
type Props = Omit<ComponentProps<typeof NewCardInput>, PerCard> & {
    cards: Card[];
    duplicateHints: Map<string, EditorDuplicate>;
    onDragEnd: (event: DragEndEvent) => void;
};

const NO_KEYS: string[] = [];

// With more changed cards than this, the render has to be split up.
const MANY = 80;
const manyChanged = (before: Card[], after: Card[]): boolean => {
    if (before === after) return false;
    const old = new Set(before);
    return after.filter((card) => !old.has(card)).length > MANY;
};

const newSlot = (): SortSlot => ({ card: null, handle: null, at: -1 });

/** The editor's cards. An edit renders the card it changes, and no other. */
const EditorCards = ({
    cards: latest,
    duplicateHints,
    onDragEnd,
    ...shared
}: Props) => {
    // Swapping every card renders them all, so show the old cards until the new
    // ones are ready in the background. Only the list waits: a save or an undo
    // already gets the new cards.
    const deferred = useDeferredValue(latest);
    const waiting = manyChanged(deferred, latest);
    const cards = waiting ? deferred : latest;

    // The same arrays while the order is the same, so that typing doesn't
    // render the sorting.
    const idList = cards.map((card) => card.cardUUID).join();
    const ids = useMemo(() => cards.map((card) => card.cardUUID), [idList]);
    const keys = useMemo(() => cardKeys(cards), [idList]);

    const slots = useRef<SortSlots>(new Map()).current;
    for (const key of keys) if (!slots.has(key)) slots.set(key, newSlot());
    const list = useRef<HTMLDivElement>(null);
    useHeightsAtWidth(list, slots);
    useLayoutEffect(() => {
        keys.forEach((key, i) => {
            slots.get(key)!.at = i;
        });
    }, [keys, slots]);

    // Deferred: a card added at the top renumbers all the others.
    const positions = useMemo(
        () => new Map(keys.map((key, i) => [key, i])),
        [keys]
    );
    const numbers = useDeferredValue(positions);
    const shown = useGradualKeys(keys);
    // The status can arrive after the cards. Every card then gets a menu, so
    // add those in steps too.
    const canSearch = useDeferredValue(useImageSearchEnabled());
    const searchable = useGradualKeys(canSearch ? keys : NO_KEYS);

    return (
        // Typing into an old card would overwrite the new one, so the list can't
        // be used while it waits. React 18 only knows inert as an attribute.
        <CardList
            ref={list}
            aria-busy={waiting || undefined}
            {...(waiting && { inert: '' })}
        >
            {cards.map((card, i) => {
                const key = keys[i]!;
                if (!shown.has(key)) return null;
                const hint = duplicateHints.get(card.cardUUID);
                const match = hint && numbers.get(hint.matchUUID);
                const hasHint = hint !== undefined && match !== undefined;
                return (
                    <NewCardInput
                        {...shared}
                        key={key}
                        card={card}
                        duplicateKind={hasHint ? hint.kind : undefined}
                        duplicateOfNumber={hasHint ? match + 1 : undefined}
                        imageSearchEnabled={searchable.has(key)}
                        // A new card has no deferred number yet.
                        index={numbers.get(key) ?? i}
                        isLast={i === cards.length - 1}
                        slot={slots.get(key)!}
                    />
                );
            })}
            <CardSorting
                ids={ids}
                keys={keys}
                shown={shown}
                slots={slots}
                onDragEnd={onDragEnd}
            />
        </CardList>
    );
};

export default memo(EditorCards);
