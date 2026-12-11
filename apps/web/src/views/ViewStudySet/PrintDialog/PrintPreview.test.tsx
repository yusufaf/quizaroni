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
