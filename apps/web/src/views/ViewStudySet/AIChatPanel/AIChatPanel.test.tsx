// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { render, screen } from '@testing-library/react';
import type { Studyset } from 'shared/types';
import { createTheme } from '@mui/material/styles';
import { useAIChatStore } from 'state/stores/aiChat';
import { stubWidth } from '../SidePanel/testUtils';
import AIChatPanel from './AIChatPanel';

const ai = vi.hoisted(() => ({
    enabled: vi.fn<() => boolean | undefined>(),
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock('state/api/aiAPI', () => ({ useAIChatEnabled: ai.enabled }));
vi.mock('./AIChatDrawer', () => ({ default: () => <div>drawer</div> }));

const muiTheme = createTheme();
vi.mock('theme/useTheme', () => ({ useTheme: () => ({ muiTheme }) }));

afterEach(() => {
    vi.unstubAllGlobals();
    useAIChatStore.getState().reset();
});

const renderPanel = (studyset = {} as Studyset) =>
    render(<AIChatPanel selectedStudyset={studyset} side="left" />);

describe('AIChatPanel', () => {
    it('shows the panel when AI chat is on', () => {
        ai.enabled.mockReturnValue(true);
        renderPanel();
        expect(screen.getByText('drawer')).toBeTruthy();
    });

    it('renders nothing for a set with textbook credits', () => {
        ai.enabled.mockReturnValue(true);
        renderPanel({ credits: [{ provider: 'openstax' }] } as Studyset);
        expect(screen.queryByText('drawer')).toBeNull();
    });

    it.each([false, undefined])(
        'renders nothing when the status is %s',
        (value) => {
            ai.enabled.mockReturnValue(value);
            renderPanel();
            expect(screen.queryByText('drawer')).toBeNull();
        }
    );

    it.each([
        ['closes', false],
        ['keeps', true],
    ])('%s a panel left open on another set, wide: %s', (_what, wide) => {
        stubWidth(wide);
        ai.enabled.mockReturnValue(true);
        useAIChatStore.getState().setOpen(true);
        renderPanel();
        expect(useAIChatStore.getState().isOpen).toBe(wide);
    });
});
