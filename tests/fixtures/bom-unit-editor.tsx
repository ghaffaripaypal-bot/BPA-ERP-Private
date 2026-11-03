import {useState, type ComponentProps} from 'react';
import {createRoot} from 'react-dom/client';
import {BomView} from '../../app/components/workspaces/BomView';
import '../../app/globals.css';
import '../../app/release-theme.css';
type BomFixtureData = Pick<ComponentProps<typeof BomView>,
  'currentUser' | 'products' | 'revisions' | 'lines' | 'catalogItems'>;
declare global {
  interface Window {
    __bomUnitData: BomFixtureData;
  }
}
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local fixture only');
function Fixture(){
  const [data,setData]=useState<BomFixtureData>(window.__bomUnitData);
  const refresh = async () => {
    const response = await fetch('/api/catalog');
    const next = await response.json() as BomFixtureData;
    setData(next);
  };
  return <main className="content" style={{padding:16}}><BomView {...data} loading={false} loadError="" onRetry={()=>{}} onChanged={refresh}/></main>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
