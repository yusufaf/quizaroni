// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_STUDY_SETTINGS } from 'shared/constants';
import SettingsDialog from './SettingsDialog';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

const LIMIT = 'settings.newCardsPerSession';

const renderDialog = (showNewCardLimit?: boolean) => {
    const onSave = vi.fn();
    render(
        <SettingsDialog
            open
            settings={DEFAULT_STUDY_SETTINGS}
            onClose={vi.fn()}
            onSave={onSave}
            showNewCardLimit={showNewCardLimit}
        />
    );
    return onSave;
};

describe('SettingsDialog new card limit (#428)', () => {
    afterEach(cleanup);

    it('is hidden outside Review', () => {
        renderDialog();
        expect(screen.queryByRole('slider', { name: LIMIT })).toBeNull();
    });

    it('saves the limit chosen on the slider', () => {
        const onSave = renderDialog(true);
        const slider = screen.getByRole('slider', { name: LIMIT });
        expect(slider.getAttribute('aria-valuenow')).toBe('20');

        fireEvent.change(slider, { target: { value: '21' } });
        fireEvent.click(screen.getByText('settings.saveSettings'));

        expect(onSave).toHaveBeenCalledWith({
            ...DEFAULT_STUDY_SETTINGS,
            newCardsPerSession: 21,
        });
    });
});
