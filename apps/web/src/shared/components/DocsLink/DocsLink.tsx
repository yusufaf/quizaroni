import { useTranslation } from 'react-i18next';
import { DOCS_URL } from 'shared/constants';
import { VisuallyHidden } from 'shared/components/VisuallyHidden/VisuallyHidden';

export const docsUrl = (path = '') => `${DOCS_URL}${path}`;

// The docs are English-only and open in a new tab, so a link out of a study
// session doesn't replace it. Pass href on its own, next to these: lint can't
// see an href inside a spread.
export const docsLinkProps = {
    target: '_blank',
    rel: 'noopener noreferrer',
    hrefLang: 'en',
} as const;

// Goes inside the link, so screen readers announce the new tab.
export const NewTabHint = () => {
    const { t } = useTranslation();
    return <VisuallyHidden> {t('nav.opensInNewTab')}</VisuallyHidden>;
};
