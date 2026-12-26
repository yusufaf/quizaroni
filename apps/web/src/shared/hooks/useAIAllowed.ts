import type { Studyset } from 'shared/types';
import { useAIChatEnabled } from 'state/api/aiAPI';

/**
 * Whether the AI assistant can be used on a set. OpenStax doesn't allow its
 * books in AI tools, so a set with textbook credits never can.
 */
const useAIAllowed = ({ credits }: Pick<Studyset, 'credits'>): boolean =>
    useAIChatEnabled() === true && !credits?.length;

export default useAIAllowed;
