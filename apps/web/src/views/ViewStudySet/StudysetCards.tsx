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
    verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { memo, useDeferredValue, useMemo } from 'react';
import { VIEWSET_LAYOUTS } from 'shared/constants';
import type { Card } from 'shared/types';
import useGradualKeys from 'hooks/useGradualKeys';
import { cardKeys } from 'shared/utilities/cardKeys';
import { ViewCardsGridContainer } from './styles';
import type { CardDisplay } from './useCardDisplay';
import { moveCard, type SaveCards } from './useSaveCards';
import ViewStudySetCard from './ViewStudySetCard';
import ViewStudySetCardGrid from './ViewStudySetCardGrid';

// dnd-kit compares sensor options by identity, and a new object re-renders
// every sortable card.
const KEYBOARD_OPTIONS = { coordinateGetter: sortableKeyboardCoordinates };

const NO_KEYS: string[] = [];

type Props = {
    /** The cards that match the tab and the search, in the chosen order. */
    cards: Card[];
    /** Each card's place in the whole set. */
    positions: Map<Card, number>;
    viewMode: string;
    display: CardDisplay;
    aiAllowed: boolean;
    saveCards: SaveCards;
};

const StudysetCards = ({
    cards,
    positions,
    viewMode,
    display,
    aiAllowed,
    saveCards,
}: Props) => {
    const sensors = useSensors(
        useSensor(PointerSensor),
        useSensor(KeyboardSensor, KEYBOARD_OPTIONS)
    );
    const keys = useMemo(() => cardKeys(cards), [cards]);
    // The same array while the order is the same: a new one re-renders every
    // sortable card.
    const idList = cards.map((card) => card.cardUUID).join();
    const ids = useMemo(() => cards.map((card) => card.cardUUID), [idList]);
    // The AI status can arrive after the cards. Every card then gets a button,
    // so add those in steps too. Deferred, so that taking them away is split up
    // as well.
    const showExplain = useDeferredValue(aiAllowed);
    const shown = useGradualKeys(keys);
    const explained = useGradualKeys(showExplain ? keys : NO_KEYS);

    const handleDragEnd = ({ active, over }: DragEndEvent) => {
        if (over && active.id !== over.id) {
            saveCards(moveCard(String(active.id), String(over.id)));
        }
    };

    if (viewMode === VIEWSET_LAYOUTS.GRID) {
        return (
            <ViewCardsGridContainer>
                {cards.map(
                    (card, i) =>
                        shown.has(keys[i]!) && (
                            <ViewStudySetCardGrid
                                key={keys[i]}
                                card={card}
                                display={display}
                                saveCards={saveCards}
                            />
                        )
                )}
            </ViewCardsGridContainer>
        );
    }

    return (
        <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
        >
            <SortableContext items={ids} strategy={verticalListSortingStrategy}>
                {cards.map(
                    (card, i) =>
                        shown.has(keys[i]!) && (
                            <ViewStudySetCard
                                key={keys[i]}
                                card={card}
                                index={positions.get(card) ?? i}
                                display={display}
                                aiAllowed={explained.has(keys[i]!)}
                                saveCards={saveCards}
                            />
                        )
                )}
            </SortableContext>
        </DndContext>
    );
};

export default memo(StudysetCards);
