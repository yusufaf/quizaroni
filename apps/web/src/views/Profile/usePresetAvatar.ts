import { useEffect, useRef, useState } from 'react';
import type { User } from 'shared/types';
import { useUpdateUserMetadata } from 'state/api/usersAPI';

/**
 * Whether visitors see this account's picture. The server draws it from a
 * preset's name, which pictures chosen before there were profiles don't carry,
 * so this finds the preset by comparing pictures and saves its name. A saved
 * name is trusted: DiceBear may draw it differently by now. Undefined while it
 * looks.
 */
export const usePresetAvatar = ({ userUUID, metadata }: User) => {
    const avatar = metadata.avatar;
    const { mutate } = useUpdateUserMetadata();
    const [found, setFound] = useState<{
        value: string;
        matches: boolean;
    } | null>(null);
    const savedFor = useRef<string | null>(null);
    const value = avatar?.type === 'dicebear' ? avatar.value : undefined;
    const preset = avatar?.preset;

    useEffect(() => {
        if (!value || preset) return;
        let current = true;
        void (async () => {
            const { generateDiceBearUrl, getAvatarPresets } =
                await import('shared/utilities/avatarUtils');
            if (!current) return;
            const match = getAvatarPresets(userUUID).find(
                ({ style, seed }) => generateDiceBearUrl(style, seed) === value
            );
            setFound({ value, matches: match !== undefined });
            // Once per picture, so a failed save isn't tried over and over.
            if (!match || savedFor.current === value) return;
            savedFor.current = value;
            mutate({
                updates: {
                    avatar: { type: 'dicebear', value, preset: match.id },
                },
            });
        })();
        return () => {
            current = false;
        };
    }, [mutate, preset, userUUID, value]);

    if (!value) return false;
    if (preset) return true;
    return found?.value === value ? found.matches : undefined;
};
