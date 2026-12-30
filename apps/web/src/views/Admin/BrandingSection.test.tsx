// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import BrandingSection from './BrandingSection';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

const LOGO = 'data:image/png;base64,AAAA';
const NAME = 'XYZ School District';

const mocks = vi.hoisted(() => ({
    query: {} as Record<string, unknown>,
    save: vi.fn(),
    prepare: vi.fn(),
    dirty: false,
}));

vi.mock('state/api/brandingAPI', async () => {
    const { useMutation } = await import('@tanstack/react-query');
    return {
        useBrandingToEdit: () => mocks.query,
        useUpdateBranding: () => useMutation({ mutationFn: mocks.save }),
    };
});
vi.mock('utilities/avatarUtils', () => ({
    prepareImageForUpload: mocks.prepare,
}));
vi.mock('shared/hooks/useUnsavedChangesGuard', () => ({
    useUnsavedChangesGuard: (dirty: boolean) => {
        mocks.dirty = dirty;
        return { blocker: { state: 'unblocked' }, allowLeaving: vi.fn() };
    },
}));

const setup = async (branding: {
    name: string | null;
    logo: string | null;
}) => {
    mocks.query = {
        data: branding,
        isFetchedAfterMount: true,
        isError: false,
    };
    const { QueryClient, QueryClientProvider } =
        await import('@tanstack/react-query');
    render(
        <QueryClientProvider client={new QueryClient()}>
            <BrandingSection />
        </QueryClientProvider>
    );
};

const nameField = () =>
    screen.getByRole<HTMLInputElement>('textbox', { name: 'branding.name' });
const type = (value: string) =>
    fireEvent.change(nameField(), { target: { value } });
const button = (name: string) => screen.getByRole('button', { name });
const save = () => fireEvent.click(button('common:buttons.save'));
const choose = (type = 'image/png') =>
    fireEvent.change(screen.getByTestId('branding-file'), {
        target: { files: [new File(['x'], 'logo', { type })] },
    });

beforeEach(() => {
    mocks.save.mockReset();
    mocks.prepare.mockReset();
    mocks.dirty = false;
});

describe('BrandingSection', () => {
    it('waits for the server instead of editing the cached copy', async () => {
        mocks.query = {
            data: { name: 'Old', logo: null },
            isFetchedAfterMount: false,
            isError: false,
        };
        const { rerender } = render(<BrandingSection />);
        expect(screen.queryByRole('textbox')).toBeNull();
        expect(screen.getByText('loading')).toBeTruthy();
        mocks.query = {
            ...mocks.query,
            isFetchedAfterMount: true,
            isError: true,
        };
        rerender(<BrandingSection />);
        expect(screen.getByText('loadFailed')).toBeTruthy();
    });

    it('saves a name without touching the logo', async () => {
        await setup({ name: 'Old', logo: LOGO });
        type(`  ${NAME} `);
        expect(mocks.dirty).toBe(true);
        expect(screen.getByText('branding.previewUnsaved')).toBeTruthy();
        mocks.save.mockResolvedValue({ name: NAME, logo: LOGO });
        save();
        await screen.findByText('branding.saved');
        expect(mocks.save.mock.calls[0]![0]).toEqual({ name: NAME });
        expect(nameField().value).toBe(NAME);
        expect(mocks.dirty).toBe(false);
    });

    it('sends nothing when nothing changed', async () => {
        await setup({ name: NAME, logo: null });
        save();
        expect(mocks.save).not.toHaveBeenCalled();
    });

    it('uploads a chosen logo as bare base64', async () => {
        await setup({ name: NAME, logo: null });
        mocks.prepare.mockResolvedValue({
            base64: 'BBBB',
            contentType: 'image/webp',
        });
        choose('image/webp');
        await screen.findByRole('button', { name: 'branding.removeLogo' });
        mocks.save.mockResolvedValue({
            name: NAME,
            logo: 'data:image/webp;base64,BBBB',
        });
        save();
        await screen.findByText('branding.saved');
        expect(mocks.save.mock.calls[0]![0]).toEqual({
            name: NAME,
            logo: 'BBBB',
        });
    });

    it('removes the logo only on save, and keeps focus nearby', async () => {
        await setup({ name: NAME, logo: LOGO });
        fireEvent.click(button('branding.removeLogo'));
        expect(document.activeElement).toBe(button('branding.chooseLogo'));
        expect(mocks.save).not.toHaveBeenCalled();
        mocks.save.mockResolvedValue({ name: NAME, logo: null });
        save();
        await screen.findByText('branding.saved');
        expect(mocks.save.mock.calls[0]![0]).toEqual({
            name: NAME,
            logo: null,
        });
    });

    it('asks for a name when there is a logo', async () => {
        await setup({ name: NAME, logo: LOGO });
        type(' ');
        expect(screen.getByText('branding.nameMissing')).toBeTruthy();
        save();
        expect(document.activeElement).toBe(nameField());
        expect(mocks.save).not.toHaveBeenCalled();
    });

    it('explains a logo it cannot use', async () => {
        await setup({ name: NAME, logo: null });
        choose('image/svg+xml');
        expect(await screen.findByText('branding.logoType')).toBeTruthy();
        expect(mocks.prepare).not.toHaveBeenCalled();

        mocks.prepare.mockRejectedValueOnce(new Error('bad image'));
        choose();
        expect(await screen.findByText('branding.logoUnreadable')).toBeTruthy();

        mocks.prepare.mockResolvedValueOnce({
            base64: btoa('x'.repeat(128 * 1024 + 1)),
            contentType: 'image/png',
        });
        choose();
        expect(await screen.findByText('branding.logoTooLarge')).toBeTruthy();
        expect(mocks.dirty).toBe(false);
    });

    it('keeps the draft when saving fails', async () => {
        await setup({ name: 'Old', logo: null });
        type(NAME);
        mocks.save.mockRejectedValue(new Error('500'));
        save();
        await waitFor(() =>
            expect(screen.getByText('branding.saveFailed')).toBeTruthy()
        );
        expect(nameField().value).toBe(NAME);
        expect(mocks.dirty).toBe(true);
    });
});
