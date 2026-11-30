// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Classes from './Classes';

type Query = {
    data?: unknown;
    isPending: boolean;
    isError: boolean;
};

const mocks = vi.hoisted(() => ({
    status: { isPending: true, isError: false } as Query,
    classes: { isPending: true, isError: false } as Query,
    useClasses: vi.fn(),
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('state/api/teacherAPI', () => ({
    useTeacherStatus: () => mocks.status,
    useClasses: (enabled: boolean) => {
        mocks.useClasses(enabled);
        return mocks.classes;
    },
}));

beforeEach(() => {
    vi.clearAllMocks();
    mocks.status = { isPending: true, isError: false };
    mocks.classes = { isPending: true, isError: false };
});

const done = (data: unknown): Query => ({
    data,
    isPending: false,
    isError: false,
});

const renderPage = () =>
    render(
        <MemoryRouter>
            <Classes />
        </MemoryRouter>
    );

describe('Classes', () => {
    it('shows a loading indicator, not the teachers-only alert, while loading', () => {
        renderPage();
        expect(screen.getByRole('progressbar')).toBeTruthy();
        expect(screen.queryByText('classes.teachersOnly')).toBeNull();
    });

    it('is a not-found page while classrooms are off', () => {
        mocks.status = done({ enabled: false });
        renderPage();
        expect(screen.getByText('notFound.title')).toBeTruthy();
        expect(mocks.useClasses).toHaveBeenLastCalledWith(false);
    });

    it('tells a non-teacher the page is for teachers', () => {
        mocks.status = done({
            enabled: true,
            policy: 'admin_approved',
            status: 'pending',
        });
        renderPage();
        expect(screen.getByText('classes.teachersOnly')).toBeTruthy();
        expect(mocks.useClasses).toHaveBeenLastCalledWith(false);
    });

    it('shows a teacher their empty class list', () => {
        mocks.status = done({
            enabled: true,
            policy: 'admin_approved',
            status: 'approved',
        });
        mocks.classes = done([]);
        renderPage();
        expect(
            screen.getByRole('heading', { level: 1, name: 'classes.title' })
        ).toBeTruthy();
        expect(screen.getByText('classes.empty')).toBeTruthy();
        expect(mocks.useClasses).toHaveBeenLastCalledWith(true);
    });

    it('reports a failed status request', () => {
        mocks.status = { isPending: false, isError: true };
        renderPage();
        expect(screen.getByRole('alert').textContent).toBe(
            'classes.loadFailed'
        );
    });
});
