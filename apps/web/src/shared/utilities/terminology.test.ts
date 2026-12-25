import { expect, it } from 'vite-plus/test';
import type { Studyset } from 'shared/types';
import { getTerminology } from './terminology';

it.each([
    ['Term/Definition', '', ['Term', 'Definition']],
    ['Question/Answer', 'Front/Back', ['Question', 'Answer']],
    ['Custom', 'Front / Back', ['Front', 'Back']],
    ['Custom', 'Front', ['Front', 'Definition']],
    ['Custom', '', ['Term', 'Definition']],
])(
    'reads %s with custom names "%s"',
    (terminology, customTerminology, names) => {
        const metadata = { terminology, customTerminology };
        expect(getTerminology({ metadata } as unknown as Studyset)).toEqual(
            names
        );
    }
);

it('falls back when a set has no settings', () => {
    expect(getTerminology({})).toEqual(['Term', 'Definition']);
});
