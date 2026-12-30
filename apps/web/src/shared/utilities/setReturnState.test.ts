import { expect, test } from 'vite-plus/test';
import { setReturnState } from './setReturnState';

test.each([
    ['/view/abc', { from: '/view/abc' }],
    ['/study/abc/flashcards', { from: '/view/abc' }],
    ['/textbooks', { from: '/textbooks' }],
    ['/textbooks/algae/4', { from: '/textbooks/algae/4' }],
    ['/explore', undefined],
    ['/', undefined],
])('%s', (pathname, state) => {
    expect(setReturnState({ pathname, state: null })).toEqual(state);
});

test.each(['/login', '/signup', '/signUp'])('%s keeps the way back', (pathname) => {
    const state = { from: '/view/abc' };
    expect(setReturnState({ pathname, state })).toBe(state);
});
