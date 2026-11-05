import {createRoot} from 'react-dom/client';
import {AssemblyModuleDefinitions} from '../../app/components/AssemblyModuleDefinitions';
import '../../app/globals.css';
import '../../app/release-theme.css';
const userId=new URLSearchParams(location.search).get('user')||'fixture-manager';
createRoot(document.getElementById('root')!).render(<main dir="rtl" style={{padding:16,maxWidth:1100,margin:'auto'}}><AssemblyModuleDefinitions userId={userId}/></main>);
