import {createRoot} from 'react-dom/client';
import {InjectionWeightEntry} from '../../app/components/InjectionWeightEntry';
import {FormDraftProvider} from '../../app/components/FormDraft';
import '../../app/globals.css';
import '../../app/release-theme.css';
createRoot(document.getElementById('root')!).render(<FormDraftProvider userId="fixture-owner"><main dir="rtl" style={{padding:16,maxWidth:1100,margin:'auto'}}><InjectionWeightEntry /></main></FormDraftProvider>);
