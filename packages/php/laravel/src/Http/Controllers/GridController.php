<?php
declare(strict_types=1);
namespace OpenGridAI\Laravel\Http\Controllers;
use Illuminate\Http\Request;use Illuminate\Routing\Controller;use OpenGridAI\Core\Grid;
final class GridController extends Controller { public function __construct(private Grid $grid){} public function rows(Request $request){$data=$request->validate(['page'=>'sometimes|integer|min:0','pageSize'=>'sometimes|integer|min:1|max:200','sort'=>'sometimes|string|max:128','direction'=>'sometimes|in:asc,desc','filter'=>'sometimes|string|max:256']);/* Replace empty source with tenant-scoped authorized Eloquent query. */return response()->json($this->grid->process(config('opengrid-ai.rows',[]),$data));} }