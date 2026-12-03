// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ClassRole } from '@quizaroni/shared-types';
import { MemoryRouter } from 'react-router-dom';
import ClassSets from './ClassSets';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const NOW = '2026-11-10T10:00:00.000Z';

const mocks = vi.hoisted(() => ({
    sets: [] as unknown[],
    overlays: [] as unknown[],
    remove: vi.fn(),
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: Record<string, unknown>) =>
            o ? `${k}:${JSON.stringify(o)}` : k,
    }),
}));

vi.mock('react-toastify', () => ({ toast: { error: vi.fn() } }));

vi.mock('state/api/classesAPI', () => ({
    useClassSets: () => ({
        data: mocks.sets,
        isPending: false,
        isError: false,
    }),
    useRemoveClassSet: () => ({ mutate: mocks.remove, isPending: false }),
}));

vi.mock('state/local/hooks/useClassStudyset', () => ({
    useClassSetOverlays: () => ({ data: mocks.overlays }),
}));

vi.mock('./AddClassSetsDialog', () => ({
    default: ({ open, existing }: { open: boolean; existing: Set<string> }) =>
        open ? <p>add-dialog:{[...existing].join(',')}</p> : null,
}));

const summary = (
    studysetUUID: string,
    title: string,
    ownedByViewer = false
) => ({
    studysetUUID,
    title,
    description: '',
    termCount: 3,
    username: 'mrs-k',
    updatedAt: NOW,
    addedAt: NOW,
    ownedByViewer,
});

beforeEach(() => {
    mocks.sets = [summary(A, 'Atoms'), summary(B, 'Bonds')];
    mocks.overlays = [];
    mocks.remove.mockClear();
});

const renderSets = (viewerRole: ClassRole) =>
    render(
        <MemoryRouter>
            <ClassSets classId="c1" viewerRole={viewerRole} />
        </MemoryRouter>
    );

describe('ClassSets', () => {
    it('lets a student open sets but not change the list', () => {
        renderSets('student');
        const link = screen.getByRole('link', { name: 'Atoms' });
        expect(link.getAttribute('href')).toBe(`/view/${A}`);
        expect(screen.queryByText('classes.sets.add')).toBeNull();
        expect(
            screen.queryByRole('button', { name: /classes.sets.remove/ })
        ).toBeNull();
    });

    it('pins the student’s favorites first and shows their labels', () => {
        mocks.overlays = [
            {
                userUUID: 'u',
                studysetUUID: B,
                favorited: true,
                labels: ['exam'],
                notes: {},
                updatedAt: 1,
            },
        ];
        renderSets('student');
        const titles = screen
            .getAllByRole('link')
            .map((link) => link.textContent);
        expect(titles).toEqual(['Bonds', 'Atoms']);
        expect(screen.getByText('exam')).toBeTruthy();
    });

    it('lets a teacher add and remove sets', () => {
        renderSets('owner');
        fireEvent.click(screen.getByText('classes.sets.add'));
        expect(screen.getByText(`add-dialog:${A},${B}`)).toBeTruthy();

        const row = screen.getByRole('link', { name: 'Atoms' }).closest('li')!;
        fireEvent.click(
            within(row).getByRole('button', {
                name: 'classes.sets.remove:{"title":"Atoms"}',
            })
        );
        expect(mocks.remove).toHaveBeenCalledWith(A, expect.anything());
    });

    it('lets a co-teacher add sets but remove only their own', () => {
        mocks.sets = [summary(A, 'Atoms', true), summary(B, 'Bonds')];
        renderSets('co_teacher');
        expect(screen.getByText('classes.sets.add')).toBeTruthy();
        expect(
            screen.getByRole('button', {
                name: 'classes.sets.remove:{"title":"Atoms"}',
            })
        ).toBeTruthy();
        expect(
            screen.queryByRole('button', {
                name: 'classes.sets.remove:{"title":"Bonds"}',
            })
        ).toBeNull();
    });

    it('says when nothing is shared yet', () => {
        mocks.sets = [];
        renderSets('student');
        expect(screen.getByText('classes.sets.empty')).toBeTruthy();
    });
});
