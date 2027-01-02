import { Link, Tooltip, Typography } from '@mui/material';
import {
    FooterPaper,
    StyledFooter,
    FooterLeft,
    SocialIconButton,
} from './styles';
import { GitHub } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import {
    docsLinkProps,
    docsUrl,
    NewTabHint,
} from 'shared/components/DocsLink/DocsLink';

const Footer = () => {
    const { t } = useTranslation();
    // Set only in the hosted image's build: the policy covers quizaroni.com,
    // not other people's servers.
    const privacyUrl = import.meta.env.VITE_PRIVACY_URL;

    return (
        <StyledFooter>
            <FooterPaper elevation={0} square>
                <FooterLeft>
                    <Typography variant="body2">
                        {t('footer.copyright')}
                    </Typography>
                    <Link
                        variant="body2"
                        color="inherit"
                        href={docsUrl()}
                        {...docsLinkProps}
                    >
                        {t('nav.docs')}
                        <NewTabHint />
                    </Link>
                    <Link
                        variant="body2"
                        color="inherit"
                        href={docsUrl('/whats-new/')}
                        {...docsLinkProps}
                    >
                        {t('nav.whatsNew')}
                        <NewTabHint />
                    </Link>
                    {privacyUrl && (
                        <Link
                            variant="body2"
                            color="inherit"
                            href={privacyUrl}
                            {...docsLinkProps}
                        >
                            {t('footer.privacy')}
                            <NewTabHint />
                        </Link>
                    )}
                </FooterLeft>
                <Tooltip title="GitHub">
                    <SocialIconButton
                        href="https://github.com/yusufaf/quizaroni"
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="GitHub"
                    >
                        <GitHub />
                    </SocialIconButton>
                </Tooltip>
            </FooterPaper>
        </StyledFooter>
    );
};

export default Footer;
