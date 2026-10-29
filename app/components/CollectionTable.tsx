"use client";
import {ReportChart,type TableChart} from './ReportChart';
import {useWorkbookRows} from './useWorkbookRows';
import {downloadErpWorkbook} from '../lib/erp-workbook.mjs';
import { Children, cloneElement, isValidElement, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react';
import {flushSync} from 'react-dom';
import {tableWindow,spreadsheetCell,defaultTableSort} from '../lib/ui-feedback.mjs';

function text(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (isValidElement<{children?: ReactNode}>(node)) return text(node.props.children);
  return Children.toArray(node).map(text).join(' ');
}

// React component children are not necessarily the rendered cell (e.g. <bdi>).
// Explicit values also keep status guidance and secondary dates out of sorting.
function cellText(node: ReactNode): string {
  if(isValidElement<{'data-sort-value'?:string|number}>(node) && node.props['data-sort-value'] !== undefined)
    return String(node.props['data-sort-value']);
  return text(node);
}
type Element = ReactElement<{children?: ReactNode; colSpan?: number; className?: string; 'data-chart-key'?:string}>;

/** Read-only collections only: never paginate a form whose rows are submitted together. */
export function CollectionTable({children, label = 'فهرست', onExport,initialQuery='',loading=false,error='',compactMobile=false,pageSize=25,searchable=true,numberRows=false,rowOffset=0,onExportResults,chart}: {children: ReactNode; label?: string; onExport?: () => void;initialQuery?:string;loading?:boolean;error?:string;compactMobile?:boolean;pageSize?:number;searchable?:boolean;numberRows?:boolean;rowOffset?:number;onExportResults?:()=>void;chart?:TableChart}) {
  const id = useId();
  const tableRef=useRef<HTMLTableElement>(null);
  const [query, setQuery] = useState(initialQuery);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<{column: number; direction: number;type?:string} | null>(null);
  const [printing, setPrinting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [expanded,setExpanded]=useState<Set<string>>(new Set());
  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    window.addEventListener('beforeprint',before); window.addEventListener('afterprint',after);
    return () => {window.removeEventListener('beforeprint',before);window.removeEventListener('afterprint',after);};
  },[]);
  const sections = Children.toArray(children).filter(isValidElement) as Element[];
  const head = sections.find(node => node.type === 'thead');
  const body = sections.find(node => node.type === 'tbody');
  const headingRow = Children.toArray(head?.props.children).find(isValidElement) as Element | undefined;
  const headings = Children.toArray(headingRow?.props.children).filter(isValidElement) as Element[];
  const rows = Children.toArray(body?.props.children).filter(isValidElement) as Element[];
  const dataRows = rows.filter(row => !Children.toArray(row.props.children).some(cell => isValidElement<{colSpan?: number}>(cell) && (cell.props.colSpan || 0) > 1));
  const model = dataRows.map(node => ({node, text: text(node), cells: Children.toArray(node.props.children).map(text), sortCells: Children.toArray(node.props.children).map(cellText)}));
  const cardRow = (node:Element,ordinal:number) => {
    const key=String(node.key),open=expanded.has(key);
    const cells=Children.toArray(node.props.children).map((cell,column) => isValidElement(cell) ? cloneElement(cell as Element,{...{'data-label':text(headings[column])},key:column,...(numberRows&&column===0?{children:(rowOffset+ordinal+1).toLocaleString('fa-IR')}: {})}) : cell);
    if(compactMobile)cells.push(<td key="detail-toggle" className="report-more-cell" data-label="جزئیات"><button type="button" className="secondary" aria-expanded={open} onClick={()=>setExpanded(previous=>{const next=new Set(previous);if(next.has(key))next.delete(key);else next.add(key);return next;})}>{open?'بستن جزئیات':'نمایش جزئیات'}</button></td>);
    return cloneElement(node,{className:[node.props.className,open?'report-expanded':''].filter(Boolean).join(' '),children:cells});
  };
  const activeSort=sort||defaultTableSort(headings.map(text));
  const windowed = tableWindow(model, query, activeSort, page, Math.max(1, Math.min(100, Math.floor(pageSize) || 25))) as {matched: typeof model; visible: typeof model; page: number; pageCount: number};
  useWorkbookRows(tableRef,{headings:headings.map(text),rows:windowed.matched.map(row=>row.cells)});
  const exportRows = async () => {
    setExportError('');
    try {
      const XLSX = await import('xlsx-js-style');
      const captions=headings.map(text);
      const sheet = XLSX.utils.aoa_to_sheet([captions, ...windowed.matched.map(row => row.cells.map((value,column)=>spreadsheetCell(captions[column],value)))]);
      sheet['!cols'] = headings.map(() => ({wch: 24}));
      for (const key of Object.keys(sheet).filter(key => !key.startsWith('!'))) {
        sheet[key].s = {font: {name:'Vazir',sz:11},alignment:{horizontal:'right',vertical:'center',wrapText:true}};
        if(sheet[key].t==='n'){sheet[key].z='#,##0.###';sheet[key].s.numFmt='#,##0.###';}
        if(typeof sheet[key].v === 'string' && /^[=+@-]/.test(sheet[key].v)) sheet[key].t = 's';
      }
      const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book,sheet,'فهرست');
      book.Workbook = {Views: [{RTL:true}]};
      await downloadErpWorkbook(XLSX,book,`${label.replace(/[\\/:*?"<>|]/g,'-')}.xlsx`);
    } catch {setExportError('دریافت اکسل انجام نشد؛ دوباره تلاش کنید.');}
  };
  if(loading||error)return null;
  return <div className="collection-table">
    <div className="collection-tools no-print">
      {searchable&&<label htmlFor={id}>جست‌وجو در {label}<input id={id} type="search" value={query} placeholder="نام، شماره یا شرح…" onChange={event => {setQuery(event.target.value);setPage(1);}}/></label>}
      <span role="status">{windowed.matched.length.toLocaleString('fa-IR')} از {dataRows.length.toLocaleString('fa-IR')} ردیف</span>
      <button type="button" className="secondary" disabled={!windowed.matched.length} onClick={() => onExportResults?onExportResults():void exportRows()}>اکسل نتایج جست‌وجو</button>
      {onExport && <button type="button" className="secondary" onClick={onExport}>اکسل کامل فهرست</button>}
    </div>
    <div className="table-sort-controls no-print"><label htmlFor={`${id}-sort`}>مرتب‌سازی {label}</label><select id={`${id}-sort`} value={activeSort?.column??''} onChange={e=>{const column=Number(e.target.value),name=text(headings[column]);setSort({column,type:/تاریخ/.test(name)?'date':undefined,direction:/تاریخ/.test(name)?-1:1});setPage(1);}}><option value="" disabled>انتخاب ستون</option>{headings.map((cell,column)=>{const name=text(cell);return name&&!/عملیات|اقدام|تاریخچه|پیوست/.test(name)?<option key={column} value={column}>{name}</option>:null;})}</select><button type="button" disabled={!activeSort} onClick={()=>{if(activeSort)setSort({...activeSort,direction:-activeSort.direction});setPage(1);}}>{activeSort?.direction===-1?'نزولی ↓':'صعودی ↑'}</button></div>
    {exportError && <p className="form-error" role="alert">{exportError}</p>}
    {chart&&<ReportChart title={chart.title} series={chart.series} basis={chart.basis} points={windowed.matched.flatMap(row=>{const point=chart.rows[row.node.props['data-chart-key']||''];return point?[point]:[];})}/>}
    <table ref={tableRef} className="mobile-card-table" aria-label={label}>
      {head && <thead><tr>{headings.map((cell, column) => {
        const name = text(cell);
        const sortable = name && !/عملیات|اقدام|تاریخچه|پیوست/.test(name);
        return cloneElement(cell, {key: column, ...{'scope':'col','aria-sort': activeSort?.column === column ? activeSort.direction === 1 ? 'ascending' : 'descending' : undefined}, children: sortable ? <button className="table-sort" type="button" onClick={() => {setSort({column,type:/تاریخ/.test(name)?'date':undefined,direction:activeSort?.column===column?-activeSort.direction:/تاریخ/.test(name)?-1:1});setPage(1);}}>{cell.props.children}<span aria-hidden="true">{activeSort?.column === column ? activeSort.direction === 1 ? ' ↑' : ' ↓' : ' ↕'}</span></button> : cell.props.children});
      })}{compactMobile&&<th className="report-more-cell" scope="col">جزئیات</th>}</tr></thead>}
      <tbody>{dataRows.length ? windowed.visible.length ? windowed.visible.map((row,index) => cardRow(row.node,(windowed.page-1)*pageSize+index)) : <tr><td colSpan={headings.length || 1} className="empty-cell">ردیفی با این جست‌وجو پیدا نشد.</td></tr> : rows}</tbody>
    </table>
    {windowed.pageCount > 1 && <nav className="collection-pages no-print" aria-label={`صفحه‌های ${label}`}>
      <button type="button" className="secondary" disabled={windowed.page <= 1} onClick={() => setPage(windowed.page - 1)}>صفحه قبل</button>
      <span>صفحه {windowed.page.toLocaleString('fa-IR')} از {windowed.pageCount.toLocaleString('fa-IR')}</span>
      <button type="button" className="secondary" disabled={windowed.page >= windowed.pageCount} onClick={() => setPage(windowed.page + 1)}>صفحه بعد</button>
    </nav>}
    {printing && <table className="collection-print-table" aria-hidden="true"><thead>{headingRow}</thead><tbody>{windowed.matched.map(row => row.node)}</tbody></table>}
  </div>;
}
