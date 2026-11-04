import {createRoot} from 'react-dom/client';
import {DailyWorkReports} from '../../app/sections/DailyWorkReports';
import '../../app/globals.css';
import '../../app/release-theme.css';

if(location.hostname!=='127.0.0.1')throw Error('Local fixture only');
const response=await fetch('/api/auth/me');
const {user}=await response.json();
if(!response.ok||!user)throw Error('Synthetic session required');
createRoot(document.getElementById('root')!).render(<main className="content" style={{maxWidth:1400,margin:'auto',padding:16}}><DailyWorkReports user={user}/></main>);
