import SetCredit from 'components/SetCredit/SetCredit';
import type { Studyset } from 'shared/types';

/**
 * A set's textbook credit, inside a study page. Each page is its own
 * full-height scroller, so a line outside it would sit below the screen.
 */
const StudyCredit = ({ credits }: Pick<Studyset, 'credits'>) => (
    <SetCredit
        compact
        credits={credits}
        sx={{ flexShrink: 0, px: '1rem', pt: '0.5rem', textAlign: 'center' }}
    />
);

export default StudyCredit;
