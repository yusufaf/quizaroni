import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const NAMED_COLOR_USE_MAX = 100;

type NamedColorUseStore = {
    // Names of the colors each account used on this device, last used first.
    byUser: Record<string, string[]>;
    recordUse: (userId: string, name: string) => void;
};

// The order of the named colors in the card color picker.
export const useNamedColorUse = create<NamedColorUseStore>()(
    persist(
        (set) => ({
            byUser: {},
            recordUse: (userId, name) =>
                set(({ byUser }) => ({
                    byUser: {
                        ...byUser,
                        [userId]: [
                            name,
                            ...(byUser[userId] ?? []).filter(
                                (used) => used !== name
                            ),
                        ].slice(0, NAMED_COLOR_USE_MAX),
                    },
                })),
        }),
        {
            name: 'named-color-use',
            version: 1,
            partialize: ({ byUser }) => ({ byUser }),
        }
    )
);
