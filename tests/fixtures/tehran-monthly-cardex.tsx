import {createRoot} from 'react-dom/client';
import {TehranMonthlyCardex} from '../../app/sections/TehranMonthlyCardex';
import '../../app/globals.css';
import '../../app/release-theme.css';
if(location.hostname!=='127.0.0.1')throw Error('Local synthetic fixture only');
const allowed=!location.search.includes('deny');
const user={id:'SYN-REPORTER',accessResolved:true,permissions:[{viewId:'reports',canView:1,canRecord:0,canEdit:0,canApprove:0,canExport:Number(allowed),canPrint:Number(allowed)}]};
const root=document.getElementById('root');if(!root)throw Error('Synthetic root missing');
createRoot(root).render(<main className="content"><TehranMonthlyCardex user={user}/></main>);
