// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from '@testing-library/react';
import ImageGallery from 'components/ImageGallery/ImageGallery';
import type { CardFileMetadata } from 'shared/types';
import ImagePreview from 'views/Create/NewCardInput/ImagePreview';
import { resetGifPlayback } from './gifPlayback';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (key: string) => key,
        i18n: { resolvedLanguage: 'en' },
    }),
}));

const motion = { reduced: false, listeners: new Set<() => void>() };

const gif: CardFileMetadata = {
    association: 'term',
    key: 'set/gif',
    name: 'Pendulum',
    signedURL: '/api/files/set/gif',
    size: 10,
    contentType: 'image/gif',
};
const PAUSE = 'imageGallery.pauseAnimations';
const PLAY = 'imageGallery.playAnimations';
const drawImage = vi.fn();
const stills = () =>
    [...document.querySelectorAll('[data-still]')].map(
        (el) => el.getAttribute('data-still') === 'true'
    );

beforeEach(() => {
    motion.reduced = false;
    motion.listeners.clear();
    vi.stubGlobal('matchMedia', () => ({
        matches: motion.reduced,
        addEventListener: (_: string, l: () => void) => motion.listeners.add(l),
        removeEventListener: (_: string, l: () => void) =>
            motion.listeners.delete(l),
    }));
    resetGifPlayback();
    drawImage.mockClear();
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(
        true
    );
    vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(
        3200
    );
    vi.spyOn(
        HTMLImageElement.prototype,
        'naturalHeight',
        'get'
    ).mockReturnValue(1000);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
        drawImage,
    } as unknown as null);
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

it('pauses and plays every GIF from one button', () => {
    render(
        <>
            <ImageGallery files={[gif]} />
            <ImagePreview file={gif} onDelete={vi.fn()} />
        </>
    );
    expect(stills()).toEqual([false, false]);
    fireEvent.click(screen.getAllByRole('button', { name: PAUSE })[0]!);
    expect(stills()).toEqual([true, true]);
    expect(drawImage).toHaveBeenCalledTimes(2);
    // Still described while paused.
    expect(screen.getAllByAltText('Pendulum')).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: PLAY })[1]!);
    expect(stills()).toEqual([false, false]);
});

it('keeps the choice for the next card', () => {
    const { unmount } = render(<ImageGallery files={[gif]} />);
    fireEvent.click(screen.getByRole('button', { name: PAUSE }));
    unmount();
    render(<ImageGallery files={[{ ...gif, key: 'set/next' }]} />);
    expect(stills()).toEqual([true]);
});

it('starts paused with reduced motion, and can still play', () => {
    motion.reduced = true;
    render(<ImageGallery files={[gif]} />);
    expect(stills()).toEqual([true]);
    fireEvent.click(screen.getByRole('button', { name: PLAY }));
    expect(stills()).toEqual([false]);
});

it('stays hidden while a slow GIF loads, then shows a scaled still', () => {
    motion.reduced = true;
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(
        false
    );
    render(<ImageGallery files={[gif]} />);
    expect(stills()).toEqual([true]);
    expect(drawImage).not.toHaveBeenCalled();
    const image = screen.getByAltText('Pendulum');
    fireEvent.load(image);
    expect(drawImage).toHaveBeenCalledWith(image, 0, 0, 1600, 500);
});

it('follows a change of the reduced motion setting', () => {
    render(<ImageGallery files={[gif]} />);
    expect(stills()).toEqual([false]);
    motion.reduced = true;
    act(() => motion.listeners.forEach((listener) => listener()));
    expect(stills()).toEqual([true]);
});

it('shows the GIF when it cannot draw', () => {
    motion.reduced = true;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    render(<ImageGallery files={[gif]} />);
    expect(stills()).toEqual([false]);
});

it('pauses in the lightbox without closing it', async () => {
    render(<ImageGallery files={[gif]} />);
    fireEvent.click(screen.getByRole('button', { name: 'imageGallery.open' }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: PAUSE }));
    screen.getByRole('dialog');
    screen.getByRole('button', { name: PLAY });
    expect(stills()).toEqual([true, true]);
});

it('keeps a press on the button from the card behind it', () => {
    const { container } = render(<ImageGallery files={[gif]} />);
    const onPress = vi.fn();
    container.addEventListener('pointerdown', onPress);
    fireEvent.pointerDown(screen.getByRole('button', { name: PAUSE }));
    expect(onPress).not.toHaveBeenCalled();
});

it.each([
    ['a GIF without a stored type', undefined, 'wave.GIF', 1],
    ['another image', 'image/png', 'wave.gif', 0],
    ['an image without a stored type', undefined, 'wave.png', 0],
])('offers the button for %s: %s %s', (_, contentType, name, count) => {
    render(<ImageGallery files={[{ ...gif, contentType, name }]} />);
    expect(screen.queryAllByRole('button', { name: PAUSE })).toHaveLength(
        count
    );
});

it('drops the button when the GIF fails to load', () => {
    render(<ImageGallery files={[gif]} />);
    fireEvent.error(screen.getByAltText('Pendulum'));
    expect(screen.queryByRole('button', { name: PAUSE })).toBeNull();
});
