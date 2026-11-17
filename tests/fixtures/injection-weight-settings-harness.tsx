import {createRoot} from 'react-dom/client';
import {MasterDefinitionsView} from '../../app/components/workspaces/MasterDefinitionsView';
import {FormDraftProvider} from '../../app/components/FormDraft';
import '../../app/globals.css';
import '../../app/release-theme.css';
const limited=new URLSearchParams(location.search).has('limited');
const user={id:'fixture-owner',username:'owner',displayName:'مالک آزمایشی',roleTitle:'ممیز جامع سامانه',email:'',mobile:'',isActive:true,permissions:[{roleTitle:'ممیز جامع سامانه',viewId:'admin',canView:1,canEdit:0,canRecord:0,canApprove:0},{roleTitle:'ممیز جامع سامانه',viewId:'admin:system-owner',canView:limited?0:1,canEdit:0,canRecord:0,canApprove:0},{roleTitle:'ممیز جامع سامانه',viewId:'master-definitions',canView:1,canEdit:1,canRecord:1,canApprove:0}]};
createRoot(document.getElementById('root')!).render(<FormDraftProvider userId="fixture-owner"><main dir="rtl"><MasterDefinitionsView currentUser={user}/></main></FormDraftProvider>);
