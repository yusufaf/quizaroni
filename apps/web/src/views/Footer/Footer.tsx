import { Link, Tooltip, Typography } from '@mui/material';
import {
    FooterPaper,
    StyledFooter,
    FooterLeft,
    FooterRight,
    SocialIconButton,
} from './styles';
import { GitHub, LinkedIn } from '@mui/icons-material';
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
                <FooterRight>
                    <Typography variant="body2" sx={{ mr: 1 }}>
                        {t('footer.socials')}
                    </Typography>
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
                    <Tooltip title="LinkedIn">
                        <SocialIconButton
                            href="https://www.linkedin.com/in/yusuf-afzal/"
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="LinkedIn"
                        >
                            <LinkedIn />
                        </SocialIconButton>
                    </Tooltip>
                </FooterRight>
            </FooterPaper>
        </StyledFooter>
    );
};

export default Footer;
