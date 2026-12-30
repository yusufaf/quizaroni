// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { listen, stopCardAudio } from 'shared/audio/cardAudio';
import type { CardFileMetadata } from 'shared/types';
import ClipButtons from './ClipButtons';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (key: string, options?: Record<string, string>) =>
            [key, ...Object.values(options ?? {})].join(' '),
    }),
}));

const SPANISH = { voiceURI: 'es', lang: 'es-ES' };
const ENGLISH = { voiceURI: 'en', lang: 'en-US' };
let voices: object[];
let utterances: {
    text: string;
    voice?: object;
    onend?: () => void;
    onerror?: () => void;
}[];
let voicesChanged: (() => void) | undefined;

beforeEach(() => {
    voices = [ENGLISH, SPANISH];
    utterances = [];
    vi.stubGlobal(
        'SpeechSynthesisUtterance',
        class {
            constructor(public text: string) {}
        }
    );
    vi.stubGlobal('speechSynthesis', {
        getVoices: () => voices,
        speak: (utterance: (typeof utterances)[number]) =>
            utterances.push(utterance),
        cancel: vi.fn(),
        addEventListener: (_type: string, listener: () => void) =>
            (voicesChanged = listener),
        removeEventListener: () => (voicesChanged = undefined),
    });
});

afterEach(() => {
    cleanup();
    stopCardAudio();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const side = (text: string, clips: CardFileMetadata[] = []) => (
    <QueryClientProvider client={new QueryClient()}>
        <ClipButtons clips={clips} listen={{ text, lang: 'es' }} />
    </QueryClientProvider>
);
const press = (name: RegExp) =>
    act(async () => void fireEvent.click(screen.getByRole('button', { name })));
const LISTEN = /cardAudio.listen /;
const STOP = /stopListening/;

it('reads the text with a voice for its language, until stopped', async () => {
    render(side('dormir (o-ue)'));
    await press(LISTEN);
    expect(utterances).toMatchObject([{ text: 'dormir', voice: SPANISH }]);
    await press(STOP);
    expect(screen.getByRole('button', { name: LISTEN })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('');
});

it('is ready again once the text was read', async () => {
    render(side('hola'));
    await press(LISTEN);
    await act(async () => utterances[0]!.onend!());
    expect(screen.getByRole('button', { name: LISTEN })).toBeTruthy();
});

it('says when no voice speaks the language, and reads nothing', async () => {
    voices = [ENGLISH];
    render(side('hola'));
    await press(LISTEN);
    expect(utterances).toEqual([]);
    expect(screen.getByRole('status').textContent).toContain(
        'cardAudio.noVoice Spanish'
    );
    expect(screen.getByRole('link').getAttribute('href')).toMatch(
        /\/guide\/add-a-voice\/$/
    );
});

it('waits for voices that load late', async () => {
    voices = [];
    render(side('hola'));
    await press(LISTEN);
    expect(utterances).toEqual([]);
    voices = [SPANISH];
    await act(async () => voicesChanged!());
    expect(utterances).toHaveLength(1);
});

it('gives up on voices that never load', async () => {
    vi.useFakeTimers();
    voices = [];
    render(side('hola'));
    await press(LISTEN);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(screen.getByRole('status').textContent).toContain('noVoice');
});

it('stops, and forgets the message, when the card changes', async () => {
    const { rerender } = render(side('hola'));
    await press(LISTEN);
    rerender(side('adiós'));
    await act(async () => {});
    expect(screen.queryByRole('button', { name: STOP })).toBeNull();
    expect(window.speechSynthesis.cancel).toHaveBeenCalled();
});

it("leaves alone what started after it when it's removed", async () => {
    const { unmount } = render(side('hola'));
    await press(LISTEN);
    // As the next card's recording does, before this card has gone.
    act(() => void listen({ text: 'adiós', lang: 'es' }));
    vi.mocked(window.speechSynthesis.cancel).mockClear();
    unmount();
    expect(window.speechSynthesis.cancel).not.toHaveBeenCalled();
});

it('gives way to a recording', () => {
    const clip = { key: 'a', association: 'term', signedURL: '/a', size: 1 };
    render(side('hola', [clip as CardFileMetadata]));
    expect(screen.queryByRole('button', { name: LISTEN })).toBeNull();
    expect(screen.getByRole('button', { name: /playTerm/ })).toBeTruthy();
});
