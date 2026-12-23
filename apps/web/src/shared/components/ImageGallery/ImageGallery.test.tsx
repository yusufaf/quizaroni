// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { CardFileMetadata } from 'shared/types';
import ImageGallery from './ImageGallery';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (key: string, o?: { name?: string }) =>
            o?.name ? `${key} ${o.name}` : key,
        i18n: { resolvedLanguage: 'en' },
    }),
}));

const file: CardFileMetadata = {
    association: 'term',
    key: 'set/file',
    name: 'Mitochondrion.svg',
    signedURL: '/api/files/set/file',
    size: 10,
};

describe('ImageGallery', () => {
    it('opens a named lightbox from a button and returns focus on Escape', async () => {
        render(<ImageGallery files={[file]} />);
        const thumbnail = screen.getByRole('button', {
            name: 'imageGallery.open Mitochondrion.svg',
        });
        thumbnail.focus();
        fireEvent.click(thumbnail);

        const dialog = await screen.findByRole('dialog', {
            name: 'Mitochondrion.svg',
        });
        screen.getByRole('button', { name: 'buttons.close' });

        fireEvent.keyDown(dialog, { key: 'Escape' });
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(document.activeElement).toBe(thumbnail);
    });

    it('keeps the file name out of every label when names are hidden', async () => {
        render(<ImageGallery files={[file]} hideNames />);
        fireEvent.click(
            screen.getByRole('button', {
                name: 'imageGallery.open publicView.termImage',
            })
        );
        await screen.findByRole('dialog', { name: 'publicView.termImage' });
        expect(document.body.innerHTML).not.toContain('Mitochondrion');
    });

    it('numbers images that share a name', () => {
        render(
            <ImageGallery files={[file, { ...file, key: 'set/b' }]} hideNames />
        );
        expect(screen.getAllByRole('button').map((b) => b.ariaLabel)).toEqual([
            'imageGallery.open publicView.termImage 1',
            'imageGallery.open publicView.termImage 2',
        ]);
    });

    it('says in the label that an image failed to load', () => {
        render(<ImageGallery files={[file]} />);
        fireEvent.error(screen.getByRole('img', { hidden: true }));
        screen.getByRole('button', {
            name: 'imageGallery.loadFailed: Mitochondrion.svg',
        });
    });
});
