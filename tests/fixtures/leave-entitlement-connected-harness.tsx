import {createRoot} from 'react-dom/client';
import {PayrollView} from '../../app/components/workspaces/WorkspaceViews';
import '../../app/globals.css';
import '../../app/appearance.css';
import '../../app/release-theme.css';
import '../../app/design-system.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
createRoot(document.getElementById('root')!).render(<main className="content" style={{padding:16}}><PayrollView initialTab="leaves" leaveOnly/></main>);
