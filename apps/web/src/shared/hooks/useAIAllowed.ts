import { allowsAI } from '@quizaroni/shared-types';
import type { Studyset } from 'shared/types';
import { useAIChatEnabled } from 'state/api/aiAPI';

/** Whether the AI assistant can be used on a set. */
const useAIAllowed = ({ credits }: Pick<Studyset, 'credits'>): boolean =>
    useAIChatEnabled() === true && allowsAI(credits);

export default useAIAllowed;
