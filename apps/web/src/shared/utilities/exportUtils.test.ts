import { describe, expect, it } from 'vite-plus/test';
import { Card } from 'shared/types';
import { buildStudysetJSON } from './exportUtils';
import { processImportedCards } from './importUtils';

const cards: Card[] = [
    {
        term: 'bonjour',
        definition: 'hello',
        cardUUID: 'card-1',
        categories: ['greetings', 'french'],
        files: [],
        notes: [{ text: 'Used before evening', noteUUID: 'note-1' }],
        important: true,
        backgroundColor: '#112233',
        textColor: '#ffffff',
    },
    {
        term: 'merci',
        definition: 'thank you',
        cardUUID: 'card-2',
        categories: [],
        files: [],
        notes: [],
        important: false,
    },
];

const metadata = {
    title: 'French',
    description: 'Basics',
    label: 'language',
    downloadedOn: '12/18/2026 10:00:00 AM',
};

describe('buildStudysetJSON', () => {
    it('round-trips every card field but the IDs through the importer', () => {
        const json = buildStudysetJSON(cards, { includeNotes: true, metadata });
        const { cards: imported, error } = processImportedCards(json);

        expect(error).toBeNull();
        expect(imported).toHaveLength(2);
        imported.forEach((card, index) => {
            const source = cards[index] as Card;
            expect(card).toEqual({
                ...source,
                cardUUID: expect.any(String),
                notes: source.notes.map((note) => ({
                    ...note,
                    noteUUID: expect.any(String),
                })),
            });
            expect(card.cardUUID).not.toBe(source.cardUUID);
            expect(card.notes.map((note) => note.noteUUID)).not.toContain(
                'note-1'
            );
        });
    });

    it('keys cards by position and writes the metadata', () => {
        const file = JSON.parse(
            buildStudysetJSON(cards, { includeNotes: false, metadata })
        );
        expect(Object.keys(file.cards)).toEqual(['Card 1', 'Card 2']);
        expect(file.metadata).toEqual(metadata);
    });

    it('leaves out notes and metadata that were not asked for', () => {
        const file = JSON.parse(
            buildStudysetJSON(cards, { includeNotes: false })
        );
        expect(Object.keys(file)).toEqual(['cards']);
        expect(file.cards['Card 1']).not.toHaveProperty('notes');
    });

    it('leaves images and the source cardUUID out of the file', () => {
        const file = JSON.parse(
            buildStudysetJSON(cards, { includeNotes: true })
        );
        expect(file.cards['Card 1']).not.toHaveProperty('files');
        expect(file.cards['Card 1']).not.toHaveProperty('cardUUID');
    });
});
