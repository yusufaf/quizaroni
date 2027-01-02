// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { toast } from 'react-toastify';
import { SUBJECT_IDS } from '@quizaroni/shared-types';
import { PublishStudysetError } from 'state/api/studysetsAPI';
import { Studyset } from 'shared/types';
import PublishDialog from './PublishDialog';

const theme = createTheme();
const ID = '11111111-1111-4111-8111-111111111111';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: object) => (o ? `${k} ${JSON.stringify(o)}` : k),
    }),
}));

// Mocked wholesale: the real react-router-dom can't load under React 18 here
// (see ImportCardsModal.test.tsx). AppStyles only uses Link for styling.
vi.mock('react-router-dom', () => ({
    Link: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));

vi.mock('react-toastify', () => ({
    toast: {
        success: vi.fn(),
        error: vi.fn(),
        POSITION: { BOTTOM_LEFT: 'bottom-left' },
    },
}));

const account = vi.hoisted(() => ({
    username: 'turtles' as string | null,
    profile: undefined as
        | { availability: string; everEnabled: boolean }
        | undefined,
}));
vi.mock('state/api/usersAPI', () => ({
    useGetUser: () => ({ data: { user: { username: account.username } } }),
}));
vi.mock('state/api/publicProfileAPI', () => ({
    useOwnPublicProfile: () => ({ data: account.profile }),
}));

const publishMock = vi.fn();
const unpublishMock = vi.fn();
let publishPending = false;
vi.mock('state/api/studysetsAPI', async () => ({
    ...(await vi.importActual('state/api/studysetsAPI')),
    usePublishStudyset: () => ({
        mutate: publishMock,
        isPending: publishPending,
    }),
    useUnpublishStudyset: () => ({ mutate: unpublishMock, isPending: false }),
}));

const makeStudyset = (overrides: Partial<Studyset> = {}) =>
    ({
        studysetUUID: ID,
        metadata: { publiclyViewable: false },
        ...overrides,
    }) as unknown as Studyset;

const renderDialog = (studyset = makeStudyset()) => {
    const onClose = vi.fn();
    render(
        <ThemeProvider theme={theme}>
            <PublishDialog open onClose={onClose} studyset={studyset} />
        </ThemeProvider>
    );
    return { onClose };
};

const subjectSelect = () =>
    screen.getByLabelText('publish.subjectLabel') as HTMLSelectElement;

describe('PublishDialog', () => {
    beforeEach(() => {
        publishMock.mockReset();
        unpublishMock.mockReset();
        publishPending = false;
        account.username = 'turtles';
        account.profile = undefined;
    });

    it('says which name the set is shown under', () => {
        renderDialog();
        expect(screen.getByText('turtles').parentElement?.textContent).toBe(
            'publicProfile:publish.shownAs turtles'
        );
        cleanup();
        account.username = null;
        renderDialog();
        expect(screen.getByText('explore:community.anonymous')).toBeTruthy();
    });

    describe('offers a public profile', () => {
        const publishIt = (studyset?: Studyset) => {
            publishMock.mockImplementation((_input, { onSuccess }) =>
                onSuccess()
            );
            const { onClose } = renderDialog(studyset);
            fireEvent.change(subjectSelect(), { target: { value: 'math' } });
            fireEvent.click(
                screen.getByRole('button', {
                    name: /^publish\.(publish|update)$/,
                })
            );
            return { onClose };
        };
        const invite = () => screen.queryByText('publicProfile:publish.invite');

        it.each(['ok', 'needs_username'])(
            'after a first publish by someone who never had one (%s)',
            (availability) => {
                account.profile = { availability, everEnabled: false };
                const { onClose } = publishIt();
                expect(invite()).toBeTruthy();
                expect(screen.getByRole('status').textContent).toContain(
                    'publicProfile:publish.published'
                );
                expect(onClose).not.toHaveBeenCalled();
                fireEvent.click(
                    screen.getByRole('button', { name: 'buttons.close' })
                );
                expect(onClose).toHaveBeenCalled();
            }
        );

        it.each([
            { availability: 'ok', everEnabled: true },
            { availability: 'server_off', everEnabled: false },
            { availability: 'made_by_teacher', everEnabled: false },
            { availability: 'taken_down', everEnabled: false },
        ])('but not to someone with $availability, $everEnabled', (profile) => {
            account.profile = profile;
            const { onClose } = publishIt();
            expect(invite()).toBeNull();
            expect(onClose).toHaveBeenCalled();
        });

        it('but not when only the subject changed', () => {
            account.profile = { availability: 'ok', everEnabled: false };
            const { onClose } = publishIt(
                makeStudyset({
                    metadata: { publiclyViewable: true },
                } as Partial<Studyset>)
            );
            expect(invite()).toBeNull();
            expect(onClose).toHaveBeenCalled();
        });
    });

    it('shows the disclosure and every subject, and needs a subject to publish', () => {
        renderDialog();

        expect(screen.getByText('publish.disclosure')).toBeTruthy();
        for (const id of SUBJECT_IDS) {
            expect(
                screen.getByRole('option', { name: `subjects.${id}` })
            ).toBeTruthy();
        }
        const publishButton = screen.getByRole('button', {
            name: 'publish.publish',
        });
        expect((publishButton as HTMLButtonElement).disabled).toBe(true);

        fireEvent.change(subjectSelect(), { target: { value: 'math' } });
        expect((publishButton as HTMLButtonElement).disabled).toBe(false);

        fireEvent.click(publishButton);
        expect(publishMock).toHaveBeenCalledWith(
            { studysetUUID: ID, subject: 'math' },
            expect.anything()
        );
    });

    it('shows the gate errors the server returns and stays open', () => {
        publishMock.mockImplementation((_vars, options) =>
            options.onError(
                new PublishStudysetError(400, [
                    { code: 'notEnoughCards', required: 4, actual: 2 },
                ])
            )
        );
        const { onClose } = renderDialog();

        fireEvent.change(subjectSelect(), { target: { value: 'math' } });
        fireEvent.click(
            screen.getByRole('button', { name: 'publish.publish' })
        );

        expect(
            screen.getByText(
                'publish.errors.notEnoughCards {"required":4,"actual":2}'
            )
        ).toBeTruthy();
        expect(onClose).not.toHaveBeenCalled();
    });

    it.each([
        [
            400,
            { code: 'tooManyPublished', max: 100 },
            'publish.errors.tooManyPublished {"max":100}',
        ],
        [
            429,
            { code: 'publishRateLimited' },
            'publish.errors.publishRateLimited',
        ],
    ] as const)(
        'shows a publish limit (%i) and stays open',
        (status, error, text) => {
            publishMock.mockImplementation((_vars, options) =>
                options.onError(new PublishStudysetError(status, [error]))
            );
            const { onClose } = renderDialog();

            fireEvent.change(subjectSelect(), { target: { value: 'math' } });
            fireEvent.click(
                screen.getByRole('button', { name: 'publish.publish' })
            );

            expect(screen.getByText(text)).toBeTruthy();
            expect(onClose).not.toHaveBeenCalled();
        }
    );

    it('offers Unpublish for a published set', () => {
        renderDialog(
            makeStudyset({
                subject: 'math',
                metadata: { publiclyViewable: true } as Studyset['metadata'],
            })
        );

        expect(subjectSelect().value).toBe('math');
        fireEvent.click(
            screen.getByRole('button', { name: 'publish.unpublish' })
        );
        expect(unpublishMock).toHaveBeenCalledWith(
            { studysetUUID: ID },
            expect.anything()
        );
    });

    it.each([
        ['publish.unpublishSuccess', undefined],
        ['publish.unpublishSuccessLinkOn', 'ab'.repeat(16)],
    ])('says %s after unpublishing', (text, shareToken) => {
        unpublishMock.mockImplementation((_vars, options) =>
            options.onSuccess()
        );
        renderDialog(
            makeStudyset({
                shareToken,
                metadata: { publiclyViewable: true } as Studyset['metadata'],
            })
        );
        fireEvent.click(
            screen.getByRole('button', { name: 'publish.unpublish' })
        );
        expect(toast.success).toHaveBeenCalledWith(text, expect.anything());
    });

    it('disables both actions while a request is pending', () => {
        publishPending = true;
        renderDialog(
            makeStudyset({
                subject: 'math',
                metadata: { publiclyViewable: true } as Studyset['metadata'],
            })
        );

        const update = screen.getByRole('button', { name: 'publish.update' });
        const unpublish = screen.getByRole('button', {
            name: 'publish.unpublish',
        });
        expect((update as HTMLButtonElement).disabled).toBe(true);
        expect((unpublish as HTMLButtonElement).disabled).toBe(true);
    });

    it('says which license a set with textbook credits is shared under', () => {
        const by = { license: 'CC BY 4.0' };
        const shareAlike = { license: 'CC BY-NC-SA 4.0' };
        const note = (credits?: object[]) => {
            cleanup();
            renderDialog(makeStudyset({ credits } as Partial<Studyset>));
            return screen.queryByText(/publish.licenseNote/)?.textContent;
        };
        expect(note()).toBeUndefined();
        expect(note([by])).toContain('"CC BY 4.0"');
        expect(note([by, shareAlike])).toContain('"CC BY-NC-SA 4.0"');
    });

    it("can't publish under two licenses that can't be combined", () => {
        renderDialog(
            makeStudyset({
                subject: 'languages',
                credits: [
                    { license: 'CC BY-SA 4.0' },
                    { license: 'CC BY-NC-SA 4.0' },
                ],
            } as Partial<Studyset>)
        );
        expect(screen.getByText('publish.errors.licenseConflict')).toBeTruthy();
        const button = screen.getByRole('button', { name: 'publish.publish' });
        expect((button as HTMLButtonElement).disabled).toBe(true);
    });
});
