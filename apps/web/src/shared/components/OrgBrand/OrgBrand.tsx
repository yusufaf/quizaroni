import { Box, Typography } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import { VisuallyHidden } from 'shared/components/VisuallyHidden/VisuallyHidden';
import { type Branding, useBranding } from 'state/api/brandingAPI';

type ViewProps = {
    branding: Branding;
    /** Shorten the name to two small lines, for the header. */
    compact?: boolean;
    /** Show only the logo; screen readers still get the name. */
    hideName?: boolean;
    /** For aria-labelledby, on the name. */
    nameId?: string;
    sx?: SxProps<Theme>;
};

export const OrgBrandView = ({
    branding: { name, logo },
    compact = false,
    hideName = false,
    nameId,
    sx,
}: ViewProps) => {
    if (!name) return null;
    return (
        <Box
            sx={[
                { display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 },
                ...(Array.isArray(sx) ? sx : [sx]),
            ]}
        >
            {logo && (
                <Box
                    component="img"
                    src={logo}
                    // The name is always there too.
                    alt=""
                    sx={(theme) => ({
                        height: 32,
                        maxWidth: 96,
                        flexShrink: 0,
                        objectFit: 'contain',
                        // Logos are mostly made for white paper: a navy one
                        // would vanish on a dark theme.
                        ...(theme.palette.mode === 'dark' && {
                            bgcolor: 'common.white',
                            borderRadius: 0.5,
                            p: '2px',
                        }),
                    })}
                />
            )}
            {logo && hideName ? (
                <VisuallyHidden id={nameId}>{name}</VisuallyHidden>
            ) : (
                <Typography
                    component="span"
                    id={nameId}
                    dir="auto"
                    title={compact ? name : undefined}
                    sx={{
                        fontWeight: 600,
                        textAlign: 'start',
                        overflowWrap: 'anywhere',
                        ...(compact && {
                            fontSize: '0.875rem',
                            lineHeight: 1.25,
                            maxWidth: '16rem',
                            display: '-webkit-box',
                            WebkitBoxOrient: 'vertical',
                            WebkitLineClamp: 2,
                            overflow: 'hidden',
                        }),
                    }}
                >
                    {name}
                </Typography>
            )}
        </Box>
    );
};

/** Whose server this is. Nothing on servers that haven't set it. */
const OrgBrand = (props: Omit<ViewProps, 'branding'>) => (
    <OrgBrandView branding={useBranding()} {...props} />
);

export default OrgBrand;
