import React from 'react';
import '/app/globals.css';
import '/app/release-theme.css';
import {createRoot} from 'react-dom/client';
import {FinanceAmountForm,FinanceAmounts,FinanceAmountSubmit,FinanceTransactionReview} from '/app/components/FinanceAmounts.tsx';
const tehran=new URLSearchParams(location.search).has('tehran');
const accounts=[{id:'A',name:'صندوق الف',balance:1000},{id:'B',name:'بانک ب',balance:500}];
createRoot(document.getElementById('root')).render(<FinanceAmountForm className="finance-edit-form" accounts={accounts} independentLedger={tehran} previous={{accountId:'A',debit:400,credit:0}} onSubmit={e=>{e.preventDefault();window.submitted=Object.fromEntries(new FormData(e.currentTarget));}}>{!tehran&&<select name="accountId" defaultValue="A"><option value="A">صندوق الف</option><option value="B">بانک ب</option></select>}<input name="transactionDate" defaultValue="1405/08/05"/><input name="counterparty" defaultValue="طرف الف"/><FinanceAmounts debit={tehran?0:400} credit={tehran?400:0} paymentOnly={tehran}/><FinanceTransactionReview independentLedger={tehran}/><FinanceAmountSubmit className="primary">ثبت گردش</FinanceAmountSubmit></FinanceAmountForm>);
