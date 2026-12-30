// @vitest-environment jsdom
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import {
    BRANDING_STORAGE_KEY,
    useBranding,
    useBrandingToEdit,
    useUpdateBranding,
} from './brandingAPI';

const LOGO = 'data:image/png;base64,AAAA';
const OLD = { name: 'Old name', logo: null };
const NEW = { name: 'XYZ School District', logo: LOGO };
const EMPTY = { name: null, logo: null };

const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status });

const fetchMock = vi.fn<typeof fetch>();

const render = () => {
    // The app's default stale time, which would hide an undated cached copy.
    const client = new QueryClient({
        defaultOptions: { queries: { staleTime: 300_000 } },
    });
    return renderHook(
        () => ({ branding: useBranding(), update: useUpdateBranding() }),
        {
            wrapper: ({ children }: { children: ReactNode }) => (
                <QueryClientProvider client={client}>
                    {children}
                </QueryClientProvider>
            ),
        }
    );
};

const stored = () => JSON.parse(localStorage.getItem(BRANDING_STORAGE_KEY)!);

beforeEach(() => {
    localStorage.clear();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('useBrandingToEdit', () => {
    it('asks again even when the header has a recent answer', async () => {
        const client = new QueryClient({
            defaultOptions: { queries: { staleTime: 300_000 } },
        });
        client.setQueryData(['instance', 'branding'], OLD);
        fetchMock.mockResolvedValue(respond(NEW));
        const { result } = renderHook(() => useBrandingToEdit(), {
            wrapper: ({ children }: { children: ReactNode }) => (
                <QueryClientProvider client={client}>
                    {children}
                </QueryClientProvider>
            ),
        });
        expect(result.current.isFetchedAfterMount).toBe(false);
        await waitFor(() =>
            expect(result.current.isFetchedAfterMount).toBe(true)
        );
        expect(result.current.data).toEqual(NEW);
    });
});

describe('useBranding', () => {
    it('shows the cached copy, then a newer answer', async () => {
        localStorage.setItem(BRANDING_STORAGE_KEY, JSON.stringify(OLD));
        fetchMock.mockResolvedValue(respond(NEW));
        const { result } = render();
        expect(result.current.branding).toEqual(OLD);
        await waitFor(() => expect(result.current.branding).toEqual(NEW));
        expect(stored()).toEqual(NEW);
    });

    it('keeps the cached copy while the server is out of reach', async () => {
        localStorage.setItem(BRANDING_STORAGE_KEY, JSON.stringify(NEW));
        fetchMock.mockRejectedValue(new TypeError('offline'));
        const { result } = render();
        await waitFor(() => expect(fetchMock).toHaveBeenCalled());
        expect(result.current.branding).toEqual(NEW);
    });

    it.each(['{', '{"name":1}', '{"name":"X","logo":"https://x.test/a.png"}'])(
        'ignores an unusable cached copy: %s',
        async (raw) => {
            localStorage.setItem(BRANDING_STORAGE_KEY, raw);
            fetchMock.mockResolvedValue(respond(NEW));
            const { result } = render();
            expect(result.current.branding).toEqual(EMPTY);
            await waitFor(() => expect(result.current.branding).toEqual(NEW));
        }
    );

    it('works when storage is full or blocked', async () => {
        const refuse = () => {
            throw new DOMException('no', 'QuotaExceededError');
        };
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse);
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
        fetchMock.mockResolvedValue(respond(NEW));
        const { result } = render();
        await waitFor(() => expect(result.current.branding).toEqual(NEW));
    });

    it('shows and caches what was saved', async () => {
        fetchMock.mockResolvedValueOnce(respond(OLD));
        const { result } = render();
        await waitFor(() => expect(result.current.branding).toEqual(OLD));
        fetchMock.mockResolvedValueOnce(respond(NEW));
        await act(() =>
            result.current.update.mutateAsync({ name: NEW.name, logo: 'AAAA' })
        );
        await waitFor(() => expect(result.current.branding).toEqual(NEW));
        expect(stored()).toEqual(NEW);
        const [url, init] = fetchMock.mock.calls[1]!;
        expect(url).toBe('/api/admin/branding');
        expect(init?.method).toBe('PUT');
    });
});
