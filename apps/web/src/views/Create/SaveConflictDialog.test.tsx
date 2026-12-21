// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { EMPTY_CARD } from 'shared/constants';
import type { StudysetConflict } from 'shared/utilities/mergeStudyset';
import SaveConflictDialog from './SaveConflictDialog';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

const card = (changes = {}) => ({
    ...EMPTY_CARD,
    cardUUID: 'a',
    term: 'term',
    definition: 'definition',
    ...changes,
});
const cardConflict = (mine: object | null, theirs: object | null) =>
    ({
        kind: 'card',
        cardUUID: 'a',
        mine: mine && card(mine),
        theirs: theirs && card(theirs),
    }) as StudysetConflict;

const onKeep = vi.fn();
const onClose = vi.fn();
const open = (...conflicts: StudysetConflict[]) =>
    render(
        <SaveConflictDialog
            conflicts={conflicts}
            onKeep={onKeep}
            onClose={onClose}
        />
    );

afterEach(() => vi.clearAllMocks());

describe('SaveConflictDialog', () => {
    it('is named by its title and shows both versions of a card', () => {
        open(cardConflict({ term: 'my term' }, { term: 'their term' }));
        const dialog = screen.getByRole('dialog', {
            name: /create\.conflict\.title/,
        });
        expect(within(dialog).getByText('my term')).toBeTruthy();
        expect(within(dialog).getByText('their term')).toBeTruthy();
        expect(within(dialog).getAllByText('definition')).toHaveLength(2);
        expect(screen.queryByText('create.conflict.colorsDiffer')).toBeNull();
    });

    it('says which side deleted a card', () => {
        open(cardConflict(null, { term: 'their term' }));
        expect(screen.getByText('create.conflict.deleted')).toBeTruthy();
        expect(screen.getByText('their term')).toBeTruthy();
        expect(screen.queryByText('create.conflict.colorsDiffer')).toBeNull();
    });

    it.each([
        ['the same text', {}, { backgroundColor: 'red' }, 1],
        ['different text', { term: 'x' }, { textColor: 'red' }, 1],
        ['one of them reset', { textColor: '' }, { term: 'x' }, 0],
    ])('mentions differing colours with %s', (_name, mine, theirs, count) => {
        open(cardConflict(mine, theirs));
        expect(
            screen.queryAllByText('create.conflict.colorsDiffer')
        ).toHaveLength(count);
    });

    it('shows both titles', () => {
        open({ kind: 'field', field: 'title', mine: 'Mine', theirs: 'Theirs' });
        expect(screen.getByText('create.title')).toBeTruthy();
        expect(screen.getByText('Mine')).toBeTruthy();
        expect(screen.getByText('Theirs')).toBeTruthy();
    });

    it('lists the card order as one line, alone or with a card', () => {
        const { unmount } = open({ kind: 'order' });
        expect(screen.getAllByRole('listitem')).toHaveLength(1);
        expect(screen.queryByText('create.conflict.yours')).toBeNull();
        unmount();

        open(cardConflict({ term: 'x' }, {}), { kind: 'order' });
        expect(screen.getAllByRole('listitem')).toHaveLength(2);
        expect(screen.getByText('create.conflict.order')).toBeTruthy();
    });

    it('reports the choice', () => {
        open({ kind: 'order' });
        const click = (name: string) =>
            fireEvent.click(screen.getByRole('button', { name }));
        click('create.conflict.keepMine');
        click('create.conflict.keepTheirs');
        expect(onKeep.mock.calls).toEqual([['mine'], ['theirs']]);
        click('buttons.cancel');
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});
