import type { User } from 'shared/types';

export const getUserInitial = (
    user: Pick<User, 'username' | 'email'>
): string | undefined =>
    // Array.from keeps an emoji or other surrogate pair whole.
    Array.from(user.username || user.email || '')[0]?.toUpperCase();
