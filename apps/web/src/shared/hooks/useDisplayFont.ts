import { useTranslation } from 'react-i18next';
import { BODY_FONT, DISPLAY_FONT } from 'shared/theme/fonts';

/** For headlines we write ourselves, not for anything a person typed. */
export const useDisplayFont = () => {
    const { i18n } = useTranslation();
    // The display font has no Japanese letters.
    return i18n?.resolvedLanguage === 'ja'
        ? { fontFamily: BODY_FONT, fontWeight: 800 }
        : { fontFamily: DISPLAY_FONT, fontWeight: 400 };
};
