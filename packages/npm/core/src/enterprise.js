// Enterprise primitives: deterministic, dependency-free, and safe-by-default.
import { evaluateFormula } from './index.js';

export function compileFormulaColumns(rows, formulas) {
  const keys=Object.keys(formulas), deps={};
  for(const key of keys) deps[key]=[...String(formulas[key]).matchAll(/\[([A-Za-z_][A-Za-z0-9_]*)\]/g)].map(m=>m[1]).filter(x=>keys.includes(x));
  const order=[],visiting=new Set(),visited=new Set();
  function visit(k){if(visiting.has(k))throw new Error('Circular formula dependency: '+k);if(visited.has(k))return;visiting.add(k);for(const d of deps[k])visit(d);visiting.delete(k);visited.add(k);order.push(k);}
  keys.forEach(visit);
  return rows.map(row=>{const out={...row};for(const key of order)out[key]=evaluateFormula(formulas[key],out);return out;});
}
export function groupRows(rows,field,aggregates={}) {
  const groups=new Map();
  for(const row of rows){const key=row[field]??null;const id=JSON.stringify(key);if(!groups.has(id))groups.set(id,{key,rows:[],count:0,aggregates:{}});const g=groups.get(id);g.rows.push(row);g.count++;}
  for(const g of groups.values())for(const [name,spec] of Object.entries(aggregates)){const vals=g.rows.map(r=>Number(r[spec.field])).filter(Number.isFinite);const op=spec.op??'sum';g.aggregates[name]=op==='count'?g.rows.length:op==='avg'?(vals.length?vals.reduce((a,b)=>a+b,0)/vals.length:null):op==='min'?(vals.length?Math.min(...vals):null):op==='max'?(vals.length?Math.max(...vals):null):vals.reduce((a,b)=>a+b,0);}
  return [...groups.values()];
}
export function pivotRows(rows,{rowField,columnField,valueField,aggregate='sum'}={}) {
  const cols=[...new Set(rows.map(r=>String(r[columnField]??'')))].sort();
  const map=new Map();
  for(const r of rows){const k=String(r[rowField]??'');if(!map.has(k))map.set(k,{[rowField]:r[rowField]});const v=map.get(k),n=Number(r[valueField]);if(!Number.isFinite(n))continue;const old=Number(v[r[columnField]]??(aggregate==='min'?Infinity:aggregate==='max'?-Infinity:0));v[String(r[columnField]??'')]=aggregate==='count'?Number(v[String(r[columnField])]??0)+1:aggregate==='avg'?((Number(v[String(r[columnField]+'__sum')]??0)+n)/(Number(v[String(r[columnField]+'__count')]??0)+1)):aggregate==='min'?Math.min(old,n):aggregate==='max'?Math.max(old,n):old+n;if(aggregate==='avg'){v[String(r[columnField]+'__sum')]=Number(v[String(r[columnField]+'__sum')]??0)+n;v[String(r[columnField]+'__count')]=Number(v[String(r[columnField]+'__count')]??0)+1;}}
  const result=[...map.values()];for(const r of result)for(const c of cols)if(aggregate==='avg'&&r[c+'__count'])r[c]=r[c+'__sum']/r[c+'__count'];for(const r of result)for(const c of cols){delete r[c+'__sum'];delete r[c+'__count'];if(r[c]===Infinity||r[c]===-Infinity)r[c]=null;}return {columns:[rowField,...cols],rows:result};
}
export function createGridStore(initialRows=[],{getRowId=r=>r.id,maxHistory=100,onAudit}={}) {
  let rows=initialRows.map(r=>({...r})),undo=[],redo=[];
  const snapshot=()=>rows.map(r=>({...r}));
  function record(action,before,after,meta){undo.push({before,after,action,meta});if(undo.length>maxHistory)undo.shift();redo=[];onAudit?.({action,meta,at:new Date().toISOString()});}
  return {
    getRows:()=>snapshot(),
    updateCell(id,field,value){const i=rows.findIndex(r=>getRowId(r)===id);if(i<0)throw Error('Row not found');const before=snapshot();rows[i]={...rows[i],[field]:value};record('cell.update',before,snapshot(),{id,field});return snapshot();},
    replaceRows(next){const before=snapshot();rows=next.map(r=>({...r}));record('rows.replace',before,snapshot(),{});return snapshot();},
    undo(){const op=undo.pop();if(!op)return snapshot();redo.push(op);rows=op.before.map(r=>({...r}));onAudit?.({action:'undo',meta:{originalAction:op.action},at:new Date().toISOString()});return snapshot();},
    redo(){const op=redo.pop();if(!op)return snapshot();undo.push(op);rows=op.after.map(r=>({...r}));onAudit?.({action:'redo',meta:{originalAction:op.action},at:new Date().toISOString()});return snapshot();},
    canUndo:()=>undo.length>0,canRedo:()=>redo.length>0
  };
}
export function normalizeColumns(columns) {
  return columns.map((c,index)=>({...c,order:Number.isInteger(c.order)?c.order:index,width:Math.max(60,Math.min(1200,Number(c.width)||160)),pinned:['left','right'].includes(c.pinned)?c.pinned:null,hidden:Boolean(c.hidden)})).sort((a,b)=>a.order-b.order);
}
export function virtualWindow({count,scrollTop=0,viewportHeight=500,rowHeight=36,overscan=5}) {
  const size=Math.max(1,rowHeight),start=Math.max(0,Math.floor(scrollTop/size)-overscan),end=Math.min(count,Math.ceil((scrollTop+viewportHeight)/size)+overscan);
  return {start,end,offsetTop:start*size,totalHeight:count*size};
}
export function validateAiFormulaResponse(payload,allowedColumns=[]) {
  if(!payload||typeof payload!=='object'||typeof payload.formula!=='string')throw Error('AI response must contain a formula string');
  const formula=payload.formula.trim();if(formula.length>500||!/^=?[\d\s.[\]A-Za-z_()+*/-]+$/.test(formula))throw Error('AI formula contains unsupported syntax');
  const refs=[...formula.matchAll(/\[([A-Za-z_][A-Za-z0-9_]*)\]/g)].map(m=>m[1]);
  for(const ref of refs)if(!allowedColumns.includes(ref))throw Error('AI formula references an unknown column: '+ref);
  return {formula:formula.startsWith('=')?formula:'='+formula,explanation:typeof payload.explanation==='string'?payload.explanation.slice(0,2000):''};
}
export function canAccess(user,action,resource='grid') {
  const roles=user?.roles??[user?.role].filter(Boolean),rules=user?.permissions??{};
  if(rules[resource]?.includes?.(action)||rules['*']?.includes?.(action))return true;
  const defaults={admin:['read','create','update','delete','export','audit'],editor:['read','create','update','export'],viewer:['read']};
  return roles.some(role=>(defaults[role]??[]).includes(action));
}
export function createXlsxAdapter(XLSX) {
  if(!XLSX?.utils||!XLSX?.write||!XLSX?.read)throw Error('Pass a compatible SheetJS XLSX module');
  return {
    export(rows,columns,{sheetName='Data'}={}){const data=[columns.map(c=>c.headerName??c.field),...rows.map(r=>columns.map(c=>r[c.field]??null))];const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(data),sheetName);return XLSX.write(wb,{bookType:'xlsx',type:'array'});},
    import(buffer){const wb=XLSX.read(buffer,{type:'array'}),ws=wb.Sheets[wb.SheetNames[0]];return XLSX.utils.sheet_to_json(ws,{defval:null});}
  };
}
