// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vite-plus/test';
import { render, screen, fireEvent } from '@testing-library/react';
import { createTheme } from '@mui/material/styles';
import { Studyset } from 'shared/types';
import ControlMenu from './ControlMenu';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('theme/useTheme', () => ({
    useTheme: () => ({ muiTheme: createTheme() }),
}));

const ownSet = (metadata = {}) =>
    ({ studysetUUID: 'set-1', metadata }) as unknown as Studyset;

const renderMenu = (selectedStudyset: Studyset, publishEnabled = false) => {
    const onOpenPublish = vi.fn();
    const onResetProgress = vi.fn();
    render(
        <ControlMenu
            open
            anchorEl={document.body}
            onClose={vi.fn()}
            selectedStudyset={selectedStudyset}
            updateMetadataState={vi.fn()}
            onOpenPublish={onOpenPublish}
            onResetProgress={onResetProgress}
            publishEnabled={publishEnabled}
        />
    );
    return { onOpenPublish, onResetProgress };
};

describe('ControlMenu publish entry', () => {
    it('is hidden while the server has publishing off', () => {
        renderMenu(ownSet(), false);

        expect(screen.queryByText('publish.menuPublish')).toBeNull();
    });

    it('opens the publish dialog when publishing is on', () => {
        const { onOpenPublish } = renderMenu(ownSet(), true);

        fireEvent.click(screen.getByText('publish.menuPublish'));
        expect(onOpenPublish).toHaveBeenCalled();
    });

    it('offers to manage publishing for a published set', () => {
        renderMenu(ownSet({ publiclyViewable: true }), true);

        expect(screen.getByText('publish.menuManage')).toBeTruthy();
    });

    it('is hidden when no owned set is loaded', () => {
        renderMenu({} as Studyset, true);

        expect(screen.queryByText('publish.menuPublish')).toBeNull();
    });
});

describe('ControlMenu reset entry (#430)', () => {
    it('offers a reset item that calls onResetProgress', () => {
        const { onResetProgress } = renderMenu(ownSet());

        fireEvent.click(screen.getByText('viewStudySet.resetProgress.menuItem'));
        expect(onResetProgress).toHaveBeenCalled();
    });

    it('hides the reset item when no owned set is loaded', () => {
        renderMenu({} as Studyset);

        expect(
            screen.queryByText('viewStudySet.resetProgress.menuItem')
        ).toBeNull();
    });
});
