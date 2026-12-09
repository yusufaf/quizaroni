import { useSyncExternalStore } from 'react';
import {
    getCardProgressVersion,
    subscribeCardProgress,
} from 'state/local/cardProgressChanges';

// Changes whenever card progress is written or reset, for effects that load it.
export function useCardProgressVersion(): number {
    return useSyncExternalStore(subscribeCardProgress, getCardProgressVersion);
}
