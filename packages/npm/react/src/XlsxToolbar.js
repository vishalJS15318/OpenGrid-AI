import React,{useRef,useState} from 'react';
import {createXlsxAdapter} from '@opengrid-ai/core';
/** SheetJS is injected by the application; this package does not bundle a spreadsheet parser. */
export function XlsxToolbar({rows,columns,onImport,XLSX}) {
 const input=useRef(null),[error,setError]=useState('');
 async function importFile(file){try{setError('');if(!XLSX)throw Error('Provide the SheetJS XLSX module');const buffer=await file.arrayBuffer();onImport?.(createXlsxAdapter(XLSX).import(buffer));}catch(e){setError(e.message);}}
 function exportFile(){try{if(!XLSX)throw Error('Provide the SheetJS XLSX module');const bytes=createXlsxAdapter(XLSX).export(rows,columns);const blob=new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='opengrid.xlsx';a.click();URL.revokeObjectURL(url);setError('');}catch(e){setError(e.message);}}
 return React.createElement('div',{className:'og-xlsx-tools'},React.createElement('button',{type:'button',onClick:exportFile},'Export XLSX'),React.createElement('button',{type:'button',onClick:()=>input.current?.click()},'Import XLSX'),React.createElement('input',{ref:input,type:'file',accept:'.xlsx,.xls',hidden:true,onChange:e=>{const f=e.target.files?.[0];if(f)importFile(f);e.target.value='';}}),error&&React.createElement('small',{role:'alert'},error));
}
