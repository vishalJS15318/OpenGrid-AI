<?php
declare(strict_types=1);

namespace OpenGridAI\Core;

/**
 * Audit sink with two modes:
 *
 *  - `new AuditLogger(callable)` forwards events to the host application.
 *  - `AuditLogger::toFile('/var/log/opengrid.jsonl')` appends a SHA-256 hash
 *    chain to a JSONL file, so edited, reordered or removed records fail
 *    verification.
 *
 * The chain detects tampering; it cannot prevent truncation, so production
 * deployments should also ship records to an append-only or off-host sink.
 */
final class AuditLogger
{
    public const GENESIS_HASH = '0000000000000000000000000000000000000000000000000000000000000000';

    /** @var callable|null */
    private $writer;
    private ?string $file;

    public function __construct(?callable $writer = null, ?string $file = null)
    {
        if ($writer === null && $file === null) {
            throw new \InvalidArgumentException('Audit writer must be callable or a file path is required');
        }
        $this->writer = $writer;
        $this->file = $file;
    }

    public static function toFile(string $file): self
    {
        return new self(null, $file);
    }

    public function record(string $action, array $context = [], string $actor = 'anonymous'): void
    {
        if ($this->writer !== null) {
            ($this->writer)([
                'action' => $action,
                'context' => $context,
                'occurred_at' => gmdate('c'),
            ]);
            return;
        }
        $this->appendToFile($action, $context, $actor);
    }

    /** Most recent entries, oldest first. */
    public function recent(int $limit = 50): array
    {
        $lines = $this->lines();
        $size = max(1, min(500, $limit));
        return array_map(
            static fn (string $line): array => json_decode($line, true, 512, JSON_THROW_ON_ERROR),
            array_slice($lines, -$size),
        );
    }

    /** @return array{ok: bool, checked: int, brokenAt: int|null} */
    public function verify(): array
    {
        $lines = $this->lines();
        $previous = self::GENESIS_HASH;
        foreach ($lines as $index => $line) {
            try {
                $entry = json_decode($line, true, 512, JSON_THROW_ON_ERROR);
            } catch (\JsonException) {
                return ['ok' => false, 'checked' => count($lines), 'brokenAt' => $index + 1];
            }
            $valid = is_array($entry)
                && ($entry['seq'] ?? null) === $index + 1
                && ($entry['prevHash'] ?? null) === $previous
                && ($entry['hash'] ?? null) === self::hashEntry($entry);
            if (!$valid) {
                return ['ok' => false, 'checked' => count($lines), 'brokenAt' => $index + 1];
            }
            $previous = $entry['hash'];
        }
        return ['ok' => true, 'checked' => count($lines), 'brokenAt' => null];
    }

    public function count(): int
    {
        return count($this->lines());
    }

    public function file(): ?string
    {
        return $this->file;
    }

    public static function hashEntry(array $entry): string
    {
        unset($entry['hash']);
        return hash('sha256', self::stableStringify($entry));
    }

    /** JSON with recursive key ordering, so a hash does not depend on key order. */
    public static function stableStringify(mixed $value): string
    {
        if (is_array($value)) {
            if (array_is_list($value)) {
                return '[' . implode(',', array_map([self::class, 'stableStringify'], $value)) . ']';
            }
            ksort($value);
            $parts = [];
            foreach ($value as $key => $item) {
                $parts[] = json_encode((string) $key, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)
                    . ':' . self::stableStringify($item);
            }
            return '{' . implode(',', $parts) . '}';
        }
        if ($value === null) {
            return 'null';
        }
        if (is_bool($value)) {
            return $value ? 'true' : 'false';
        }
        if (is_int($value) || is_float($value)) {
            return json_encode($value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) ?: '0';
        }
        return json_encode((string) $value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) ?: '""';
    }

    private function appendToFile(string $action, array $context, string $actor): void
    {
        $file = (string) $this->file;
        $directory = dirname($file);
        if (!is_dir($directory) && !mkdir($directory, 0775, true) && !is_dir($directory)) {
            throw new \RuntimeException('Unable to create audit directory: ' . $directory);
        }
        $handle = fopen($file, 'c+');
        if ($handle === false) {
            throw new \RuntimeException('Unable to open audit log: ' . $file);
        }
        try {
            if (!flock($handle, LOCK_EX)) {
                throw new \RuntimeException('Unable to lock audit log: ' . $file);
            }
            $contents = stream_get_contents($handle) ?: '';
            $lines = self::splitLines($contents);
            $previous = $lines === [] ? null : json_decode($lines[count($lines) - 1], true);
            $entry = [
                'seq' => count($lines) + 1,
                'at' => gmdate('c'),
                'actor' => mb_substr($actor !== '' ? $actor : 'anonymous', 0, 120),
                'action' => mb_substr($action, 0, 120),
                'context' => $context,
                'prevHash' => is_array($previous) ? ($previous['hash'] ?? self::GENESIS_HASH) : self::GENESIS_HASH,
            ];
            $entry['hash'] = self::hashEntry($entry);
            fseek($handle, 0, SEEK_END);
            fwrite(
                $handle,
                json_encode($entry, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR) . "\n",
            );
            fflush($handle);
            flock($handle, LOCK_UN);
        } finally {
            fclose($handle);
        }
    }

    /** @return list<string> */
    private function lines(): array
    {
        if ($this->file === null || !is_file($this->file)) {
            return [];
        }
        $contents = file_get_contents($this->file);
        return $contents === false ? [] : self::splitLines($contents);
    }

    /** @return list<string> */
    private static function splitLines(string $contents): array
    {
        $lines = preg_split('/\r\n|\n|\r/', $contents) ?: [];
        return array_values(array_filter($lines, static fn (string $line): bool => trim($line) !== ''));
    }
}
