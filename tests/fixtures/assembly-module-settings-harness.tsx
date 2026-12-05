import {createRoot} from 'react-dom/client';
import {AssemblyModuleDefinitions} from '../../app/components/AssemblyModuleDefinitions';
import '../../app/globals.css';
import '../../app/release-theme.css';
const params=new URLSearchParams(location.search),userId=params.get('user')||'fixture-manager';
createRoot(document.getElementById('root')!).render(<main dir="rtl" style={{padding:16,maxWidth:1100,margin:'auto'}}><AssemblyModuleDefinitions userId={userId} productTree={params.get('tree')==='1'}/></main>);
