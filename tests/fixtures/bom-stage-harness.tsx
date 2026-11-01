import React from 'react';import {createRoot} from 'react-dom/client';
import {ProductionSupplyPanel} from '../../app/components/ProductionSupplyPanel';
import '../../app/globals.css';import '../../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
window.fetch=async input=>{if(String(input)!=='/api/material-needs')throw Error('Only local readonly supply is allowed');return Response.json((window as any).__bomStageData);};
createRoot(document.getElementById('root')!).render(<main style={{maxWidth:1200,padding:16,margin:'auto'}}><ProductionSupplyPanel/></main>);
