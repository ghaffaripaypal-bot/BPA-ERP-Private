import {createRoot} from 'react-dom/client';
import Home from '../../app/page';
import '../../app/globals.css';
import '../../app/release-theme.css';

if(location.hostname!=='127.0.0.1')throw Error('Local synthetic fixture only');
createRoot(document.getElementById('root')!).render(<Home/>);
