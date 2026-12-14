<?php
return ['middleware'=>['api','auth:sanctum'],'max_page_size'=>200,'ai'=>['endpoint'=>env('OPENGRID_AI_ENDPOINT'),'api_key'=>env('OPENGRID_AI_API_KEY')]];