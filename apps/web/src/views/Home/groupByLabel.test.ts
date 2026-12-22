import { describe, expect, it } from 'vite-plus/test';
import type { Studyset } from 'shared/types';
import { folderFromParams, folderHref, groupByLabel } from './groupByLabel';

const set = (studysetUUID: string, labels?: string[]) =>
    ({ studysetUUID, labels }) as Studyset;

const shape = (sets: Studyset[], profileLabels: string[] = []) => {
    const { folders, unlabeled } = groupByLabel(sets, profileLabels, 'en');
    return {
        folders: folders.map(({ label, studysets }) => [
            label,
            studysets.map((s) => s.studysetUUID),
        ]),
        unlabeled: unlabeled.map((s) => s.studysetUUID),
    };
};

describe('groupByLabel', () => {
    it('puts a set in the folder of each of its labels', () => {
        expect(
            shape([set('a', ['Bio', 'Exam']), set('b', ['Bio'])])
        ).toEqual({
            folders: [
                ['Bio', ['a', 'b']],
                ['Exam', ['a']],
            ],
            unlabeled: [],
        });
    });

    it('collects sets without labels', () => {
        expect(shape([set('a', []), set('b'), set('c', ['Bio'])])).toEqual({
            folders: [['Bio', ['c']]],
            unlabeled: ['a', 'b'],
        });
    });

    it('keeps labels that only the profile or only a set has', () => {
        expect(shape([set('a', ['Typed'])], ['Unused'])).toEqual({
            folders: [
                ['Typed', ['a']],
                ['Unused', []],
            ],
            unlabeled: [],
        });
    });

    it('trims labels, and lists a set once per folder', () => {
        expect(shape([set('a', ['Bio', 'Bio ', 'Bio'])], [' Bio'])).toEqual({
            folders: [['Bio', ['a']]],
            unlabeled: [],
        });
    });

    it('treats a set with only blank labels as unlabeled', () => {
        expect(shape([set('a', [' ', ''])], ['  '])).toEqual({
            folders: [],
            unlabeled: ['a'],
        });
    });

    it('keeps a label called Unlabeled apart from the unlabeled sets', () => {
        expect(shape([set('a', ['Unlabeled']), set('b', [])])).toEqual({
            folders: [['Unlabeled', ['a']]],
            unlabeled: ['b'],
        });
    });

    it('sorts folders by name and keeps the order of the sets', () => {
        const { folders } = shape(
            [set('b', ['zoo', 'Éclair']), set('a', ['zoo', 'Week 10'])],
            ['Week 2', 'apple']
        );
        expect(folders).toEqual([
            ['apple', []],
            ['Éclair', ['b']],
            ['Week 2', []],
            ['Week 10', ['a']],
            ['zoo', ['b', 'a']],
        ]);
    });
});

describe('folder URLs', () => {
    it.each(['Bio', 'A & B?', 'Unlabeled', '100%', null])(
        'round-trips %s',
        (label) => {
            const { search } = new URL(folderHref(label), 'https://h');
            expect(folderFromParams(new URLSearchParams(search))).toEqual({
                label,
            });
        }
    );

    it.each([
        ['', null],
        ['unlabeled=0', null],
        ['label=', { label: '' }],
        ['label=+Bio+', { label: 'Bio' }],
        ['label=Bio&unlabeled=1', { label: 'Bio' }],
    ])('reads "%s"', (search, expected) => {
        expect(folderFromParams(new URLSearchParams(search))).toEqual(expected);
    });
});
