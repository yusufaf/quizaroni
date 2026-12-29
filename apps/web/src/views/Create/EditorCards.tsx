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

const newSlot = (): SortSlot => ({ card: null, handle: null, at: -1 });

/** The editor's cards. An edit renders the card it changes, and no other. */
const EditorCards = ({
    cards,
    duplicateHints,
    onDragEnd,
    ...shared
}: Props) => {
    // The same arrays while the order is the same, so that typing doesn't
    // render the sorting.
    const idList = cards.map((card) => card.cardUUID).join();
    const ids = useMemo(() => cards.map((card) => card.cardUUID), [idList]);
    const keys = useMemo(() => cardKeys(cards), [idList]);

    const slots = useRef<SortSlots>(new Map()).current;
    for (const key of keys) if (!slots.has(key)) slots.set(key, newSlot());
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
        <CardList>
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
