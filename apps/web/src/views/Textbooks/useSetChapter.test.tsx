// @vitest-environment jsdom
import {
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import { renderHook } from '@testing-library/react';
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from 'i18n/locales/en/common.json';
import type { Studyset } from 'shared/types';
import { bookCredit } from '../../testing/textbookCredits';
import { testBook } from '../../testing/textbooks';
import { useNextChapter } from './useSetChapter';

const mocks = vi.hoisted(() => ({ enabled: true, useTextbook: vi.fn() }));
vi.mock('state/api/textbooksAPI', () => ({
    useTextbooksEnabled: () => mocks.enabled,
    useTextbook: mocks.useTextbook,
}));

const setWith = (extra: object) =>
    ({
        studysetUUID: 's',
        title: 'Renamed',
        cards: [{ term: 'Term 1a' }, { term: 'Term 1b' }],
        metadata: {},
        ...extra,
    }) as unknown as Studyset;
const madeFrom = (chapter: number) =>
    setWith({ metadata: { textbook: { slug: testBook.slug, chapter } } });
const nextOf = (set: Studyset | undefined) =>
    renderHook(() => useNextChapter(set)).result.current;

beforeAll(async () => {
    await i18next.use(initReactI18next).init({
        lng: 'en',
        resources: { en: { common: en } },
        defaultNS: 'common',
        interpolation: { escapeValue: false },
    });
});
beforeEach(() => {
    mocks.enabled = true;
    mocks.useTextbook.mockReset();
    mocks.useTextbook.mockImplementation(
        (slug: string, { enabled }: { enabled: boolean }) => ({
            data: enabled && slug === testBook.slug ? testBook : undefined,
        })
    );
});

describe('useNextChapter', () => {
    it('leads to the next chapter', () => {
        expect(nextOf(madeFrom(1))).toEqual({
            label: 'Next: 2. Newts',
            path: '/textbooks/pond-life-2e/2',
        });
    });

    it('leads back to the book after the last chapter', () => {
        expect(nextOf(madeFrom(3))).toEqual({
            label: 'Back to Pond Life 2e',
            path: '/textbooks/pond-life-2e',
        });
    });

    it('finds the book of an older set by its credit', () => {
        expect(nextOf(setWith({ credits: [testBook.credit] }))?.path).toBe(
            '/textbooks/pond-life-2e/2'
        );
    });

    it.each([
        ['has no book', setWith({})],
        [
            'has several books',
            setWith({ credits: [testBook.credit, bookCredit('shop-sums')] }),
        ],
        ['is not given', undefined],
    ])('asks for no book when the set %s', (_name, set) => {
        expect(nextOf(set)).toBeUndefined();
        expect(mocks.useTextbook).toHaveBeenLastCalledWith('', {
            enabled: false,
        });
    });

    it('stays out of the way when the server has textbooks off', () => {
        mocks.enabled = false;
        expect(nextOf(madeFrom(1))).toBeUndefined();
    });
});
