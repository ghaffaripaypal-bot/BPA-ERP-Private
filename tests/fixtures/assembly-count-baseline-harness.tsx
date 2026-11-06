import {createRoot} from 'react-dom/client';
import {AssemblyCountBaselinePanel} from '../../app/components/workspaces/AssemblyCountBaselinePanel';
import '../../app/globals.css';
createRoot(document.getElementById('root')!).render(<main dir="rtl" style={{padding:16}}><AssemblyCountBaselinePanel userId="fixture-user" zeroCountId="fixture-zero" zeroCountNo="IC-FIXTURE-ZERO" warehouseId="fixture-warehouse" canApprove={!location.search.includes('readonly')} onApplied={async()=>{}}/></main>);
