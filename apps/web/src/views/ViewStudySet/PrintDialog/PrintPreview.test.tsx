// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vite-plus/test';
import { render, screen } from '@testing-library/react';
import { PRINT_LAYOUTS } from 'shared/constants';
import PrintPreview from './PrintPreview';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

const studyset = {
    title: 'Set',
    metadata: {},
    cards: [
        {
            cardUUID: 'a',
            term: 't one\nt two\nt three',
            definition: 'd one\nd two\nd three',
            categories: [],
            files: [],
            notes: [],
        },
    ],
} as any;

describe('PrintPreview (#413)', () => {
    it.each(Object.values(PRINT_LAYOUTS))(
        '%s keeps line breaks and wraps long words',
        (layout) => {
            render(
                <PrintPreview
                    studyset={studyset}
                    settings={{ layout } as any}
                />
            );
            for (const text of [/t one t two t three/, /d one d two d three/]) {
                const style = getComputedStyle(screen.getByText(text));
                expect(style.whiteSpace).toBe('pre-wrap');
                expect(style.overflowWrap).toBe('anywhere');
            }
        }
    );
});

describe('image credits', () => {
    const credited = {
        ...studyset,
        cards: [
            {
                ...studyset.cards[0],
                files: [
                    {
                        association: 'term',
                        key: 'set/a',
                        name: 'a.png',
                        signedURL: '/api/files/set/a',
                        size: 1,
                        credit: {
                            provider: 'wikimedia',
                            title: 'Cell',
                            author: 'Ada',
                            license: 'CC BY 4.0',
                            sourceUrl:
                                'https://commons.wikimedia.org/wiki/File:Cell.svg',
                        },
                    },
                ],
            },
        ],
    } as any;

    it.each([
        [PRINT_LAYOUTS.LIST, true, 1],
        [PRINT_LAYOUTS.FLASHCARD, true, 1],
        [PRINT_LAYOUTS.LIST, false, 0],
        [PRINT_LAYOUTS.GRID, true, 0],
    ])('%s with images %s lists %i', (layout, includeFiles, count) => {
        render(
            <PrintPreview
                studyset={credited}
                settings={{ layout, includeFiles } as any}
            />
        );
        expect(screen.queryAllByText(/Cell · Ada · CC BY 4.0/)).toHaveLength(
            count
        );
    });
});
