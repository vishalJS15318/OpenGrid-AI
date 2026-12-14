<?php
declare(strict_types=1);
namespace OpenGridAI\Core;
/** Minimal role/permission helper. Enforce resource and tenant scope in the host application too. */
final class AccessPolicy {
 private const DEFAULTS=['admin'=>['read','create','update','delete','export','audit'],'editor'=>['read','create','update','export'],'viewer'=>['read']];
 public function allows(array $principal,string $action,string $resource='grid'):bool {
  $permissions=$principal['permissions']??[];
  if(in_array($action,$permissions[$resource]??[],true)||in_array($action,$permissions['*']??[],true))return true;
  $roles=$principal['roles']??(isset($principal['role'])?[$principal['role']]:[]);
  foreach($roles as $role)if(in_array($action,self::DEFAULTS[$role]??[],true))return true;
  return false;
 }
 public function authorize(array $principal,string $action,string $resource='grid'):void {
  if(!$this->allows($principal,$action,$resource))throw new \RuntimeException('Forbidden: '.$action.' '.$resource,403);
 }
}
