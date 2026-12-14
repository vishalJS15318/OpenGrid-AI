import React from 'react';
import { createRoot } from 'react-dom/client';
import { AIFormulaAssistant, DataGrid, EnterpriseGrid } from '@opengrid-ai/react';
import '@opengrid-ai/react/styles.css';
import './style.css';
import { orderColumns, orders, summarise } from '../../data/orders.js';

const summary = summarise(orders);
const visibleFields = ['orderNo', 'product', 'category', 'warehouse', 'status', 'units', 'revenue', 'orderedAt'];
const columns = orderColumns.filter((column) => visibleFields.includes(column.field));
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

function Stats() {
  return (
    <div className="stats">
      {[
        ['Order lines', summary.lines.toLocaleString('en-IN')],
        ['Orders', summary.orderCount.toLocaleString('en-IN')],
        ['Units', summary.units.toLocaleString('en-IN')],
        ['Revenue', currency.format(summary.revenue)],
      ].map(([label, value]) => (
        <div className="stat" key={label}>
          <span>{label}</span>
          <b>{value}</b>
        </div>
      ))}
    </div>
  );
}

function App() {
  const [selected, setSelected] = React.useState([]);
  return (
    <main>
      <h1>OpenGrid-AI · React examples</h1>
      <p className="muted">
        All components use the shared deterministic dataset from <code>examples/data/orders.js</code> ({summary.lines} rows).
      </p>
      <Stats />

      <h2>DataGrid · client-side search, sort, pagination</h2>
      <DataGrid rows={orders} columns={columns} pageSize={10} onSelectionChange={setSelected} />
      <p className="muted">{selected.length} selected rows</p>

      <h2>EnterpriseGrid · virtualized, editable, pivotable</h2>
      <p className="muted">
        Click a cell and use the arrow keys, Page Up/Down, Home/End. Ctrl+C copies a safe TSV selection, Ctrl+V
        pastes, Enter or F2 edits, Delete clears, and Ctrl+Z / Ctrl+Shift+Z undo and redo. Use “Pivot…” to build a
        pivot with subtotals and totals.
      </p>
      <EnterpriseGrid
        rows={orders}
        columns={columns}
        user={{ role: 'admin' }}
        viewportHeight={340}
        onAudit={(entry) => console.info('[audit]', entry)}
      />

      <h2>AI Formula Assistant</h2>
      <AIFormulaAssistant
        columns={columns}
        endpoint="/mock-ai.json"
        onFormula={(formula) => window.alert('Validated formula: ' + formula)}
      />
      <p className="muted">
        The static mock returns a fixed formula and is re-validated in the browser. Point the endpoint at the secured
        OpenAI-compatible proxy (<code>npm run examples</code>) for real responses; the provider key never reaches the
        browser.
      </p>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
