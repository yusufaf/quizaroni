import { useTranslation } from 'react-i18next';
import { PRINT_LAYOUTS } from 'shared/constants';
import type { Card, PrintConfig } from 'shared/types';
import { creditsOf, creditText } from './creditList';

type Props = {
    cards: Card[];
    settings: PrintConfig;
};

const PrintCredits = ({ cards, settings }: Props) => {
    const { t } = useTranslation();
    // The grid layout prints no images.
    if (!settings.includeFiles || settings.layout === PRINT_LAYOUTS.GRID) {
        return null;
    }
    const credits = creditsOf(cards);
    if (credits.length === 0) return null;

    return (
        <section style={{ overflowWrap: 'anywhere', fontSize: '0.875rem' }}>
            <h2>{t('imageCredit.listTitle')}</h2>
            <p>{t('imageCredit.resized')}</p>
            {credits.map(({ cardNumber, credit, fileURL }) => (
                <p key={`${cardNumber}-${fileURL}`}>
                    <strong>
                        {t('imageCredit.card', { number: cardNumber })}
                    </strong>{' '}
                    {creditText(credit)}
                    {credit.licenseUrl && (
                        <>
                            <br />
                            {credit.licenseUrl}
                        </>
                    )}
                    <br />
                    {credit.sourceUrl}
                </p>
            ))}
        </section>
    );
};

export default PrintCredits;
