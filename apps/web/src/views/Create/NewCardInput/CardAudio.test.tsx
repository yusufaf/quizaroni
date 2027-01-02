// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react';
import { useState } from 'react';
import { DEFAULT_USER_RESPONSE, EMPTY_CARD } from 'shared/constants';
import { createLightTheme } from 'shared/theme/themes';
import type { Card, CardFileMetadata } from 'shared/types';
import TestCardInput from '../../../testing/TestCardInput';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: { name?: string }) =>
            o?.name ? `${k}:${o.name}` : k,
    }),
}));
const toast = vi.hoisted(() => ({
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
}));
vi.mock('react-toastify', () => ({ toast }));
const router = vi.hoisted(() => ({ id: 'set-1' as string | undefined }));
vi.mock('react-router-dom', () => ({
    Link: () => null,
    useParams: () => ({ id: router.id }),
}));
const preference = vi.hoisted(() => ({ value: true as boolean | null }));
vi.mock('state/api/usersAPI', () => ({
    useGetUser: () => ({
        data: {
            user: {
                ...DEFAULT_USER_RESPONSE.user,
                metadata: {
                    ...DEFAULT_USER_RESPONSE.user.metadata,
                    confirmDestructiveActions: preference.value,
                },
            },
        },
    }),
}));
vi.mock('./NewCardHeader', () => ({ default: () => null }));
const recorder = vi.hoisted(() => ({
    canRecord: true,
    state: {} as Record<string, unknown>,
    discard: vi.fn(),
    stop: vi.fn(),
}));
vi.mock('shared/audio/recorder/useRecorder', () => ({
    MAX_SECONDS: 60,
    canRecord: () => recorder.canRecord,
    useRecorder: () => ({
        phase: 'idle',
        seconds: 0,
        level: 0,
        start: vi.fn(),
        stop: recorder.stop,
        discard: recorder.discard,
        ...recorder.state,
    }),
}));

const wav = new File(['x'], 'recording.wav', { type: 'audio/wav' });
const ready = { phase: 'ready', take: { file: wav, url: 'blob:take' } };
const stored = (name: string, contentType?: string): CardFileMetadata => ({
    key: `set-1/${name}`,
    name,
    signedURL: `/files/${name}`,
    size: 10,
    association: 'term',
    ...(contentType ? { contentType } : {}),
});

let uploadStatus: number;
beforeEach(() => {
    router.id = 'set-1';
    preference.value = true;
    recorder.canRecord = true;
    recorder.state = {};
    uploadStatus = 200;
    vi.clearAllMocks();
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string) => {
            if (input.includes('images/status')) {
                return Response.json({ enabled: false });
            }
            if (input.includes('initiate')) {
                return Response.json({ key: 'k', uploadId: 'u' });
            }
            if (input.includes('signed-upload-urls')) {
                return Response.json({ signedURLs: { 0: '/part' } });
            }
            if (input === '/part') {
                return new Response(null, { headers: { ETag: 'e' } });
            }
            if (input.includes('complete')) {
                return Response.json(
                    uploadStatus === 200
                        ? { ...stored('recording.wav', 'audio/wav') }
                        : {},
                    { status: uploadStatus }
                );
            }
            throw new Error(`Unexpected request: ${input}`);
        })
    );
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

const Editor = ({ files }: { files: CardFileMetadata[] }) => {
    const [card, setCard] = useState<Card>({
        ...EMPTY_CARD,
        cardUUID: 'card-1',
        files,
    });
    return (
        <TestCardInput
            card={card}
            getActionsStack={() => []}
            getCreatedSetCards={() => [card]}
            index={0}
            isLast
            onColorChange={vi.fn()}
            onFileAttached={vi.fn()}
            onUploadStart={() => vi.fn()}
            setActionsStack={vi.fn()}
            setCreatedSetCards={vi.fn()}
            updateCardValue={(_, key, value) =>
                setCard((c) => ({ ...c, [key]: value }))
            }
        />
    );
};
const renderCard = (files: CardFileMetadata[] = []) =>
    render(
        <QueryClientProvider client={new QueryClient()}>
            <ThemeProvider theme={createLightTheme()}>
                <Editor files={files} />
            </ThemeProvider>
        </QueryClientProvider>
    );
const audioButton = () =>
    screen.getByRole('button', { name: 'create.addAudioToTerm' });
const button = (name: string) => screen.getByRole('button', { name });
const openRecorder = () => {
    fireEvent.click(audioButton());
    fireEvent.click(
        screen.getByRole('menuitem', { name: 'create.recordAudio' })
    );
};
const closed = () =>
    waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
const drop = (file: File) =>
    fireEvent.drop(audioButton(), { dataTransfer: { files: [file] } });

it('adds a recording and returns focus to the audio button', async () => {
    recorder.state = ready;
    renderCard();
    openRecorder();
    fireEvent.click(button('recorder.add'));
    await closed();
    expect(toast.success).toHaveBeenCalledWith('create.audioUploaded');
    expect(recorder.discard).toHaveBeenCalled();
    expect(document.activeElement).toBe(audioButton());
});

it('keeps the recording when adding it fails', async () => {
    recorder.state = ready;
    uploadStatus = 500;
    renderCard();
    openRecorder();
    fireEvent.click(button('recorder.add'));
    await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith('create.audioUploadFailed')
    );
    expect(button('recorder.add')).toBeTruthy();
    expect(recorder.discard).not.toHaveBeenCalled();
});

it('closes while adding, and the upload goes on', async () => {
    recorder.state = ready;
    renderCard();
    openRecorder();
    fireEvent.click(button('recorder.add'));
    fireEvent.click(button('buttons.cancel'));
    await closed();
    await waitFor(() =>
        expect(toast.success).toHaveBeenCalledWith('create.audioUploaded')
    );
    expect(screen.queryByRole('dialog')).toBeNull();
});

it('asks before throwing a recording away', async () => {
    recorder.state = ready;
    renderCard();
    openRecorder();
    fireEvent.click(button('buttons.cancel'));
    fireEvent.click(button('recorder.keep'));
    expect(recorder.discard).not.toHaveBeenCalled();
    fireEvent.click(button('buttons.cancel'));
    fireEvent.click(button('recorder.discard'));
    expect(recorder.discard).toHaveBeenCalled();
    await closed();
});

it('ends the recording on Escape, and announces nothing during it', () => {
    recorder.state = { phase: 'recording' };
    renderCard();
    openRecorder();
    expect(screen.getByRole('status').textContent).toBe('');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(recorder.stop).toHaveBeenCalled();
    expect(recorder.discard).not.toHaveBeenCalled();
});

it('only uploads where the browser cannot record', () => {
    recorder.canRecord = false;
    renderCard();
    const click = vi.spyOn(HTMLInputElement.prototype, 'click');
    fireEvent.click(audioButton());
    expect(click).toHaveBeenCalledTimes(1);
    const input = click.mock.contexts[0] as HTMLInputElement;
    expect(input.accept).toContain('audio/mpeg');
    expect(screen.queryByRole('menu')).toBeNull();
    click.mockRestore();
});

it('names formats that work when the server refuses a dropped file', async () => {
    uploadStatus = 415;
    renderCard();
    drop(new File(['x'], 'hola.m4a', { type: 'audio/mp4' }));
    await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith('create.audioRefused')
    );
});

it('asks to save a new set first', () => {
    router.id = undefined;
    renderCard();
    drop(new File(['x'], 'hola.mp3', { type: 'audio/mpeg' }));
    expect(toast.info).toHaveBeenCalledWith(
        'create.saveSetForAudio',
        expect.anything()
    );
    fireEvent.click(audioButton());
    const record = screen.getByRole('menuitem', { name: 'create.recordAudio' });
    expect(record.getAttribute('aria-disabled')).toBe('true');
});

it('deletes a clip and moves focus to the button that adds one', async () => {
    renderCard([stored('hola.mp3', 'audio/mpeg')]);
    expect(button('cardAudio.playTerm')).toBeTruthy();
    fireEvent.click(button('create.deleteFile:hola.mp3'));
    fireEvent.click(button('buttons.delete'));
    await closed();
    expect(screen.queryByText('hola.mp3')).toBeNull();
    expect(document.activeElement).toBe(audioButton());
});

it('still confirms removal when the saved preference is malformed', async () => {
    preference.value = null;
    renderCard([stored('hola.mp3', 'audio/mpeg')]);
    fireEvent.click(button('create.deleteFile:hola.mp3'));

    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(button('buttons.cancel'));
    await closed();
    expect(button('cardAudio.playTerm')).toBeTruthy();
});

it('removes the clip without a dialog only when confirmation is disabled', () => {
    preference.value = false;
    renderCard([stored('hola.mp3', 'audio/mpeg')]);
    fireEvent.click(button('create.deleteFile:hola.mp3'));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('hola.mp3')).toBeNull();
    expect(document.activeElement).toBe(audioButton());
});

it('deletes an image that does not load', async () => {
    renderCard([stored('leaf.png')]);
    fireEvent.error(screen.getByRole('img', { name: 'leaf.png' }));
    expect(screen.getByText('create.imageLoadFailed')).toBeTruthy();
    fireEvent.click(button('create.deleteImage'));
    fireEvent.click(button('buttons.delete'));
    await closed();
    expect(screen.queryByText('leaf.png')).toBeNull();
    expect(document.activeElement).toBe(button('create.addImageToTerm'));
});
