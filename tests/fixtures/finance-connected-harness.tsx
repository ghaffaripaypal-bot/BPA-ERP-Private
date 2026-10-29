import {createRoot} from 'react-dom/client';
import {FinanceCounterpartiesPanel} from '../../app/components/FinanceCounterparties';
import '../../app/globals.css';
import '../../app/design-system.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
createRoot(document.getElementById('root')!).render(<main className="content"><FinanceCounterpartiesPanel/></main>);
