/* Original USBF records are read only for an explicit analytical request. */
import './usbf-source.js?v=20261203-footprint-bounds';
import * as turfModule from './vendor/turf-7.2.0.min.js';
import {parquetMetadataAsync,parquetReadObjects} from './vendor/hyparquet-1.31.5/index.js';
import {wkbToGeojson} from './vendor/hyparquet-1.31.5/wkb.js';
import {decompress} from './vendor/fzstd-0.1.1.js';

const api=globalThis.PortalUSBF,turf=globalThis.turf||turfModule.default,budget=32*1024*1024,limit=12000;
const cache=new Map(),jobs=new Map();let cacheBytes=0;
const cacheLimit=64*1024*1024;
function remember(key,buffer,etag){
  if(buffer.byteLength>cacheLimit)return;
  if(cache.has(key)){cacheBytes-=cache.get(key).buffer.byteLength;cache.delete(key);}
  cache.set(key,{buffer,etag});cacheBytes+=buffer.byteLength;
  while(cacheBytes>cacheLimit){const key=cache.keys().next().value;cacheBytes-=cache.get(key).buffer.byteLength;cache.delete(key);}
}
function aborted(signal){if(signal.aborted)throw new DOMException('Cancelled.','AbortError');}
function decodeFootprint(binary){
 if(!(binary instanceof Uint8Array))throw Error('An original building outline has an unsupported encoding.');
 const geometry=wkbToGeojson({view:new DataView(binary.buffer,binary.byteOffset,binary.byteLength),offset:0});
 if(!['Polygon','MultiPolygon'].includes(geometry.type))throw Error('An original building outline is not a polygon.');
 return geometry;
}
function occupied(entry,bounds){
 if(!entry||entry[1]===null)return true;
 const [,box,packed]=entry;
 if(box[0]>bounds[2]||box[2]<bounds[0]||box[1]>bounds[3]||box[3]<bounds[1])return false;
 const scale=[128/(box[2]-box[0]),128/(box[3]-box[1])];
 const pixel=(v,axis,padding)=>Math.max(0,Math.min(127,Math.floor((v-box[axis])*scale[axis]+padding)));
 const left=pixel(bounds[0],0,-1e-8),right=pixel(bounds[2],0,1e-8),bottom=pixel(bounds[1],1,-1e-8),top=pixel(bounds[3],1,1e-8);
 const bits=atob(packed);if(bits.length!==2048)throw Error('Invalid geometry coverage grid.');
 for(let y=bottom;y<=top;y++)for(let x=left;x<=right;x++){const bit=y*128+x;if(bits.charCodeAt(bit>>3)&(1<<(bit&7)))return true;}
 return false;
}
async function readLargeTile({file,metadata,tile,ranges,request,mask,columns,features,seen,signal,startGroup}){
 const read=(rowStart,rowEnd,names)=>parquetReadObjects({file,metadata,rowStart,rowEnd,geoparquet:false,utf8:false,columns:names,compressors:{ZSTD:(input,length)=>decompress(input,new Uint8Array(length))}});
 const byId=request.featureId!==undefined;
 let start=0;
 for(let i=0;i<metadata.row_groups.length;i++){
  aborted(signal);
  const end=start+Number(metadata.row_groups[i].num_rows),offset=start;start=end;
  const grid=tile.groupCoverage?.[i];
  if(tile.groupCoverage&&(!grid||grid[0]!==end))throw Error('The geometry coverage grid no longer matches the original row groups.');
  const chosen=ranges.filter(r=>r.rowStart<end&&r.rowEnd>offset);
  if(!chosen.length||!byId&&!occupied(grid,request.bounds))continue;
  startGroup();
  // Decode geometry (or IDs) once per physical group. Only groups containing an
  // exact match need an attribute read. The result keeps original row order.
  const first=Math.max(offset,chosen[0].rowStart),last=Math.min(end,chosen[chosen.length-1].rowEnd);
  const probe=await read(first,last,[byId?'usbf_id':'geometry']);aborted(signal);
  const matches=[];
  for(const part of chosen){
   for(let row=Math.max(first,part.rowStart);row<Math.min(last,part.rowEnd);row++){
    const value=probe[row-first];
    if(byId){if(String(value.usbf_id)===request.featureId)matches.push({row});}
    else{
     const geometry=decodeFootprint(value.geometry);
     // Most footprints in a physical group can be rejected by their actual XY envelope.
     if(api.intersects(turf.bbox(geometry),request.bounds)&&turf.booleanIntersects(geometry,mask))matches.push({row,geometry});
    }
   }
  }
  if(!matches.length)continue;
  const from=matches[0].row,to=matches[matches.length-1].row+1;
  const rows=await read(from,to,byId?columns:columns.filter(k=>k!=='geometry'));aborted(signal);
  for(const match of matches){
   const row=rows[match.row-from];
   if(row.usbf_id===null||row.usbf_id===undefined)throw Error('An original building record has no identifier.');
   const id=String(row.usbf_id);if(seen.has(id))continue;
   if(features.length>=limit)return true;
   seen.add(id);features.push(api.normalize(row,match.geometry||decodeFootprint(row.geometry)));
   if(byId)return false;
  }
 }
 return false;
}
function rangesFor(tile,bounds,featureId){
 if(!tile.rowGroupsVerified)return [{rowStart:0,rowEnd:tile.rows}];
 if(!Array.isArray(tile.rowGroups)||!tile.rowGroups.length||tile.rowGroups.length>10000)throw Error('The original geometry row-group index is invalid.');
 let next=0;const groups=[];
 for(const group of tile.rowGroups){
  if(group.rowStart!==next||!Number.isSafeInteger(group.rowEnd)||group.rowEnd<=next||group.rowEnd>tile.rows||typeof group.geometry_bounds_complete!=='boolean'||group.geometry_bounds_complete&&!api.validBox(group.geometry_bbox))throw Error('The geometry row-group index does not cover the original file.');
  next=group.rowEnd;const b=group.geometry_bbox;
  if(featureId!==undefined||!group.geometry_bounds_complete||b[0]<=bounds[2]&&b[2]>=bounds[0]&&b[1]<=bounds[3]&&b[3]>=bounds[1])groups.push(group);
 }
 if(next!==tile.rows)throw Error('The geometry row-group index is incomplete.');return groups;
}
self.onmessage=async event=>{
  const request=event.data;
  if(request.type==='cancel'){jobs.get(request.id)?.abort();return;}
  if(request.type==='clear-cache'){cache.clear();cacheBytes=0;return;}
  const id=request.id,controller=new AbortController();jobs.set(id,controller);
  const signal=controller.signal,charged=new Set();let bytes=0,networkBytes=0,cacheHits=0;
  try{
    if(!api.validBox(request.bounds)||!Array.isArray(request.tiles)||request.tiles.length>9)throw Error('Choose a smaller area to load original buildings.');
    // An indexed urban shard may spread one block over many physical row groups.
    // Process each group separately, retaining only matches between groups.
    const shard=request.tiles[0];
    const sequential=request.tiles.length===1&&!request.verifyHashes&&request.featureId===undefined&&
      shard?.rowGroupsVerified===true&&Array.isArray(shard.groupCoverage)&&shard.groupCoverage.length>1;
    const remaining=Number.isSafeInteger(request.remainingBytes)?Math.max(0,request.remainingBytes):Infinity;
    const readLimit=Math.min(sequential?64*1024*1024:budget,remaining);
    let groupStart=0,reported=0;
    const startGroup=()=>{groupStart=bytes;};
    const mask=turf.bboxPolygon(request.bounds),features=[],seen=new Set();let limited=false;
    for(let index=0;index<request.tiles.length;index++){
      aborted(signal);const tile=request.tiles[index],ranges=rangesFor(tile,request.bounds,request.featureId),url=api.tileURL(tile);let etag=null,verifiedBuffer=null;
      if(!ranges.length){self.postMessage({id,progress:{done:index+1,total:request.tiles.length,groupsRead:0}});continue;}
      if(request.verifyHashes){
        const unavailable=()=>{const e=Error('The provider replaced a file required by this pinned Project. Open its saved analysis layer, or use a new map to load current records.');e.code='RELEASE_CHANGED';return e;};
        if(bytes+tile.bytes>readLimit){
          // A large mutable file may already have been replaced. Compare its
          // published length before offering to run a full checksum locally.
          const head=await fetch(url,{method:'HEAD',credentials:'omit',signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])});
          if(head.status===404||head.status===410)throw unavailable();
          if(!head.ok&&![405,501].includes(head.status))throw Error('A pinned original shard is unavailable (HTTP '+head.status+').');
          const length=head.headers.get('content-length');
          if(head.ok&&length!==null&&Number(length)!==tile.bytes)throw unavailable();
          throw Error('This pinned release needs a full checksum-verified shard read. Use the local engine for this area.');
        }
        const response=await fetch(url,{credentials:'omit',signal:AbortSignal.any([signal,AbortSignal.timeout(45000)])});
        if(!response.ok)throw Error('A pinned original shard is unavailable (HTTP '+response.status+').');
        const length=Number(response.headers.get('content-length'));if(length&&length!==tile.bytes){await response.body?.cancel();throw unavailable();}
        const reader=response.body.getReader(),chunks=[];let lengthRead=0;for(;;){const part=await reader.read();if(part.done)break;lengthRead+=part.value.byteLength;if(lengthRead>tile.bytes){await reader.cancel();throw Error('A pinned original shard exceeded its saved byte count.');}chunks.push(part.value);}const joined=new Uint8Array(lengthRead);let cursor=0;for(const part of chunks){joined.set(part,cursor);cursor+=part.byteLength;}verifiedBuffer=joined.buffer;aborted(signal);if(verifiedBuffer.byteLength!==tile.bytes)throw Error('A pinned original shard arrived incomplete.');
        const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',verifiedBuffer)),n=>n.toString(16).padStart(2,'0')).join('');
        if(actual!==tile.sha256){const error=Error('A pinned original shard no longer matches its saved SHA256. The old release is unavailable.');error.code='RELEASE_CHANGED';throw error;}
        bytes+=verifiedBuffer.byteLength;networkBytes+=verifiedBuffer.byteLength;
      }
      const file={byteLength:tile.bytes,async slice(start,end=tile.bytes){
        aborted(signal);
        if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end>tile.bytes||end<=start)throw Error('Invalid USBF byte range.');
        if(verifiedBuffer)return verifiedBuffer.slice(start,end);
        const key=url+'|'+start+'|'+end;
        if(!charged.has(key)){bytes+=end-start;charged.add(key);}
        if(bytes-groupStart>budget||bytes>readLimit){
          throw Error('This area needs more original data than the browser can read. Use the local engine for this area.');
        }
        if(cache.has(key)){const result=cache.get(key);if(etag&&result.etag&&etag!==result.etag){const error=Error('Original data changed between cached ranges. Refresh the layer and retry.');error.code='RELEASE_CHANGED';throw error;}if(result.etag)etag=result.etag;cache.delete(key);cache.set(key,result);cacheHits++;return result.buffer;}
        const timeout=AbortSignal.timeout(45000),combined=AbortSignal.any([signal,timeout]);
        const response=await fetch(url,{headers:{Range:'bytes='+start+'-'+(end-1)},credentials:'omit',signal:combined});
        const tag=response.headers.get('etag'),range=response.headers.get('content-range');
        if(response.status===416||(tag&&etag&&tag!==etag)||(range&&Number(range.split('/')[1])!==tile.bytes)){
          await response.body?.cancel();for(const [cachedKey,value] of cache)if(cachedKey.startsWith(url+'|')){cacheBytes-=value.buffer.byteLength;cache.delete(cachedKey);}const error=Error('The source publication changed during this read. Refresh the layer and try again.');error.code='RELEASE_CHANGED';throw error;
        }
        if(response.status!==206){await response.body?.cancel();throw Error('The source could not read this part of the original data (HTTP '+response.status+').');}
        if(tag)etag=tag;const buffer=await response.arrayBuffer();aborted(signal);
        if(buffer.byteLength!==end-start)throw Error('The original building data arrived incomplete. Try again.');
        networkBytes+=buffer.byteLength;remember(key,buffer,tag);
        if(request.reportBytes&&networkBytes-reported>=1024*1024){
          reported=networkBytes;
          self.postMessage({id,progress:{networkBytes}});
        }
        return buffer;
      }};
      const metadata=await parquetMetadataAsync(file,{geoparquet:false});aborted(signal);
      if(Number(metadata.num_rows)!==tile.rows){const error=Error('The original file row count no longer matches its source manifest.');error.code='RELEASE_CHANGED';throw error;}
      const names=new Set(metadata.schema.map(field=>field.name));
      if(!['geometry','usbf_id','cx','cy'].every(name=>names.has(name)))throw Error('This USBF file has an unsupported schema.');
      if(metadata.schema.slice(1).some(field=>field.num_children>0))throw Error('Use the local engine for this hierarchical original-data schema.');
      // Keep every ordinary published attribute. Secondary WKB geometry remains
      // in the original GeoParquet file rather than becoming an opaque JS blob.
      const columns=metadata.schema.slice(1).map(field=>field.name).filter(name=>name!=='original_geometry');
      if(tile.groupCoverage&&tile.groupCoverage.length!==metadata.row_groups.length)throw Error('The geometry coverage grid no longer matches the original row groups.');
      if(tile.groupCoverage||tile.bytes>8*1024*1024){
        limited=await readLargeTile({file,metadata,tile,ranges,request,mask,columns,features,seen,signal,startGroup});
        self.postMessage({id,progress:{done:index+1,total:request.tiles.length}});
        if(limited||request.featureId!==undefined&&features.length)break;
        continue;
      }
      // Ownership coordinates cannot safely reject a building: a long polygon
      // can cross the study boundary while its cx/cy lies far outside it.
      for(const range of ranges){
      const rows=await parquetReadObjects({file,metadata,rowStart:range.rowStart,rowEnd:range.rowEnd,geoparquet:false,utf8:false,columns,compressors:{ZSTD:(input,length)=>decompress(input,new Uint8Array(length))}});
      aborted(signal);
      for(const row of rows){
        if(row.usbf_id===null||row.usbf_id===undefined)throw Error('An original building record has no identifier.');
        const recordId=String(row.usbf_id);if(request.featureId!==undefined&&recordId!==request.featureId)continue;
        if(seen.has(recordId))continue;
        const geometry=decodeFootprint(row.geometry);
        if(request.featureId===undefined&&!turf.booleanIntersects({type:'Feature',properties:{},geometry},mask))continue;
        seen.add(recordId);
        if(features.length===limit){limited=true;break;}
        features.push(api.normalize(row,geometry));
      }
      if(limited||request.featureId!==undefined&&features.length)break;
      }
      self.postMessage({id,progress:{done:index+1,total:request.tiles.length}});
      if(limited||request.featureId!==undefined&&features.length)break;
    }
    aborted(signal);self.postMessage({id,data:{type:'FeatureCollection',features},bytes,networkBytes,cacheHits,limited});
  }catch(error){self.postMessage({id,error:error.message||'Original building data could not load.',code:error.code,name:error.name});}
  finally{if(jobs.get(id)===controller)jobs.delete(id);}
};
