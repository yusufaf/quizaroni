import { Delete as DeleteIcon } from '@mui/icons-material';
import { IconButton, Tooltip, Typography } from '@mui/material';
import { styled } from '@mui/material/styles';
import ClipButtons from 'components/CardMedia/ClipButtons';
import { useTranslation } from 'react-i18next';
import type { CardFileMetadata } from 'shared/types';
import { fileKind } from 'shared/utilities/cardFiles';
import { formatBytes } from 'utilities/general';

const Container = styled('div')(({ theme }) => ({
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    maxWidth: '100%',
    padding: '0 0.5rem',
    borderRadius: '0.5rem',
    border: `1px solid ${theme.palette.divider}`,
}));

type Props = {
    file: CardFileMetadata;
    onDelete: (fileKey: string) => void;
};

/** A clip, or a file this version can't show, in the editor. */
const FilePreview = ({ file, onDelete }: Props) => {
    const { t } = useTranslation();
    const label = t('create.deleteFile', { name: file.name });
    return (
        <Container>
            {fileKind(file) === 'audio' && <ClipButtons clips={[file]} />}
            <div style={{ minWidth: 0 }}>
                <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                    {file.name}
                </Typography>
                <Typography variant="caption">
                    {fileKind(file) === 'audio'
                        ? formatBytes(file.size)
                        : t('cardAudio.unsupported')}
                </Typography>
            </div>
            <Tooltip title={label}>
                <IconButton
                    aria-label={label}
                    onClick={() => onDelete(file.key)}
                >
                    <DeleteIcon />
                </IconButton>
            </Tooltip>
        </Container>
    );
};

export default FilePreview;
