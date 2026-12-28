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
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react';
import type { ClassDetail } from 'state/api/classesAPI';
import JoinQrDialog from './JoinQrDialog';

const mocks = vi.hoisted(() => ({
    refetch: vi.fn(),
    onClose: vi.fn(),
    downloadFile: vi.fn(),
    toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: Record<string, unknown>) =>
            o ? `${k}:${JSON.stringify(o)}` : k,
        i18n: { resolvedLanguage: 'en' },
    }),
}));

vi.mock('react-toastify', () => ({ toast: mocks.toast }));

vi.mock('state/api/classesAPI', () => ({
    useClass: () => ({ refetch: mocks.refetch }),
}));

vi.mock('shared/utilities/general', async (original) => ({
    ...(await original<typeof import('shared/utilities/general')>()),
    downloadFile: mocks.downloadFile,
}));

const CLS: ClassDetail = {
    id: 'c1',
    name: 'Biology: 1/2',
    role: 'owner',
    memberCount: 2,
    joinCode: 'ABCDEFGH',
    joinCodeEnabled: true,
    joinCodeExpiresAt: null,
};

const ADDRESS = `${window.location.host}/join/ABCD-EFGH`;
const CLOSED = 'classes.invite.large.closed';

const dialog = (cls: Partial<ClassDetail> = {}) => (
    <JoinQrDialog cls={{ ...CLS, ...cls }} onClose={mocks.onClose} />
);

// jsdom has no canvas. Every row reads back as `row`, repeated.
const stubCanvas = (row: number[], blob: Blob | null) => {
    const context = new Proxy(
        {},
        {
            get: (_, key) =>
                key === 'getImageData'
                    ? (_x: number, _y: number, width: number) => ({
                          data: Uint8ClampedArray.from(
                              { length: width * 4 },
                              (_v, i) =>
                                  i % 4 === 3
                                      ? 255
                                      : row[Math.floor(i / 4) % row.length]!
                          ),
                      })
                    : () => {},
            set: () => true,
        }
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
        context as never
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) =>
        cb(blob)
    );
};

const PNG = new Blob(['png'], { type: 'image/png' });

const download = () =>
    fireEvent.click(
        screen.getByRole('button', { name: 'classes.invite.large.download' })
    );

beforeEach(() => {
    mocks.refetch.mockReset();
    mocks.onClose.mockReset();
    mocks.downloadFile.mockReset();
    mocks.toast.error.mockReset();
    stubCanvas([0, 255], PNG);
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('JoinQrDialog', () => {
    it('shows the class name, QR code, code and address', () => {
        render(dialog());
        expect(
            screen.getByRole('dialog', {
                name: 'classes.join.title:{"name":"Biology: 1/2"}',
            })
        ).toBeTruthy();
        expect(
            screen.getByRole('img', {
                name: 'classes.invite.qrAlt:{"name":"Biology: 1/2"}',
            })
        ).toBeTruthy();
        expect(screen.getByText('ABCD-EFGH')).toBeTruthy();
        expect(screen.getByText(ADDRESS)).toBeTruthy();
        expect(screen.queryByText(CLOSED)).toBeNull();
    });

    it('closes with Close and with Escape', () => {
        render(dialog());
        fireEvent.click(screen.getByRole('button', { name: 'buttons.close' }));
        fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
        expect(mocks.onClose).toHaveBeenCalledTimes(2);
    });

    it('says when the code is off or expired', () => {
        const { rerender } = render(dialog({ joinCodeEnabled: false }));
        expect(screen.getByText(CLOSED)).toBeTruthy();
        rerender(dialog());
        expect(screen.queryByText(CLOSED)).toBeNull();
        rerender(
            dialog({
                joinCodeExpiresAt: new Date(Date.now() - 1000).toISOString(),
            })
        );
        expect(screen.getByText(CLOSED)).toBeTruthy();
    });

    it('checks for a new code and notices an expiry while open', () => {
        vi.useFakeTimers();
        const { rerender, unmount } = render(
            dialog({
                joinCodeExpiresAt: new Date(Date.now() + 20_000).toISOString(),
            })
        );
        expect(mocks.refetch).toHaveBeenCalledTimes(1);
        expect(screen.queryByText(CLOSED)).toBeNull();
        act(() => {
            vi.advanceTimersByTime(30_000);
        });
        expect(mocks.refetch).toHaveBeenCalledTimes(2);
        expect(screen.getByText(CLOSED)).toBeTruthy();
        rerender(dialog({ joinCode: 'JKMNPQRS' }));
        expect(screen.getByText('JKMN-PQRS')).toBeTruthy();
        unmount();
        vi.advanceTimersByTime(60_000);
        expect(mocks.refetch).toHaveBeenCalledTimes(2);
    });

    it('prints a poster on every click, and removes it on close', async () => {
        const print = vi.spyOn(window, 'print').mockImplementation(() => {});
        const { unmount } = render(
            dialog({ joinCodeExpiresAt: '2999-05-04T12:00:00.000Z' })
        );
        const poster = () => document.querySelector('.qz-print-only');
        expect(poster()).toBeNull();
        const button = screen.getByRole('button', {
            name: 'classes.invite.large.print',
        });
        print.mockImplementation(() => {
            expect(poster()).not.toBeNull();
        });
        fireEvent.click(button);
        await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
        const text = poster()!.textContent;
        expect(text).toContain('Biology: 1/2');
        expect(text).toContain('ABCD-EFGH');
        expect(text).toContain(ADDRESS);
        expect(text).toContain('2999');
        expect(text).toContain('classes.invite.large.posterHelp');
        fireEvent.click(button);
        await waitFor(() => expect(print).toHaveBeenCalledTimes(2));
        unmount();
        expect(poster()).toBeNull();
    });

    it('downloads the QR code under a safe file name', () => {
        render(dialog());
        download();
        expect(mocks.downloadFile).toHaveBeenCalledWith(
            PNG,
            'Quizaroni_Biology_ 1_2_QR.png',
            'image/png'
        );
        expect(mocks.toast.error).not.toHaveBeenCalled();
    });

    it.each([
        ['makes no image', [0, 255], null],
        ['reads back blank', [255], PNG],
        ['reads back noise', [90, 180, 130, 60, 210], PNG],
    ])('reports a failed download when the canvas %s', (_, row, blob) => {
        stubCanvas(row, blob);
        render(dialog());
        download();
        expect(mocks.downloadFile).not.toHaveBeenCalled();
        expect(mocks.toast.error).toHaveBeenCalledWith(
            'classes.invite.large.downloadFailed'
        );
    });
});
