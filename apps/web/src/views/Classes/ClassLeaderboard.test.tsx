// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ClassRole, LeaderboardView } from '@quizaroni/shared-types';
import type { LeaderboardFilters } from 'state/api/leaderboardAPI';
import ClassLeaderboard from './ClassLeaderboard';

const mocks = vi.hoisted(() => ({
    board: {} as Record<string, unknown>,
    sets: {} as Record<string, unknown>,
    filters: vi.fn(),
    join: vi.fn(),
    leave: vi.fn(),
    setEnabled: vi.fn(),
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: Record<string, unknown>) =>
            o ? `${k}:${JSON.stringify(o)}` : k,
    }),
}));

vi.mock('react-toastify', () => ({ toast: { error: vi.fn() } }));

vi.mock('state/api/classesAPI', () => ({
    useClassSets: () => mocks.sets,
}));

vi.mock('state/api/leaderboardAPI', () => ({
    useLeaderboard: (_: string, filters: LeaderboardFilters) => {
        mocks.filters(filters);
        return mocks.board;
    },
    useJoinLeaderboard: () => ({ mutate: mocks.join, isPending: false }),
    useLeaveLeaderboard: () => ({ mutate: mocks.leave, isPending: false }),
    useSetLeaderboardEnabled: () => ({
        mutate: mocks.setEnabled,
        isPending: false,
    }),
}));

const L = 'classes.leaderboard';

const show = (over: Partial<LeaderboardView> & { metric?: string } = {}) => {
    mocks.board = {
        isPending: false,
        isError: false,
        isPlaceholderData: false,
        data: {
            metric: 'days',
            enabled: true,
            joined: true,
            participants: 0,
            top: [],
            tied: null,
            you: null,
            ...over,
        },
    };
};

const renderBoard = (
    viewerRole: ClassRole = 'student',
    status = { enabled: true, joined: true },
    linkedSet: string | null = null
) => {
    const Page = () => {
        const [setId, onSetChange] = useState<string | null>(linkedSet);
        return (
            <ClassLeaderboard
                classId="c1"
                viewerRole={viewerRole}
                status={status}
                setId={setId}
                onSetChange={onSetChange}
            />
        );
    };
    return render(<Page />);
};

beforeEach(() => {
    vi.clearAllMocks();
    mocks.sets = {
        isPending: false,
        data: [{ studysetUUID: 's1', title: 'Atoms' }],
    };
    show();
});

describe('ClassLeaderboard', () => {
    it('lists places and marks the viewer', () => {
        show({
            participants: 4,
            top: [
                { place: 1, name: 'Ben', value: 5, isYou: false },
                { place: 2, name: 'Ada', value: 4, isYou: true },
            ],
            you: { place: 2, value: 4, listed: true },
        });
        renderBoard();
        const rows = within(
            screen.getByRole('table', { name: `${L}.tableLabel` })
        ).getAllByRole('row');
        expect(rows.slice(1).map((r) => r.textContent)).toEqual([
            `1Ben${L}.score.days:{"count":5}`,
            `2${L}.you:{"name":"Ada"}${L}.score.days:{"count":4}`,
        ]);
        expect(screen.queryByText(/yourPlace/)).toBeNull();
        expect(screen.queryByText(`${L}.noScore`)).toBeNull();
    });

    it('counts a tied group without names, and tells the viewer their place', () => {
        show({
            participants: 3,
            tied: { place: 1, count: 3, value: 2 },
            you: { place: 1, value: 2, listed: false },
        });
        renderBoard();
        expect(screen.getByText(`${L}.tied:{"count":3}`)).toBeTruthy();
        expect(screen.getByText(/yourPlace.*"place":1,"total":3/)).toBeTruthy();
    });

    it('shows study time as hours and minutes', () => {
        show({
            metric: 'time',
            participants: 3,
            top: [
                { place: 1, name: 'Ben', value: 95, isYou: false },
                { place: 2, name: 'Cy', value: 59, isYou: false },
            ],
        });
        renderBoard();
        expect(
            screen.getByText(`${L}.score.hours:{"hours":1,"minutes":35}`)
        ).toBeTruthy();
        expect(
            screen.getByText(`${L}.score.minutes:{"minutes":59}`)
        ).toBeTruthy();
    });

    it('starts on days studied this week, and switches measure and set', () => {
        renderBoard();
        expect(mocks.filters).toHaveBeenLastCalledWith({
            metric: 'days',
            period: 'week',
            studysetUUID: null,
        });
        fireEvent.click(
            screen.getByRole('button', { name: `${L}.metric.cards` })
        );
        fireEvent.mouseDown(
            screen.getByRole('combobox', { name: `${L}.set.label` })
        );
        fireEvent.click(screen.getByRole('option', { name: 'Atoms' }));
        expect(mocks.filters).toHaveBeenLastCalledWith({
            metric: 'cards',
            period: 'week',
            studysetUUID: 's1',
        });
    });

    it('opens on a linked set, once the class’s sets are known', () => {
        mocks.sets = { isPending: true };
        const { unmount } = renderBoard('student', undefined, 's1');
        expect(mocks.filters).not.toHaveBeenCalled();
        unmount();
        mocks.sets = {
            isPending: false,
            data: [{ studysetUUID: 's1', title: 'Atoms' }],
        };
        renderBoard('student', undefined, 's1');
        expect(mocks.filters).toHaveBeenLastCalledWith(
            expect.objectContaining({ studysetUUID: 's1' })
        );
    });

    it('shows all sets for a link to one no longer shared', () => {
        renderBoard('student', undefined, 'gone');
        expect(mocks.filters).toHaveBeenLastCalledWith(
            expect.objectContaining({ studysetUUID: null })
        );
    });

    it('explains joining to a student who has not joined', () => {
        renderBoard('student', { enabled: true, joined: false });
        expect(screen.getByText(`${L}.join.seen`)).toBeTruthy();
        expect(screen.getByText(`${L}.join.stored`)).toBeTruthy();
        expect(screen.getByText(`${L}.empty`)).toBeTruthy();
        expect(screen.queryByRole('button', { name: /leave/ })).toBeNull();
        fireEvent.click(
            screen.getByRole('button', { name: `${L}.join.button` })
        );
        expect(mocks.join).toHaveBeenCalledOnce();
    });

    it('asks before leaving', () => {
        renderBoard();
        expect(screen.getByText(`${L}.noScore`)).toBeTruthy();
        fireEvent.click(
            screen.getByRole('button', { name: `${L}.leave.button` })
        );
        expect(mocks.leave).not.toHaveBeenCalled();
        fireEvent.click(
            within(screen.getByRole('dialog')).getByRole('button', {
                name: `${L}.leave.action`,
            })
        );
        expect(mocks.leave).toHaveBeenCalledOnce();
    });

    it('a student who joined can still leave while it is off', () => {
        renderBoard('student', { enabled: false, joined: true });
        expect(screen.getByText(`${L}.off`)).toBeTruthy();
        expect(screen.queryByRole('table')).toBeNull();
        expect(mocks.filters).not.toHaveBeenCalled();
        expect(
            screen.getByRole('button', { name: `${L}.leave.button` })
        ).toBeTruthy();
    });

    it('a teacher can switch it off, and is not asked to join', () => {
        renderBoard('co_teacher', { enabled: true, joined: false });
        expect(screen.queryByText(`${L}.join.title`)).toBeNull();
        fireEvent.click(
            screen.getByRole('checkbox', { name: `${L}.teacher.switch` })
        );
        expect(mocks.setEnabled).toHaveBeenCalledWith(false, expect.anything());
    });
});
