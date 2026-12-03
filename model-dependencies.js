/* Load each optional 3D dependency once. A failed fetch can be retried in this tab. */
const requests=new Map(),attempts=new Map();
// Chromium remembers failed module URLs, including dependencies of a parser.
// The vendor addons therefore obtain shared dependencies through these same promises.
function loadModelModule(path){
 if(requests.has(path))return requests.get(path);
 const attempt=attempts.get(path)||0;
 const url=new URL(path,import.meta.url);
 if(attempt)url.searchParams.set('retry',String(attempt));
 const request=import(url.href).catch(error=>{
  requests.delete(path);attempts.set(path,attempt+1);
  const message='The 3D tools could not load. Check your connection and try again.';
  const description=globalThis.PortalI18n?.t(message)||message;
  throw new Error(description,{cause:error});
 });
 requests.set(path,request);
 return request;
}
export const loadThree=()=>loadModelModule('./vendor/three.module.js');

export const loadOBJParser=()=>loadModelModule('./vendor/OBJLoader-r169.js?v=1.27.0');
export const loadGLBParser=()=>loadModelModule('./vendor/GLTFLoader-r169.js?v=1.27.0');
export const loadGeometryUtils=()=>loadModelModule('./vendor/BufferGeometryUtils-r169.js?v=1.27.0');
