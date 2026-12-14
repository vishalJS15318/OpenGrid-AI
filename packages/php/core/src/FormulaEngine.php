<?php
declare(strict_types=1);

namespace OpenGridAI\Core;

/**
 * Deterministic spreadsheet formula engine.
 *
 * Grammar (an Excel-compatible subset):
 *   =1 + 2 * (3 - [column])          arithmetic with [column] cell references
 *   =ROUND([net] * 0.18, 2)          functions
 *   =IF([units] > 10, "Bulk", "Std") comparisons, strings and lazy branches
 *   =SUM([revenue])                  a bare column ref inside an aggregate is
 *                                    the whole column, not the current cell
 *
 * There is no eval() and no arbitrary function or property access, so an
 * untrusted formula cannot reach the host application.
 */
final class FormulaEngine
{
    public const FUNCTIONS = [
        'SUM', 'AVERAGE', 'AVG', 'MIN', 'MAX', 'COUNT', 'COUNTA',
        'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'ABS', 'INT', 'MOD', 'SQRT', 'POWER',
        'CEILING', 'FLOOR', 'IF', 'IFERROR', 'AND', 'OR', 'NOT',
        'CONCAT', 'CONCATENATE', 'LEN', 'LEFT', 'RIGHT', 'MID', 'UPPER', 'LOWER', 'TRIM',
    ];

    private const PRECEDENCE = [
        '=' => 1, '<>' => 1, '<' => 1, '>' => 1, '<=' => 1, '>=' => 1,
        '&' => 2,
        '+' => 3, '-' => 3,
        '*' => 4, '/' => 4,
        '^' => 6,
    ];

    private array $tokens = [];
    private int $index = 0;

    /**
     * Evaluate one formula against one row. Pass the full row set to let
     * aggregate functions treat `[column]` as an entire column.
     */
    public function evaluate(string $formula, array $row = [], ?array $rows = null): mixed
    {
        $source = trim($formula);
        if (str_starts_with($source, '=')) {
            $source = substr($source, 1);
        }
        $this->tokens = self::tokenize($source);
        $this->index = 0;
        $ast = $this->parseExpression(0);
        if ($this->index !== count($this->tokens)) {
            throw self::error('Invalid formula');
        }
        $value = $this->evaluateNode($ast, $row, $rows ?: null);
        if (is_float($value) && !is_finite($value)) {
            throw self::error('Invalid formula');
        }
        return $value;
    }

    /** Tokenize a formula; throws on characters outside the supported grammar. */
    public static function tokenize(string $source): array
    {
        $tokens = [];
        $offset = 0;
        $length = strlen($source);
        while ($offset < $length) {
            $rest = substr($source, $offset);
            if (preg_match('/^\s+/', $rest, $match) === 1) {
                $offset += strlen($match[0]);
                continue;
            }
            $pattern = '/^(\d+(?:\.\d+)?|\[[A-Za-z_][A-Za-z0-9_]*\]|"(?:[^"]|"")*"|[A-Za-z_][A-Za-z0-9_]*|<=|>=|<>|[+\-*\/^%&<>=]|[(),])/';
            if (preg_match($pattern, $rest, $match) !== 1) {
                throw self::error('Unsupported formula');
            }
            $value = $match[1];
            $offset += strlen($value);
            if ($value[0] === '[') {
                $tokens[] = ['type' => 'ref', 'value' => substr($value, 1, -1)];
            } elseif ($value[0] === '"') {
                $tokens[] = ['type' => 'string', 'value' => str_replace('""', '"', substr($value, 1, -1))];
            } elseif (preg_match('/^\d/', $value) === 1) {
                $tokens[] = ['type' => 'number', 'value' => (float) $value];
            } elseif (preg_match('/^[A-Za-z_]/', $value) === 1) {
                $tokens[] = ['type' => 'ident', 'value' => strtoupper($value)];
            } elseif (in_array($value, ['(', ')', ','], true)) {
                $tokens[] = ['type' => 'punct', 'value' => $value];
            } else {
                $tokens[] = ['type' => 'op', 'value' => $value];
            }
        }
        return $tokens;
    }

    private function peek(): ?array
    {
        return $this->tokens[$this->index] ?? null;
    }

    private function take(): ?array
    {
        return $this->tokens[$this->index++] ?? null;
    }

    private function parsePostfix(): array
    {
        $node = $this->parsePrimary();
        while (($this->peek()['type'] ?? null) === 'op' && $this->peek()['value'] === '%') {
            $this->take();
            $node = ['type' => 'percent', 'arg' => $node];
        }
        return $node;
    }

    private function parseExpression(int $minPrecedence): array
    {
        $left = $this->parsePostfix();
        while (true) {
            $token = $this->peek();
            if ($token === null || $token['type'] !== 'op' || !isset(self::PRECEDENCE[$token['value']])) {
                break;
            }
            $precedence = self::PRECEDENCE[$token['value']];
            if ($precedence < $minPrecedence) {
                break;
            }
            $this->take();
            $right = $this->parseExpression($token['value'] === '^' ? $precedence : $precedence + 1);
            $left = ['type' => 'binary', 'op' => $token['value'], 'left' => $left, 'right' => $right];
        }
        return $left;
    }

    private function parsePrimary(): array
    {
        $token = $this->take();
        if ($token === null) {
            throw self::error('Expected number or cell');
        }
        if ($token['type'] === 'number') {
            return ['type' => 'number', 'value' => $token['value']];
        }
        if ($token['type'] === 'string') {
            return ['type' => 'string', 'value' => $token['value']];
        }
        if ($token['type'] === 'ref') {
            return ['type' => 'ref', 'name' => $token['value']];
        }
        if ($token['type'] === 'ident') {
            if ($token['value'] === 'TRUE' || $token['value'] === 'FALSE') {
                return ['type' => 'boolean', 'value' => $token['value'] === 'TRUE'];
            }
            if (($this->peek()['value'] ?? null) !== '(') {
                throw self::error('Unsupported formula');
            }
            $this->take();
            $args = [];
            if (($this->peek()['value'] ?? null) !== ')') {
                while (true) {
                    $args[] = $this->parseExpression(0);
                    if (($this->peek()['value'] ?? null) === ',') {
                        $this->take();
                        continue;
                    }
                    break;
                }
            }
            if (($this->take()['value'] ?? null) !== ')') {
                throw self::error('Missing )');
            }
            return ['type' => 'call', 'name' => $token['value'], 'args' => $args];
        }
        if ($token['type'] === 'op' && ($token['value'] === '-' || $token['value'] === '+')) {
            return ['type' => 'unary', 'op' => $token['value'], 'arg' => $this->parseExpression(5)];
        }
        if ($token['value'] === '(') {
            $node = $this->parseExpression(0);
            if (($this->take()['value'] ?? null) !== ')') {
                throw self::error('Missing )');
            }
            return $node;
        }
        throw self::error('Expected number or cell');
    }

    private function evaluateNode(array $node, array $row, ?array $rows): mixed
    {
        switch ($node['type']) {
            case 'number':
            case 'string':
            case 'boolean':
                return $node['value'];
            case 'ref':
                $value = $row[$node['name']] ?? null;
                if (self::isBlank($value)) {
                    throw self::error('Invalid cell value');
                }
                return $value;
            case 'percent':
                return self::toNumber($this->evaluateNode($node['arg'], $row, $rows)) / 100;
            case 'unary':
                $value = self::toNumber($this->evaluateNode($node['arg'], $row, $rows));
                return $node['op'] === '-' ? -$value : $value;
            case 'call':
                return $this->evaluateCall($node, $row, $rows);
            case 'binary':
                if (self::PRECEDENCE[$node['op']] === 1) {
                    return self::compare(
                        $this->evaluateNode($node['left'], $row, $rows),
                        $this->evaluateNode($node['right'], $row, $rows),
                        $node['op'],
                    );
                }
                if ($node['op'] === '&') {
                    return self::toString($this->evaluateNode($node['left'], $row, $rows))
                        . self::toString($this->evaluateNode($node['right'], $row, $rows));
                }
                $left = self::toNumber($this->evaluateNode($node['left'], $row, $rows));
                $right = self::toNumber($this->evaluateNode($node['right'], $row, $rows));
                return match ($node['op']) {
                    '+' => $left + $right,
                    '-' => $left - $right,
                    '*' => $left * $right,
                    '/' => $right == 0.0 ? throw self::error('Division by zero') : $left / $right,
                    '^' => $left ** $right,
                    default => throw self::error('Unsupported operator: ' . $node['op']),
                };
        }
        throw self::error('Invalid formula');
    }

    private function evaluateCall(array $node, array $row, ?array $rows): mixed
    {
        $name = $node['name'];
        if (!in_array($name, self::FUNCTIONS, true)) {
            throw self::error('Unknown function: ' . $name);
        }
        $args = $node['args'];
        $value = fn (array $argument): mixed => $this->evaluateNode($argument, $row, $rows);

        if ($name === 'IF') {
            $count = count($args);
            if ($count < 2 || $count > 3) {
                throw self::error('IF expects 2 or 3 arguments');
            }
            if (self::toBoolean($value($args[0]))) {
                return $value($args[1]);
            }
            return $count === 3 ? $value($args[2]) : false;
        }
        if ($name === 'IFERROR') {
            if (count($args) !== 2) {
                throw self::error('IFERROR expects 2 arguments');
            }
            try {
                return $value($args[0]);
            } catch (\Throwable) {
                return $value($args[1]);
            }
        }

        $values = static fn (): array => array_map($value, $args);
        $numbers = fn (): array => $this->aggregateNumbers($args, $row, $rows);

        switch ($name) {
            case 'SUM':
                return array_sum($numbers());
            case 'AVERAGE':
            case 'AVG': {
                $list = $numbers();
                return $list === [] ? 0.0 : array_sum($list) / count($list);
            }
            case 'MIN': {
                $list = $numbers();
                return $list === [] ? 0.0 : min($list);
            }
            case 'MAX': {
                $list = $numbers();
                return $list === [] ? 0.0 : max($list);
            }
            case 'COUNT':
                return count($numbers());
            case 'COUNTA': {
                $count = 0;
                foreach ($args as $argument) {
                    if ($argument['type'] === 'ref' && $rows !== null) {
                        foreach ($rows as $line) {
                            if (!self::isBlank($line[$argument['name']] ?? null)) {
                                $count++;
                            }
                        }
                        continue;
                    }
                    $count += self::isBlank($value($argument)) ? 0 : 1;
                }
                return $count;
            }
            case 'ROUND':
            case 'ROUNDUP':
            case 'ROUNDDOWN': {
                $list = $values();
                $mode = $name === 'ROUNDUP' ? 'up' : ($name === 'ROUNDDOWN' ? 'down' : 'round');
                return self::roundTo(self::toNumber($list[0]), self::toNumber($list[1] ?? 0), $mode);
            }
            case 'ABS':
                return abs(self::toNumber($values()[0]));
            case 'INT':
                return floor(self::toNumber($values()[0]));
            case 'MOD': {
                $list = $values();
                $divisor = self::toNumber($list[1]);
                if ($divisor == 0.0) {
                    throw self::error('Division by zero');
                }
                return fmod(fmod(self::toNumber($list[0]), $divisor) + $divisor, $divisor);
            }
            case 'SQRT': {
                $number = self::toNumber($values()[0]);
                if ($number < 0) {
                    throw self::error('#NUM!');
                }
                return sqrt($number);
            }
            case 'POWER': {
                $list = $values();
                return self::toNumber($list[0]) ** self::toNumber($list[1]);
            }
            case 'CEILING':
            case 'FLOOR': {
                $list = $values();
                $number = self::toNumber($list[0]);
                $significance = abs(self::toNumber($list[1] ?? 1)) ?: 1.0;
                $scaled = $number / $significance;
                $rounded = $name === 'CEILING' ? ceil($scaled - 1e-12) : floor($scaled + 1e-12);
                return $rounded * $significance;
            }
            case 'AND':
                foreach ($values() as $item) {
                    if (!self::toBoolean($item)) {
                        return false;
                    }
                }
                return true;
            case 'OR':
                foreach ($values() as $item) {
                    if (self::toBoolean($item)) {
                        return true;
                    }
                }
                return false;
            case 'NOT':
                return !self::toBoolean($values()[0]);
            case 'CONCAT':
            case 'CONCATENATE':
                return implode('', array_map(static fn (mixed $item): string => self::toString($item), $values()));
            case 'LEN':
                return mb_strlen(self::toString($values()[0]));
            case 'LEFT': {
                $list = $values();
                return mb_substr(self::toString($list[0]), 0, max(0, (int) ($list[1] ?? 1)));
            }
            case 'RIGHT': {
                $list = $values();
                $count = max(0, (int) ($list[1] ?? 1));
                if ($count === 0) {
                    return '';
                }
                $text = self::toString($list[0]);
                return mb_substr($text, max(0, mb_strlen($text) - $count));
            }
            case 'MID': {
                $list = $values();
                $start = max(1, (int) ($list[1] ?? 1));
                $count = max(0, (int) ($list[2] ?? 0));
                return mb_substr(self::toString($list[0]), $start - 1, $count);
            }
            case 'UPPER':
                return mb_strtoupper(self::toString($values()[0]));
            case 'LOWER':
                return mb_strtolower(self::toString($values()[0]));
            case 'TRIM':
                return trim((string) preg_replace('/\s+/u', ' ', self::toString($values()[0])));
        }
        throw self::error('Unknown function: ' . $name);
    }

    private function aggregateNumbers(array $nodes, array $row, ?array $rows): array
    {
        $values = [];
        foreach ($nodes as $node) {
            if ($node['type'] === 'ref') {
                $source = $rows !== null ? $rows : [$row];
                foreach ($source as $line) {
                    $number = self::toNumberOrNull($line[$node['name']] ?? null);
                    if ($number !== null) {
                        $values[] = $number;
                    }
                }
                continue;
            }
            $value = $this->evaluateNode($node, $row, $rows);
            if (!self::isBlank($value) && !is_bool($value)) {
                $number = self::toNumberOrNull($value);
                if ($number !== null) {
                    $values[] = $number;
                }
            }
        }
        return $values;
    }

    private static function isBlank(mixed $value): bool
    {
        return $value === null || $value === '';
    }

    private static function toNumber(mixed $value): float
    {
        if (is_int($value) || is_float($value)) {
            if (!is_finite((float) $value)) {
                throw self::error('Invalid formula');
            }
            return (float) $value;
        }
        if (is_bool($value)) {
            return $value ? 1.0 : 0.0;
        }
        if (self::isBlank($value) || (is_string($value) && trim($value) === '')) {
            throw self::error('Invalid cell value');
        }
        if (!is_numeric($value)) {
            throw self::error('Invalid cell value');
        }
        return (float) $value;
    }

    private static function toNumberOrNull(mixed $value): ?float
    {
        try {
            return self::toNumber($value);
        } catch (\InvalidArgumentException) {
            return null;
        }
    }

    private static function toString(mixed $value): string
    {
        if ($value === null || $value === '') {
            return '';
        }
        if (is_bool($value)) {
            return $value ? 'true' : 'false';
        }
        if (is_float($value) && floor($value) === $value && abs($value) < 1e15) {
            return (string) (int) $value;
        }
        return (string) $value;
    }

    private static function toBoolean(mixed $value): bool
    {
        if (is_bool($value)) {
            return $value;
        }
        if (is_int($value) || is_float($value)) {
            return $value != 0;
        }
        if (self::isBlank($value)) {
            return false;
        }
        return trim((string) $value) !== '';
    }

    private static function roundTo(float $value, float $digits, string $mode): float
    {
        $places = max(-15, min(15, (int) $digits));
        $factor = 10 ** $places;
        $scaled = abs($value) * $factor;
        $rounded = match ($mode) {
            'up' => ceil($scaled - 1e-12),
            'down' => floor($scaled + 1e-12),
            default => round($scaled),
        };
        $sign = $value < 0 ? -1 : 1;
        return $sign * ($rounded / $factor);
    }

    private static function compare(mixed $left, mixed $right, string $op): bool
    {
        $bothNumbers = (is_int($left) || is_float($left)) && (is_int($right) || is_float($right));
        $a = $bothNumbers ? (float) $left : self::toString($left);
        $b = $bothNumbers ? (float) $right : self::toString($right);
        return match ($op) {
            '=' => $a === $b,
            '<>' => $a !== $b,
            '<' => $a < $b,
            '>' => $a > $b,
            '<=' => $a <= $b,
            '>=' => $a >= $b,
            default => throw self::error('Unsupported operator: ' . $op),
        };
    }

    private static function error(string $message): \InvalidArgumentException
    {
        return new \InvalidArgumentException($message);
    }
}
