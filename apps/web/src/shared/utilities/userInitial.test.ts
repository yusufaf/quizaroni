import { describe, expect, it } from 'vite-plus/test';
import { getUserInitial } from './userInitial';

describe('getUserInitial', () => {
    it.each([
        ['the username', { username: 'yara', email: 'b@x.co' }, 'Y'],
        [
            'the email without a username',
            { username: '', email: 'b@x.co' },
            'B',
        ],
        ['a whole emoji', { username: '🍝pasta', email: 'b@x.co' }, '🍝'],
        ['nothing when both are empty', { username: '', email: '' }, undefined],
    ])('uses %s', (_, user, expected) => {
        expect(getUserInitial(user)).toBe(expected);
    });
});
