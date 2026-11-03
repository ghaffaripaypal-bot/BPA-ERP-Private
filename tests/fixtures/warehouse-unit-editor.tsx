import {useState, type ComponentProps} from 'react';
import {createRoot} from 'react-dom/client';
import {WarehouseView} from '../../app/components/workspaces/WarehouseView';
import '../../app/globals.css';
import '../../app/release-theme.css';
type WarehouseFixtureData = Omit<ComponentProps<typeof WarehouseView>, 'onChanged' | 'activeSection'>;
declare global {
  interface Window {
    __warehouseUnitData: WarehouseFixtureData;
  }
}
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local fixture only');
function Fixture(){
  const [data,setData]=useState<WarehouseFixtureData>(window.__warehouseUnitData);
  return <main className="content" style={{padding:16}}><WarehouseView {...data} activeSection="catalog" onChanged={next=>setData(value=>({...value,...next}))}/></main>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
