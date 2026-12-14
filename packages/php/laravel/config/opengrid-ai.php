<?php

return [
    /*
    |--------------------------------------------------------------------------
    | Middleware
    |--------------------------------------------------------------------------
    |
    | `opengrid.tenant` is registered by the service provider. Put it after
    | whatever authenticates the request, and keep it required: without a
    | resolved tenant the row model refuses to query.
    |
    */
    'middleware' => ['api', 'auth:sanctum', 'opengrid.tenant'],

    'route_prefix' => 'opengrid',

    /*
    |--------------------------------------------------------------------------
    | Data source
    |--------------------------------------------------------------------------
    |
    | Point `model` at your own Eloquent model and add the BelongsToTenant
    | trait to it. `columns` and `search_fields` are allow-lists: the request
    | may sort and search only by these names. Leave `columns` empty to fall
    | back to the model's schema.
    |
    */
    'model' => env('OPENGRID_MODEL', OpenGridAI\Laravel\Models\OrderLine::class),
    'table' => env('OPENGRID_TABLE', 'order_lines'),
    'columns' => ['id', 'order_no', 'product', 'category', 'warehouse', 'region', 'status', 'units', 'unit_price', 'discount_pct', 'revenue', 'weight_kg', 'ordered_at', 'owner'],
    'search_fields' => ['order_no', 'product', 'category', 'warehouse', 'region', 'status', 'owner', 'sku'],
    'default_sort' => 'id',

    'page_size' => 50,
    'max_page_size' => 200,

    // Tenants the demo seeder writes the shared dataset into.
    'demo_tenants' => [1],

    /*
    |--------------------------------------------------------------------------
    | Tenancy
    |--------------------------------------------------------------------------
    |
    | `tenant_column` is the column on the row table, `tenant_attribute` is the
    | attribute on the authenticated user (or token) that holds its tenant id.
    |
    */
    'tenant_column' => 'tenant_id',
    'tenant_attribute' => 'tenant_id',
    'tenant_model' => env('OPENGRID_TENANT_MODEL', 'App\\Models\\Tenant'),

    /*
    |--------------------------------------------------------------------------
    | Authorization
    |--------------------------------------------------------------------------
    |
    | Per-request gates named `opengrid.{ability}` are defined for these
    | abilities and delegate to OpenGridAI\Core\AccessPolicy. Set
    | `principal_resolver` to `fn ($user) => ['roles' => [...], 'permissions' => [...]]`
    | if your app does not expose `role`, `roles`, `getRoleNames()` or
    | `permissions` on the user model.
    |
    */
    'abilities' => ['read', 'create', 'update', 'delete', 'export', 'audit'],
    'principal_resolver' => null,

    /*
    |--------------------------------------------------------------------------
    | Audit log
    |--------------------------------------------------------------------------
    */
    'audit' => [
        'connection' => env('OPENGRID_AUDIT_CONNECTION'),
        'table' => 'opengrid_audit_entries',
    ],

    /*
    |--------------------------------------------------------------------------
    | AI provider
    |--------------------------------------------------------------------------
    |
    | The provider-neutral proxy lives in `@opengrid-ai/server`; keep the key in
    | the server environment only. Never expose it to the browser bundle.
    |
    */
    'ai' => [
        'endpoint' => env('OPENGRID_AI_ENDPOINT', 'https://api.openai.com/v1/chat/completions'),
        'api_key' => env('OPENGRID_AI_API_KEY'),
        'model' => env('OPENGRID_AI_MODEL', 'gpt-4o-mini'),
        'timeout' => (int) env('OPENGRID_AI_TIMEOUT', 20),
    ],
];
