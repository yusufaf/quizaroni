import { useTranslation } from 'react-i18next';
import useBrowserTitle from 'hooks/useBrowserTitle';
import { LazyMotion, domAnimation } from 'framer-motion';
import Closing from './sections/Closing';
import Hero from './sections/Hero';
import ImportDeck from './sections/ImportDeck';
import ModePicker from './sections/ModePicker';
import SelfHost from './sections/SelfHost';

// Landing is in the entry chunk: m.* with domAnimation leaves out drag,
// layout and the rest of framer-motion.
const Landing = () => {
    const { t } = useTranslation();
    useBrowserTitle(t('pageTitles.landing'));

    return (
        <LazyMotion features={domAnimation} strict>
            <Hero />
            <ModePicker />
            <ImportDeck />
            <SelfHost />
            <Closing />
        </LazyMotion>
    );
};

export default Landing;
