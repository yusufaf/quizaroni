import { Box, Typography } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import type { TextbookChapter } from '@quizaroni/shared-types';

type Props = {
    cards: TextbookChapter['cards'];
    id?: string;
    sx?: SxProps<Theme>;
};

const ChapterCards = ({ cards, id, sx }: Props) => (
    <Box
        component="dl"
        id={id}
        lang="en"
        sx={[
            { m: 0, overflowWrap: 'anywhere' },
            ...(Array.isArray(sx) ? sx : [sx]),
        ]}
    >
        {cards.map(({ term, definition }, index) => (
            <Box key={index} sx={{ py: 0.75 }}>
                <Typography component="dt" variant="body2" fontWeight={600}>
                    {term}
                </Typography>
                <Typography component="dd" variant="body2" sx={{ m: 0 }}>
                    {definition}
                </Typography>
            </Box>
        ))}
    </Box>
);

export default ChapterCards;
