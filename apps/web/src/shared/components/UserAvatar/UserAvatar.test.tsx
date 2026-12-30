// @vitest-environment jsdom
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import { act, render } from '@testing-library/react';
import UserAvatar from './UserAvatar';

const PICTURE = '/api/files/avatars/u1/picture';

let data: unknown;
vi.mock('state/api/usersAPI', () => ({ useGetUser: () => ({ data }) }));

const userWith = (metadata: object) => ({
    user: { username: 'yara', email: 'yara@example.com', metadata },
});

describe('UserAvatar', () => {
    // MUI loads the picture through its own Image to notice a failure.
    let probes: { onerror?: () => void }[];

    beforeEach(() => {
        probes = [];
        vi.stubGlobal(
            'Image',
            class {
                onerror?: () => void;
                constructor() {
                    probes.push(this);
                }
            }
        );
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('shows the picture', () => {
        data = userWith({ avatar: { type: 'upload', value: PICTURE } });
        const { container } = render(<UserAvatar size={2} />);
        expect(container.querySelector('img')?.getAttribute('src')).toBe(
            PICTURE
        );
        expect(container.textContent).toBe('');
    });

    it('shows the initial without a picture', () => {
        data = userWith({});
        const { container } = render(<UserAvatar size={2} />);
        expect(container.querySelector('img')).toBeNull();
        expect(container.textContent).toBe('Y');
    });

    it('shows the initial when the picture fails to load', () => {
        data = userWith({ avatar: { type: 'upload', value: PICTURE } });
        const { container } = render(<UserAvatar size={2} />);
        act(() => probes.forEach((probe) => probe.onerror?.()));
        expect(container.querySelector('img')).toBeNull();
        expect(container.textContent).toBe('Y');
    });

    it('shows a person icon until the user has loaded', () => {
        data = undefined;
        const { container } = render(<UserAvatar size={2} />);
        expect(
            container.querySelector('[data-testid="PersonIcon"]')
        ).toBeTruthy();
    });
});
