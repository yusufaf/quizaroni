// @vitest-environment jsdom
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from '@testing-library/react';
import type { CardFileMetadata } from 'shared/types';
import ClipButtons from 'components/CardMedia/ClipButtons';
import * as player from './cardAudio';
import { fakeAudio } from './testing';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key }),
}));

// The player is one object for the whole app and keeps what it loaded, so the
// fakes stay for the whole file and every test has its own URLs.
const audio = fakeAudio();
let testNumber = 0;
const url = (key: string) => `/api/files/${testNumber}-${key}`;

const clip = (
    key: string,
    more: Partial<CardFileMetadata> = {}
): CardFileMetadata => ({
    association: 'term',
    contentType: 'audio/wav',
    key,
    name: `${key}-secret.wav`,
    signedURL: url(key),
    size: 100,
    ...more,
});
const settle = () => act(async () => {});

beforeEach(() => {
    testNumber++;
    audio.played.length = 0;
    vi.clearAllMocks();
});

afterEach(() => {
    cleanup();
    player.stopCardAudio();
});

// First, while nothing has played yet.
it('gets permission inside the tap when a clip still has to load', async () => {
    player.playSounds([{ kind: 'clip', clip: clip('a') }]);
    expect(audio.unlocks.count).toBe(1);
    expect(audio.played).toEqual([]);
    await settle();
    expect(audio.played).toEqual([`blob:${url('a')}`]);

    player.playSounds([{ kind: 'clip', clip: clip('b') }]);
    await settle();
    expect(audio.unlocks.count).toBe(1);
});

describe('playSounds', () => {
    it('reads each text with a voice for its language', async () => {
        const voice = (voiceURI: string, lang: string) => ({ voiceURI, lang });
        const spoken: unknown[] = [];
        const { speechSynthesis } = window;
        const getVoices = vi
            .spyOn(speechSynthesis, 'getVoices')
            .mockReturnValue([
                voice('english', 'en-US'),
                voice('spanish', 'es-ES'),
            ] as SpeechSynthesisVoice[]);
        const speak = vi
            .spyOn(speechSynthesis, 'speak')
            .mockImplementation((speech) => {
                spoken.push([speech.text, speech.voice?.voiceURI, speech.lang]);
                speech.onend?.({} as SpeechSynthesisEvent);
            });
        player.playSounds(
            [
                { kind: 'speech', text: 'perro', lang: 'es' },
                { kind: 'speech', text: 'dog', lang: 'en' },
            ],
            'english'
        );
        await settle();
        expect(spoken).toEqual([
            ['perro', 'spanish', undefined],
            ['dog', 'english', undefined],
        ]);

        getVoices.mockReturnValue([]);
        player.playSounds([{ kind: 'speech', text: 'chien', lang: 'fr' }]);
        await settle();
        expect(spoken.at(-1)).toEqual(['chien', undefined, 'fr']);
        getVoices.mockRestore();
        speak.mockRestore();
    });

    it('waits for a clip to end before the next sound', async () => {
        player.playSounds([
            { kind: 'clip', clip: clip('a') },
            { kind: 'speech', text: 'hola' },
            { kind: 'clip', clip: clip('b') },
        ]);
        await settle();
        expect(audio.played).toEqual([`blob:${url('a')}`]);
        audio.endClip();
        await settle();
        expect(audio.played).toHaveLength(2);
        audio.endSpeech();
        await settle();
        expect(audio.played).toEqual([
            `blob:${url('a')}`,
            'speech:hola',
            `blob:${url('b')}`,
        ]);
        expect(audio.elements).toHaveLength(1);
    });

    it('stops speech for a clip, and drops what was waiting', async () => {
        player.playSounds([
            { kind: 'speech', text: 'one' },
            { kind: 'speech', text: 'two' },
        ]);
        player.playSounds([{ kind: 'clip', clip: clip('a') }]);
        await settle();
        expect(audio.cancel).toHaveBeenCalled();
        expect(audio.played).toEqual(['speech:one', `blob:${url('a')}`]);
    });

    it('only the latest caller can stop what is playing', async () => {
        const stopFirst = player.playSounds([
            { kind: 'clip', clip: clip('a') },
        ]);
        const stopSecond = player.playSounds([
            { kind: 'clip', clip: clip('b') },
        ]);
        await settle();
        stopFirst();
        expect(audio.elements[0]!.paused).toBe(false);
        stopSecond();
        expect(audio.elements[0]!.paused).toBe(true);
    });

    it('starts a loaded clip at once, inside the tap', async () => {
        player.preloadClips([clip('a')]);
        await settle();
        player.playSounds([{ kind: 'clip', clip: clip('a') }]);
        expect(audio.played).toEqual([`blob:${url('a')}`]);
        expect(audio.fetched).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['large', 3_000_001],
        ['of unknown size', 0],
    ])('streams a clip that is %s', async (_name, size) => {
        player.preloadClips([clip('a', { size })]);
        player.playSounds([{ kind: 'clip', clip: clip('a', { size }) }]);
        await settle();
        expect(audio.played).toEqual([url('a')]);
        expect(audio.fetched).not.toHaveBeenCalled();
    });

    it('reads the text when a clip is broken, not when the browser blocks it', async () => {
        const sound = {
            kind: 'clip',
            clip: clip('a'),
            fallback: 'hola',
        } as const;
        audio.rejections[`blob:${url('a')}`] = 'NotSupportedError';
        player.playSounds([sound]);
        await settle();
        expect(audio.played).toEqual(['speech:hola']);

        audio.played.length = 0;
        audio.rejections[`blob:${url('a')}`] = 'NotAllowedError';
        player.playSounds([sound, { kind: 'speech', text: 'next' }]);
        await settle();
        expect(audio.played).toEqual([]);
    });

    it('does nothing after it was stopped while loading', async () => {
        player.playSounds([
            { kind: 'clip', clip: clip('a'), fallback: 'hola' },
        ]);
        player.stopCardAudio();
        await settle();
        expect(audio.played).toEqual([]);
    });
});

describe('ClipButtons', () => {
    it('plays and stops, one clip at a time', async () => {
        render(<ClipButtons clips={[clip('a'), clip('b')]} />);
        fireEvent.click(
            screen.getByRole('button', { name: 'cardAudio.playTerm 1' })
        );
        await settle();
        screen.getByRole('button', { name: 'cardAudio.stopTerm 1' });
        fireEvent.click(
            screen.getByRole('button', { name: 'cardAudio.playTerm 2' })
        );
        await settle();
        screen.getByRole('button', { name: 'cardAudio.playTerm 1' });
        fireEvent.click(
            screen.getByRole('button', { name: 'cardAudio.stopTerm 2' })
        );
        screen.getByRole('button', { name: 'cardAudio.playTerm 2' });
        expect(audio.elements[0]!.paused).toBe(true);
    });

    it('stops a clip that something else started', async () => {
        render(<ClipButtons clips={[clip('a')]} />);
        act(() => {
            player.playSounds([{ kind: 'clip', clip: clip('a') }]);
        });
        await settle();
        fireEvent.click(
            screen.getByRole('button', { name: 'cardAudio.stopTerm' })
        );
        screen.getByRole('button', { name: 'cardAudio.playTerm' });
        expect(audio.elements[0]!.paused).toBe(true);
    });

    it('never shows the file name, and says when a clip fails', async () => {
        audio.rejections[`fetch:${url('a')}`] = 'missing';
        const { container } = render(
            <ClipButtons clips={[clip('a', { association: 'definition' })]} />
        );
        fireEvent.click(
            screen.getByRole('button', { name: 'cardAudio.playDefinition' })
        );
        await settle();
        expect(screen.getByRole('status').textContent).toBe('cardAudio.failed');
        expect(container.innerHTML).not.toContain('secret');
    });

    it('stays quiet about a clip the browser blocked', async () => {
        audio.rejections[`blob:${url('a')}`] = 'NotAllowedError';
        render(<ClipButtons clips={[clip('a')]} />);
        fireEvent.click(screen.getByRole('button'));
        await settle();
        expect(screen.getByRole('status').textContent).toBe('');
        screen.getByRole('button', { name: 'cardAudio.playTerm' });
    });

    it('keeps presses and clicks from the card behind it', () => {
        const pressed = vi.fn();
        const clicked = vi.fn();
        const { container } = render(
            // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
            <div onClick={clicked}>
                <ClipButtons clips={[clip('a')]} />
            </div>
        );
        container.firstElementChild!.addEventListener('pointerdown', pressed);
        const button = screen.getByRole('button');
        fireEvent.pointerDown(button);
        fireEvent.click(button);
        expect(pressed).not.toHaveBeenCalled();
        expect(clicked).not.toHaveBeenCalled();
    });
});
