// @vitest-environment jsdom
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { toast } from 'react-toastify';
import { GITHUB_NEW_ISSUE_URL } from 'shared/constants';
import { HttpError } from 'state/api/apiClient';
import { useGlobalStore } from 'state/stores/global';
import FeedbackDialog from './FeedbackDialog';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('react-toastify', () => ({
    toast: { success: vi.fn(), error: vi.fn() },
}));

type MutateOptions = {
    onSuccess?: () => void;
    onError?: (err: unknown) => void;
};
const mutate = vi.fn<(message: string, o: MutateOptions) => void>();
vi.mock('state/api/feedbackAPI', () => ({
    useSendFeedback: () => ({ mutate, isPending: false }),
}));

const field = () =>
    screen.getByRole<HTMLTextAreaElement>('textbox', {
        name: 'feedbackDialog.label',
    });
const submit = () =>
    screen.getByRole<HTMLButtonElement>('button', { name: 'buttons.submit' });

beforeEach(() => {
    useGlobalStore.setState({ feedbackDialogOpen: true });
});

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

describe('FeedbackDialog', () => {
    it('keeps Submit disabled until there is text', () => {
        render(<FeedbackDialog />);
        expect(submit().disabled).toBe(true);
        fireEvent.change(field(), { target: { value: '   ' } });
        expect(submit().disabled).toBe(true);
        fireEvent.change(field(), { target: { value: 'Hi' } });
        expect(submit().disabled).toBe(false);
    });

    it('sends the trimmed text, thanks the user and closes', () => {
        mutate.mockImplementation((_m, o) => o.onSuccess?.());
        render(<FeedbackDialog />);
        fireEvent.change(field(), {
            target: { value: '  The timer is too fast.  ' },
        });
        fireEvent.click(submit());
        expect(mutate.mock.calls[0]![0]).toBe('The timer is too fast.');
        expect(toast.success).toHaveBeenCalledWith('feedbackDialog.sent');
        expect(useGlobalStore.getState().feedbackDialogOpen).toBe(false);
    });

    it('keeps the text when the server limits the user', () => {
        mutate.mockImplementation((_m, o) =>
            o.onError?.(new HttpError(429, 'Too many'))
        );
        render(<FeedbackDialog />);
        fireEvent.change(field(), { target: { value: 'Hi' } });
        fireEvent.click(submit());
        expect(toast.error).toHaveBeenCalledWith('feedbackDialog.rateLimited');
        expect(useGlobalStore.getState().feedbackDialogOpen).toBe(true);
        expect(field().value).toBe('Hi');
    });

    it('keeps the text when the send fails', () => {
        mutate.mockImplementation((_m, o) =>
            o.onError?.(new HttpError(502, 'Bad gateway'))
        );
        render(<FeedbackDialog />);
        fireEvent.change(field(), { target: { value: 'Hi' } });
        fireEvent.click(submit());
        expect(toast.error).toHaveBeenCalledWith('feedbackDialog.failed');
        expect(field().value).toBe('Hi');
    });

    it('links to a new GitHub issue in a new tab', () => {
        render(<FeedbackDialog />);
        const link = screen.getByRole('link', {
            name: /feedbackDialog\.reportBug/,
        });
        expect(link.getAttribute('href')).toBe(GITHUB_NEW_ISSUE_URL);
        expect(link.getAttribute('target')).toBe('_blank');
        expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    });
});
