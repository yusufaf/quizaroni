// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import Classes from './Classes';

type Query = {
    data?: unknown;
    isPending: boolean;
    isError: boolean;
};

const mocks = vi.hoisted(() => ({
    status: { isPending: true, isError: false } as Query,
    classes: { isPending: true, isError: false } as Query,
    isTeacher: false,
    role: 'user',
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('shared/auth/session/SessionProvider', () => ({
    useSession: () => ({ user: { id: 'u1', role: mocks.role } }),
}));

vi.mock('state/api/teacherAPI', () => ({
    useTeacherStatus: () => mocks.status,
    useIsTeacher: () => mocks.isTeacher,
}));

vi.mock('state/api/classesAPI', () => ({
    useClasses: () => mocks.classes,
    useCreateClass: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

beforeEach(() => {
    mocks.status = { isPending: true, isError: false };
    mocks.classes = { isPending: true, isError: false };
    mocks.isTeacher = false;
    mocks.role = 'user';
});

const done = (data: unknown): Query => ({
    data,
    isPending: false,
    isError: false,
});

const ON = done({ enabled: true, policy: 'admin_approved', status: 'none' });

const Where = () => <p data-testid="where">{useLocation().pathname}</p>;

const renderPage = () =>
    render(
        <MemoryRouter initialEntries={['/classes']}>
            <Routes>
                <Route path="/classes" element={<Classes />} />
                <Route path="*" element={<Where />} />
            </Routes>
        </MemoryRouter>
    );

describe('Classes', () => {
    it('shows a loading indicator while the status loads', () => {
        renderPage();
        expect(screen.getByRole('progressbar')).toBeTruthy();
    });

    it('is a not-found page while classrooms are off', () => {
        mocks.status = done({ enabled: false });
        renderPage();
        expect(screen.getByText('notFound.title')).toBeTruthy();
    });

    it('reports a failed status request', () => {
        mocks.status = { isPending: false, isError: true };
        renderPage();
        expect(screen.getByRole('alert').textContent).toBe(
            'classes.loadFailed'
        );
    });

    it.each([
        ['self_declared', 'user', 'turnOn'],
        ['admin_approved', 'admin', 'turnOn'],
        ['admin_approved', 'user', 'ask'],
    ])('links to teacher features: %s, %s', (policy, role, key) => {
        mocks.role = role;
        mocks.status = done({
            enabled: true,
            policy,
            status: 'none',
            createdByTeacher: false,
        });
        renderPage();
        expect(
            screen
                .getByRole('link', { name: `classes.teacherHint.${key}` })
                .getAttribute('href')
        ).toBe('/settings?tab=Account');
    });

    it('says a teacher request is waiting, with no link', () => {
        mocks.status = done({
            enabled: true,
            policy: 'admin_approved',
            status: 'pending',
            createdByTeacher: false,
        });
        renderPage();
        expect(screen.getByText('classes.teacherHint.pending')).toBeTruthy();
        expect(screen.queryByRole('link')).toBeNull();
    });

    it('lets anyone join, but only teachers create', () => {
        mocks.status = ON;
        mocks.classes = done([]);
        renderPage();
        expect(
            screen.getByLabelText('classes.joinForm.codeLabel')
        ).toBeTruthy();
        expect(
            screen.queryByRole('button', { name: 'classes.create.open' })
        ).toBeNull();
        expect(screen.getByText('classes.empty')).toBeTruthy();
    });

    it('shows Create to a teacher', () => {
        mocks.status = ON;
        mocks.classes = done([]);
        mocks.isTeacher = true;
        renderPage();
        expect(
            screen.getByRole('button', { name: 'classes.create.open' })
        ).toBeTruthy();
    });

    it('splits classes into taught and joined', () => {
        mocks.status = ON;
        mocks.classes = done([
            { id: 'c1', name: 'Biology', role: 'owner', memberCount: 3 },
            { id: 'c2', name: 'Chemistry', role: 'student', memberCount: 12 },
        ]);
        renderPage();
        const teaching = screen.getByRole('region', {
            name: 'classes.teaching',
        });
        expect(
            within(teaching)
                .getByRole('link', { name: /Biology/ })
                .getAttribute('href')
        ).toBe('/classes/c1');
        const enrolled = screen.getByRole('region', {
            name: 'classes.enrolled',
        });
        expect(within(enrolled).getByText('Chemistry')).toBeTruthy();
        expect(within(enrolled).queryByText('Biology')).toBeNull();
        expect(screen.queryByText('classes.empty')).toBeNull();
    });

    it('rejects a code that is not one, without leaving the page', () => {
        mocks.status = ON;
        mocks.classes = done([]);
        renderPage();
        fireEvent.change(screen.getByLabelText('classes.joinForm.codeLabel'), {
            target: { value: 'nope' },
        });
        fireEvent.click(
            screen.getByRole('button', { name: 'classes.joinForm.submit' })
        );
        expect(screen.getByText('classes.joinForm.invalid')).toBeTruthy();
        expect(screen.queryByTestId('where')).toBeNull();
    });

    it('opens the join page for a typed code', () => {
        mocks.status = ON;
        mocks.classes = done([]);
        renderPage();
        fireEvent.change(screen.getByLabelText('classes.joinForm.codeLabel'), {
            target: { value: 'abcd-efgh' },
        });
        fireEvent.click(
            screen.getByRole('button', { name: 'classes.joinForm.submit' })
        );
        expect(screen.getByTestId('where').textContent).toBe('/join/ABCDEFGH');
    });
});
