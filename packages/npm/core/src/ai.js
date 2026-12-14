import {validateAiFormulaResponse} from './enterprise.js';
export async function requestAiFormula({endpoint,prompt,columns,fetchImpl=fetch,signal}) {
 if(!endpoint)throw Error('Configure a server-side AI endpoint');
 const response=await fetchImpl(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt,columns}),signal});
 if(!response.ok)throw Error('AI endpoint returned HTTP '+response.status);
 return validateAiFormulaResponse(await response.json(),columns.map(c=>typeof c==='string'?c:c.field));
}
