import { type ComponentProps, useState } from 'react';
import type { SortSlot } from 'views/Create/CardSorting';
import NewCardInput from 'views/Create/NewCardInput/NewCardInput';
import { useImageSearchEnabled } from 'state/api/imagesAPI';
import { useGetUser } from 'state/api/usersAPI';

type Props = Omit<
    ComponentProps<typeof NewCardInput>,
    'confirmsDeletes' | 'imageSearchEnabled' | 'slot'
>;

/** One card input with what the editor would give it, outside the editor. */
const TestCardInput = (props: Props) => {
    const [slot] = useState<SortSlot>({
        card: null,
        handle: null,
        at: props.index,
    });
    const { data } = useGetUser();
    return (
        <NewCardInput
            {...props}
            confirmsDeletes={() =>
                data?.user?.metadata?.confirmDestructiveActions !== false
            }
            imageSearchEnabled={useImageSearchEnabled()}
            slot={slot}
        />
    );
};

export default TestCardInput;
