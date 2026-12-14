<?php
declare(strict_types=1);

namespace OpenGridAI\Laravel\Audit;

use Illuminate\Database\ConnectionInterface;
use OpenGridAI\Core\AuditLogger;

/**
 * Durable, tenant-scoped audit log stored in SQL.
 *
 * Each tenant has its own SHA-256 hash chain: every row commits to the
 * previous row's hash, so editing, reordering or deleting a record between the
 * ends of the chain makes `verify()` fail. The chain detects tampering; it does
 * not prevent truncation, so also ship records to an append-only sink if your
 * threat model includes a privileged database operator.
 *
 * Writes run in a transaction and lock the tenant's latest row, which keeps the
 * chain linear under concurrent requests on MySQL and PostgreSQL.
 */
final class DatabaseAuditLog
{
    public function __construct(
        private ConnectionInterface $connection,
        private string $table = 'opengrid_audit_entries',
    ) {
    }

    public function table(): string
    {
        return $this->table;
    }

    /** @return array<string, mixed> the stored entry, including its hash */
    public function record(string $action, array $context = [], int|string|null $tenantId = null, string $actor = 'anonymous'): array
    {
        return $this->connection->transaction(function () use ($action, $context, $tenantId, $actor): array {
            $previous = $this->connection->table($this->table)
                ->where('tenant_id', $tenantId)
                ->orderByDesc('seq')
                ->lockForUpdate()
                ->first();

            $entry = [
                'seq' => (int) ($previous->seq ?? 0) + 1,
                'tenant_id' => $tenantId,
                'actor' => mb_substr($actor !== '' ? $actor : 'anonymous', 0, 190),
                'action' => mb_substr($action, 0, 120),
                'context' => $context,
                'created_at' => gmdate('c'),
                'prev_hash' => (string) ($previous->hash ?? AuditLogger::GENESIS_HASH),
            ];
            $entry['hash'] = self::hash($entry);

            $this->connection->table($this->table)->insert([
                'tenant_id' => $tenantId,
                'seq' => $entry['seq'],
                'actor' => $entry['actor'],
                'action' => $entry['action'],
                'context' => json_encode($context, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
                'created_at' => $entry['created_at'],
                'prev_hash' => $entry['prev_hash'],
                'hash' => $entry['hash'],
            ]);

            return $entry;
        });
    }

    /** Most recent entries for a tenant, oldest first. */
    public function recent(int|string|null $tenantId, int $limit = 50): array
    {
        $size = max(1, min(500, $limit));
        $rows = $this->connection->table($this->table)
            ->where('tenant_id', $tenantId)
            ->orderByDesc('seq')
            ->limit($size)
            ->get()
            ->all();

        return array_map(
            static fn (object $row): array => self::hydrate($row),
            array_reverse($rows),
        );
    }

    /** @return array{ok: bool, checked: int, brokenAt: int|null} */
    public function verify(int|string|null $tenantId): array
    {
        $rows = $this->connection->table($this->table)
            ->where('tenant_id', $tenantId)
            ->orderBy('seq')
            ->get()
            ->all();

        $previous = AuditLogger::GENESIS_HASH;
        foreach ($rows as $index => $row) {
            $entry = self::hydrate($row);
            $valid = $entry['seq'] === $index + 1
                && $entry['prev_hash'] === $previous
                && $entry['hash'] === self::hash($entry);
            if (!$valid) {
                return ['ok' => false, 'checked' => count($rows), 'brokenAt' => $index + 1];
            }
            $previous = $entry['hash'];
        }

        return ['ok' => true, 'checked' => count($rows), 'brokenAt' => null];
    }

    public static function hash(array $entry): string
    {
        unset($entry['hash']);

        return hash('sha256', AuditLogger::stableStringify($entry));
    }

    /** @return array<string, mixed> */
    private static function hydrate(object $row): array
    {
        $context = $row->context ?? '{}';
        $decoded = is_string($context) ? json_decode($context, true) : $context;

        return [
            'seq' => (int) $row->seq,
            'tenant_id' => $row->tenant_id,
            'actor' => (string) $row->actor,
            'action' => (string) $row->action,
            'context' => is_array($decoded) ? $decoded : [],
            'created_at' => (string) $row->created_at,
            'prev_hash' => (string) $row->prev_hash,
            'hash' => (string) $row->hash,
        ];
    }
}
