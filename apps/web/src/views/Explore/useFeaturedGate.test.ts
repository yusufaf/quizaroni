// @vitest-environment jsdom
import { describe, expect, it } from 'vite-plus/test';
import { renderHook } from '@testing-library/react';
import { useFeaturedGate, type FeaturedQueryState } from './useFeaturedGate';

const pending: FeaturedQueryState = {
    isSuccess: false,
    isError: false,
};

const renderGate = (featured: FeaturedQueryState, searching: boolean) =>
    renderHook(
        (props: { featured: FeaturedQueryState; searching: boolean }) =>
            useFeaturedGate(props.featured, props.searching),
        { initialProps: { featured, searching } }
    );

describe('useFeaturedGate', () => {
    it('stays closed while Featured is still loading', () => {
        const { result } = renderGate(pending, false);
        expect(result.current).toBe(false);
    });

    it('opens once Featured loads', () => {
        const { result, rerender } = renderGate(pending, false);
        rerender({
            featured: { ...pending, isSuccess: true },
            searching: false,
        });
        expect(result.current).toBe(true);
    });

    it('opens when Featured fails', () => {
        const { result, rerender } = renderGate(pending, false);
        rerender({
            featured: { ...pending, isError: true },
            searching: false,
        });
        expect(result.current).toBe(true);
    });

    it('opens straight away when the page loads with a search', () => {
        const { result } = renderGate(pending, true);
        expect(result.current).toBe(true);
    });

    it('stays open when a search is cleared and Featured starts loading', () => {
        const { result, rerender } = renderGate(pending, true);
        rerender({ featured: pending, searching: false });
        expect(result.current).toBe(true);
    });

    it('stays open if Featured later refetches', () => {
        const { result, rerender } = renderGate(
            { ...pending, isSuccess: true },
            false
        );
        rerender({ featured: pending, searching: false });
        expect(result.current).toBe(true);
    });
});
