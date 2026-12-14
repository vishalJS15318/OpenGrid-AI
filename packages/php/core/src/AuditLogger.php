<?php
declare(strict_types=1);
namespace OpenGridAI\Core;
/** Callback-based audit sink; the host app owns durable storage and retention. */
final class AuditLogger {
 public function __construct(private $writer) {
  if(!is_callable($writer))throw new \InvalidArgumentException('Audit writer must be callable');
 }
 public function record(string $action,array $context=[]):void {
  ($this->writer)(['action'=>$action,'context'=>$context,'occurred_at'=>gmdate('c')]);
 }
}
