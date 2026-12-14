# Angular / AngularJS server-side filtering example

This folder contains two things:

1. **`index.html`** — a runnable AngularJS 1.8 page with the same filter panel
   as the React grid. It is served by the Node example, so there is no CORS
   setup.
2. **Modern Angular snippets** (below) — an `HttpClient` service and a
   standalone component you can drop into an Angular 14+ application.

## Run the AngularJS page

```bash
# from the repository root
node examples/server-side/node/server.mjs
# open:
# http://127.0.0.1:4310/angular/index.html
```

The page sends `filters` and `logic` to `/api/opengrid/rows`, then renders the
filtered page. Add `between`, `isAnyOf`, `isEmpty` or comparison operators to
see the server predicate change.

> The AngularJS runtime is loaded from the Google CDN, so the page needs
> internet access once. The API calls are same-origin.

## Modern Angular service

```ts
// orders.service.ts
import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface GridFilterItem {
  field: string;
  operator: string;
  value: unknown;
}

export interface GridFilterState {
  items: GridFilterItem[];
  logicOperator: 'and' | 'or';
}

export interface GridPage<T> {
  rows: T[];
  total: number;
  nextCursor: string | null;
  hasMore: boolean;
  pageCount: number;
}

@Injectable({ providedIn: 'root' })
export class OrdersService {
  private readonly http = inject(HttpClient);
  private readonly url = '/api/opengrid/rows';

  page(options: {
    page?: number;
    pageSize?: number;
    search?: string;
    sort?: string;
    direction?: 'asc' | 'desc';
    filters?: GridFilterState;
  }): Observable<GridPage<Record<string, unknown>>> {
    let params = new HttpParams()
      .set('page', String(options.page ?? 0))
      .set('limit', String(options.pageSize ?? 25))
      .set('sort', options.sort ?? 'orderedAt')
      .set('direction', options.direction ?? 'desc');

    if (options.search) params = params.set('search', options.search);
    if (options.filters?.items.length) {
      params = params
        .set('filters', JSON.stringify(options.filters.items))
        .set('logic', options.filters.logicOperator);
    }

    return this.http.get<GridPage<Record<string, unknown>>>(this.url, { params });
  }
}
```

## Modern Angular component

```ts
// orders-grid.component.ts
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { OrdersService, GridFilterState } from './orders.service';

@Component({
  selector: 'app-orders-grid',
  standalone: true,
  imports: [FormsModule],
  template: `
    <input [(ngModel)]="search" (ngModelChange)="reload()" placeholder="Search rows" />

    <select [(ngModel)]="logic" (ngModelChange)="reload()">
      <option value="and">All (AND)</option>
      <option value="or">Any (OR)</option>
    </select>

    <button type="button" (click)="addFilter()">+ Add filter</button>

    @for (item of filters.items; track $index) {
      <div class="filter-row">
        <select [(ngModel)]="item.field">
          <option value="status">Status</option>
          <option value="product">Product</option>
          <option value="units">Units</option>
          <option value="revenue">Revenue</option>
        </select>
        <select [(ngModel)]="item.operator">
          <option value="contains">contains</option>
          <option value="equals">equals</option>
          <option value="doesNotEqual">does not equal</option>
          <option value="greaterThan">&gt;</option>
          <option value="between">between</option>
          <option value="isAnyOf">is any of</option>
          <option value="isEmpty">is empty</option>
        </select>
        @if (item.operator !== 'isEmpty' && item.operator !== 'isNotEmpty') {
          <input [(ngModel)]="item.value" placeholder="Value" />
        }
        <button type="button" (click)="removeFilter($index)">✕</button>
      </div>
    }

    <button type="button" (click)="reload()">Apply</button>

    <table>
      <tr>
        <th>Order</th><th>Product</th><th>Status</th><th>Units</th><th>Revenue</th>
      </tr>
      @for (row of rows(); track row['id']) {
        <tr>
          <td>{{ row['orderNo'] }}</td>
          <td>{{ row['product'] }}</td>
          <td>{{ row['status'] }}</td>
          <td>{{ row['units'] }}</td>
          <td>{{ row['revenue'] }}</td>
        </tr>
      }
    </table>

    <p>Page {{ page() + 1 }} · {{ total() }} matching rows</p>
    <button type="button" [disabled]="page() === 0" (click)="prev()">Previous</button>
    <button type="button" [disabled]="page() + 1 >= pageCount()" (click)="next()">Next</button>
  `,
})
export class OrdersGridComponent {
  private readonly api = inject(OrdersService);

  readonly rows = signal<Record<string, unknown>[]>([]);
  readonly total = signal(0);
  readonly pageCount = signal(0);
  readonly page = signal(0);

  search = '';
  logic: 'and' | 'or' = 'and';
  filters: GridFilterState = { items: [], logicOperator: 'and' };

  ngOnInit(): void {
    this.reload();
  }

  addFilter(): void {
    this.filters.items.push({ field: 'status', operator: 'equals', value: '' });
  }

  removeFilter(index: number): void {
    this.filters.items.splice(index, 1);
    this.reload();
  }

  reload(): void {
    this.page.set(0);
    this.load();
  }

  prev(): void {
    if (this.page() > 0) {
      this.page.update((value) => value - 1);
      this.load();
    }
  }

  next(): void {
    if (this.page() + 1 < this.pageCount()) {
      this.page.update((value) => value + 1);
      this.load();
    }
  }

  private load(): void {
    this.filters.logicOperator = this.logic;
    this.api
      .page({ page: this.page(), search: this.search, filters: this.filters })
      .subscribe((body) => {
        this.rows.set(body.rows);
        this.total.set(body.total);
        this.pageCount.set(body.pageCount);
      });
  }
}
```

`between` expects `value: [from, to]`; `isAnyOf` accepts an array or a
comma-separated string. Empty values are ignored by the server, so a
half-built row never hides the table.
