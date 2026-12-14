// Enterprise primitives: deterministic, dependency-free, and safe-by-default.
import { tokenizeFormula } from './formula.js';

function numericValue(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
export function groupRows(rows,field,aggregates={}) {
  const groups=new Map();
  for(const row of rows){const key=row[field]??null;const id=JSON.stringify(key);if(!groups.has(id))groups.set(id,{key,rows:[],count:0,aggregates:{}});const g=groups.get(id);g.rows.push(row);g.count++;}
  for(const g of groups.values())for(const [name,spec] of Object.entries(aggregates)){const vals=g.rows.map(r=>numericValue(r[spec.field])).filter(v=>v!==null);const op=spec.op??'sum';g.aggregates[name]=op==='count'?g.rows.length:op==='avg'?(vals.length?vals.reduce((a,b)=>a+b,0)/vals.length:null):op==='min'?(vals.length?Math.min(...vals):null):op==='max'?(vals.length?Math.max(...vals):null):vals.reduce((a,b)=>a+b,0);}
  return [...groups.values()];
}
const PIVOT_OPS = ['sum', 'avg', 'count', 'min', 'max'];

function emptyMetric() {
  return { sum: 0, count: 0, min: Infinity, max: -Infinity };
}

function addMetric(metric, value) {
  metric.sum += value;
  metric.count += 1;
  metric.min = Math.min(metric.min, value);
  metric.max = Math.max(metric.max, value);
}

function addToCell(cells, key, value) {
  let metric = cells.get(key);
  if (!metric) {
    metric = emptyMetric();
    cells.set(key, metric);
  }
  addMetric(metric, value);
}

function metricValue(metric, op) {
  if (!metric || metric.count === 0) return null;
  switch (op) {
    case 'count':
      return metric.count;
    case 'min':
      return metric.min;
    case 'max':
      return metric.max;
    case 'avg':
      return metric.sum / metric.count;
    default:
      return metric.sum;
  }
}

function comparePivotLabels(a, b) {
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const order = String(a[index] ?? '').localeCompare(String(b[index] ?? ''), undefined, {
      numeric: true,
    });
    if (order !== 0) return order;
  }
  return 0;
}

/**
 * Pivot rows with one or more row fields, column fields and value measures.
 *
 * Backwards compatible with `pivotRows(rows, { rowField, columnField,
 * valueField })`. Advanced options:
 *   rowFields: ['region', 'category']    multi-level rows
 *   columnFields: ['status']            composite column headings
 *   valueFields: [
 *     { field: 'revenue', aggregate: 'sum', label: 'Revenue' },
 *     { field: 'units', aggregate: 'avg', label: 'Avg units' },
 *   ]
 *   includeSubtotals: true              one subtotal row per row prefix
 *
 * Totals are computed from the raw metrics, so an average subtotal is a true
 * average across the child rows rather than an average of averages.
 */
export function pivotRows(rows, options = {}) {
  const rowFields = options.rowFields ?? (options.rowField ? [options.rowField] : []);
  const columnFields = options.columnFields ?? (options.columnField ? [options.columnField] : []);
  if (rowFields.length === 0 || columnFields.length === 0) {
    throw new Error('pivotRows requires at least one row field and one column field');
  }
  const aggregate = PIVOT_OPS.includes(options.aggregate) ? options.aggregate : 'sum';
  const rawValues = options.valueFields ?? (options.valueField ? [options.valueField] : []);
  if (rawValues.length === 0) throw new Error('pivotRows requires at least one value field');
  const valueSpecs = rawValues.map((value) =>
    typeof value === 'string'
      ? { field: value, aggregate, label: value }
      : {
          field: value.field,
          aggregate: PIVOT_OPS.includes(value.aggregate) ? value.aggregate : aggregate,
          label: value.label ?? value.field,
        },
  );
  const single = rawValues.length === 1;
  const separator = options.separator ?? ' / ';
  const valueKey = (columnKey, spec) => (single ? columnKey : `${columnKey} (${spec.label})`);
  const labelsOf = (row, fields) => fields.map((field) => String(row?.[field] ?? ''));

  const columnKeys = new Set();
  const buckets = new Map();
  const prefixBuckets = new Map();
  const grand = new Map();

  for (const row of rows) {
    const labels = labelsOf(row, rowFields);
    const rowKey = JSON.stringify(labels);
    let bucket = buckets.get(rowKey);
    if (!bucket) {
      bucket = { labels, cells: new Map() };
      buckets.set(rowKey, bucket);
    }
    const columnKey = labelsOf(row, columnFields).join(separator);
    columnKeys.add(columnKey);

    const targets = [bucket];
    for (let depth = 1; depth < rowFields.length; depth += 1) {
      const prefixKey = depth + '|' + JSON.stringify(labels.slice(0, depth));
      let prefix = prefixBuckets.get(prefixKey);
      if (!prefix) {
        prefix = { depth, labels: labels.slice(0, depth), cells: new Map() };
        prefixBuckets.set(prefixKey, prefix);
      }
      targets.push(prefix);
    }

    for (const spec of valueSpecs) {
      const value = numericValue(row?.[spec.field]);
      if (value === null) continue;
      const key = valueKey(columnKey, spec);
      for (const target of targets) addToCell(target.cells, key, value);
      addToCell(grand, key, value);
    }
  }

  const sortedColumns = [...columnKeys].sort(comparePivotLabels);
  const valueColumns = [];
  for (const columnKey of sortedColumns) {
    for (const spec of valueSpecs) {
      valueColumns.push({
        key: valueKey(columnKey, spec),
        columnKey,
        field: spec.field,
        aggregate: spec.aggregate,
        label: spec.label,
      });
    }
  }
  const measureColumns = valueColumns.map((column) => column.key);
  const columns =
    single && rowFields.length === 1
      ? [rowFields[0], ...sortedColumns]
      : [...rowFields, ...measureColumns];

  const cellsFor = (cells) => {
    const out = {};
    for (const column of valueColumns) out[column.key] = metricValue(cells.get(column.key), column.aggregate);
    return out;
  };

  const result = [];
  const emittedPrefixes = new Set();
  const sortedBuckets = [...buckets.values()].sort((a, b) => comparePivotLabels(a.labels, b.labels));
  for (const bucket of sortedBuckets) {
    if (options.includeSubtotals) {
      for (let depth = 1; depth < rowFields.length; depth += 1) {
        const prefixKey = depth + '|' + JSON.stringify(bucket.labels.slice(0, depth));
        const prefix = prefixBuckets.get(prefixKey);
        if (!prefix || emittedPrefixes.has(prefixKey)) continue;
        emittedPrefixes.add(prefixKey);
        const subtotal = {};
        rowFields.forEach((field, index) => {
          if (index < depth) subtotal[field] = prefix.labels[index];
        });
        subtotal.__subtotal = true;
        subtotal.__depth = depth;
        Object.assign(subtotal, cellsFor(prefix.cells));
        result.push(subtotal);
      }
    }
    const out = {};
    rowFields.forEach((field, index) => {
      out[field] = bucket.labels[index];
    });
    if (options.includeSubtotals && rowFields.length > 1) {
      out.__subtotal = false;
      out.__depth = rowFields.length;
    }
    Object.assign(out, cellsFor(bucket.cells));
    result.push(out);
  }

  const totals = {};
  for (const column of valueColumns) {
    totals[column.key] = metricValue(grand.get(column.key), column.aggregate);
  }

  return {
    columns,
    rows: result,
    totals,
    valueColumns,
    rowFields,
    columnFields,
    columnKeys: sortedColumns,
    valueFields: valueSpecs,
    rowField: rowFields[0],
    columnField: columnFields[0],
  };
}
export function createGridStore(initialRows=[],{getRowId=r=>r.id,maxHistory=100,onAudit}={}) {
  let rows=initialRows.map(r=>({...r})),undo=[],redo=[];
  const snapshot=()=>rows.map(r=>({...r}));
  function record(action,before,after,meta){undo.push({before,after,action,meta});if(undo.length>maxHistory)undo.shift();redo=[];onAudit?.({action,meta,at:new Date().toISOString()});}
  return {
    getRows:()=>snapshot(),
    updateCell(id,field,value){const i=rows.findIndex(r=>getRowId(r)===id);if(i<0)throw Error('Row not found');const before=snapshot();rows[i]={...rows[i],[field]:value};record('cell.update',before,snapshot(),{id,field});return snapshot();},
    updateCells(edits=[]){
      const before=snapshot(),changed=[];
      for(const edit of edits){
        const index=rows.findIndex(r=>getRowId(r)===edit.id);
        if(index<0)continue;
        if(Object.is(rows[index][edit.field],edit.value))continue;
        rows[index]={...rows[index],[edit.field]:edit.value};
        changed.push({id:edit.id,field:edit.field,value:edit.value});
      }
      if(!changed.length)return snapshot();
      record('cells.update',before,snapshot(),{edits:changed});
      return snapshot();
    },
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
  const total=Math.max(0,Number(count)||0),size=Math.max(1,Number(rowHeight)||1),top=Math.max(0,Number(scrollTop)||0),view=Math.max(0,Number(viewportHeight)||0),over=Math.max(0,Number(overscan)||0);
  const start=Math.max(0,Math.min(total,Math.floor(top/size)-over)),end=Math.min(total,Math.max(start,Math.ceil((top+view)/size)+over));
  return {start,end,offsetTop:start*size,totalHeight:total*size};
}
export function validateAiFormulaResponse(payload,allowedColumns=[]) {
  if(!payload||typeof payload!=='object'||typeof payload.formula!=='string')throw Error('AI response must contain a formula string');
  const formula=payload.formula.trim();if(formula.length>500)throw Error('AI formula contains unsupported syntax');
  let tokens;try{tokens=tokenizeFormula(formula);}catch{throw Error('AI formula contains unsupported syntax');}
  const unsafe=tokens.some(token=>token.type==='ident'||token.type==='string'||(token.type==='op'&&['<','>','<=','>=','<>','&'].includes(token.value)));
  if(unsafe)throw Error('AI formula contains unsupported syntax');
  const refs=tokens.filter(token=>token.type==='ref').map(token=>token.value);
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
