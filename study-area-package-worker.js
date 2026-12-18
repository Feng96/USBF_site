/* Keep SQLite and binary geometry parsing off the map thread. Each
   import/export runs in a new worker with a bounded lifetime. */
'use strict';
const fileLimit=32*1024*1024, vertexLimit=500000, featureLimit=1000;
const invalid='Choose a valid GeoPackage with one polygon layer.';
const badGeometry='A boundary is empty, invalid, or has unsupported dimensions. Choose 2D polygons.';
const large='Use up to 1,000 boundaries, 500,000 vertices and 32 MiB per file.';
const unsupported='The boundary file needs a supported EPSG coordinate system.';
function check(test,message=invalid){if(!test)throw Error(message);}

async function database(){
  importScripts('vendor/sql.js-1.17.0/sql-wasm.js');
  const response=await fetch('vendor/sql.js-1.17.0/sql-wasm.wasm');
  check(response.ok,'The local GeoPackage reader could not start. Reload and try again.');
  const wasmBinary=await response.arrayBuffer();
  return self.initSqlJs({wasmBinary});
}
function polygons(geometry){
  check(geometry?.type==='Polygon'||geometry?.type==='MultiPolygon',badGeometry);
  return geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates;
}
// Standard GeoPackage binary header, little endian, no optional envelope.
// Always write a two-dimensional MULTIPOLYGON, retaining all component rings.
function encodeGeometry(geometry,extent,limits){
  const parts=polygons(geometry);
  let size=17;
  check(parts.length,badGeometry);
  for(const polygon of parts){
    size+=9;
    check(polygon.length,badGeometry);
    for(const ring of polygon){
      check((limits.vertices+=ring.length)<=vertexLimit,large);
      check(ring.length>=4&&ring[0][0]===ring.at(-1)[0]&&ring[0][1]===ring.at(-1)[1],badGeometry);
      size+=4+ring.length*16;
    }
  }
  const bytes=new Uint8Array(size),view=new DataView(bytes.buffer);
  let at=4;
  const int=value=>{view.setUint32(at,value,true);at+=4;};
  const coord=value=>{view.setFloat64(at,value,true);at+=8;};
  bytes.set([0x47,0x50,0,1]);int(4326);
  bytes[at++]=1;int(6);int(parts.length);
  for(const polygon of parts){
    bytes[at++]=1;int(3);int(polygon.length);
    for(const ring of polygon){
      int(ring.length);
      for(const [x,y] of ring){
        check(Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x)<=180&&Math.abs(y)<=90,badGeometry);
        extent[0]=Math.min(x,extent[0]);extent[1]=Math.min(y,extent[1]);
        extent[2]=Math.max(x,extent[2]);extent[3]=Math.max(y,extent[3]);
        coord(x);coord(y);
      }
    }
  }
  return bytes;
}
function decodeGeometry(bytes,srs,limits){
  check(bytes instanceof Uint8Array&&bytes.length>=17,badGeometry);
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const flags=bytes[3],envelope=flags>>1&7;
  check(bytes[0]===0x47&&bytes[1]===0x50&&!bytes[2]&&!(flags&240)&&envelope<=4,badGeometry);
  check(view.getInt32(4,!!(flags&1))===srs,unsupported);
  let at=8+[0,32,48,48,64][envelope];
  function wkb(nested){
    const endian=bytes[at++];
    check(endian===0||endian===1,badGeometry);
    const little=!!endian;
    function int(){const n=view.getUint32(at,little);at+=4;return n;}
    function coord(){const v=view.getFloat64(at,little);at+=8;check(Number.isFinite(v),badGeometry);return v;}
    const type=int(),count=int();
    check(count>0&&count<=(bytes.length-at)/5,badGeometry);
    if(!nested&&type===6){
      const parts=[];
      for(let i=0;i<count;i++)parts.push(wkb(true).coordinates);
      return {type:'MultiPolygon',coordinates:parts};
    }
    check(type===3,badGeometry);
    const rings=[];
    for(let i=0;i<count;i++){
      const n=int(),ring=[];
      check((limits.vertices+=n)<=vertexLimit,large);
      check(n>=4&&n<=(bytes.length-at)/16,badGeometry);
      for(let j=0;j<n;j++)ring.push([coord(),coord()]);
      check(ring[0][0]===ring[n-1][0]&&ring[0][1]===ring[n-1][1],badGeometry);
      rings.push(ring);
    }
    return {type:'Polygon',coordinates:rings};
  }
  const geometry=wkb(false);
  check(at===bytes.length,badGeometry);
  return geometry;
}
const schema=`
PRAGMA application_id = 1196444487;
PRAGMA user_version = 10300;
PRAGMA foreign_keys = ON;
CREATE TABLE gpkg_spatial_ref_sys (
  srs_name TEXT NOT NULL, srs_id INTEGER NOT NULL PRIMARY KEY,
  organization TEXT NOT NULL, organization_coordsys_id INTEGER NOT NULL,
  definition TEXT NOT NULL, description TEXT
);
INSERT INTO gpkg_spatial_ref_sys VALUES
 ('Undefined Cartesian SRS',-1,'NONE',-1,'undefined',NULL),
 ('Undefined geographic SRS',0,'NONE',0,'undefined',NULL),
 ('WGS 84 geodetic',4326,'EPSG',4326,
  'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433],AUTHORITY["EPSG","4326"]]',NULL);
CREATE TABLE gpkg_contents (
  table_name TEXT NOT NULL PRIMARY KEY, data_type TEXT NOT NULL,
  identifier TEXT UNIQUE, description TEXT DEFAULT '',
  last_change DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  min_x DOUBLE, min_y DOUBLE, max_x DOUBLE, max_y DOUBLE, srs_id INTEGER,
  FOREIGN KEY(srs_id) REFERENCES gpkg_spatial_ref_sys(srs_id)
);
CREATE TABLE gpkg_geometry_columns (
 table_name TEXT NOT NULL UNIQUE, column_name TEXT NOT NULL,
 geometry_type_name TEXT NOT NULL, srs_id INTEGER NOT NULL,
 z TINYINT NOT NULL, m TINYINT NOT NULL, PRIMARY KEY (table_name,column_name),
 FOREIGN KEY(table_name) REFERENCES gpkg_contents(table_name),
 FOREIGN KEY(srs_id) REFERENCES gpkg_spatial_ref_sys(srs_id)
);
CREATE TABLE study_areas (
 fid INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, geom MULTIPOLYGON NOT NULL,
 area_id TEXT NOT NULL UNIQUE, name TEXT NOT NULL, revision INTEGER NOT NULL,
 method TEXT, area_m2 DOUBLE, source_layer TEXT, record_scope TEXT,
 record_count INTEGER, buffer_m DOUBLE, partial BOOLEAN, licenses TEXT, attributes TEXT
);
`;
function writePackage(db,features){
  check(Array.isArray(features)&&features.length>0&&features.length<=featureLimit,large);
  db.run(schema);
  const extent=[Infinity,Infinity,-Infinity,-Infinity],limits={vertices:0};
  db.run('BEGIN');
  const insert=db.prepare('INSERT INTO study_areas (geom,area_id,name,revision,method,area_m2,source_layer,record_scope,record_count,buffer_m,partial,licenses,attributes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
  try{
    for(const {geometry,properties:p} of features){
      insert.run([encodeGeometry(geometry,extent,limits),p.area_id,p.name,p.revision,p.method,p.area_m2,
        p.source_layer,p.record_scope,p.record_count,p.buffer_m,p.partial,JSON.stringify(p.licenses),JSON.stringify(p.attributes)]);
    }
  }finally{insert.free();}
  db.run("INSERT INTO gpkg_contents (table_name,data_type,identifier,description,min_x,min_y,max_x,max_y,srs_id) VALUES ('study_areas','features','study_areas','USBF study boundaries',?,?,?,?,4326)",extent);
  db.run("INSERT INTO gpkg_geometry_columns VALUES ('study_areas','geom','MULTIPOLYGON',4326,0,0)");
  db.run('COMMIT');
  const bytes=db.export();check(bytes.byteLength<=fileLimit,large);return bytes;
}
function readPackage(db){
  db.run('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA temp_store=MEMORY;');
  check([0x47504b47,0x47503130,0x47503131].includes(db.exec('PRAGMA application_id')[0]?.values[0][0]));
  // Never query a view / virtual table supplied in the workspace.
  const tables=new Set((db.exec("SELECT name FROM pragma_table_list WHERE schema='main' AND type='table' LIMIT 1024")[0]?.values||[]).flat());
  check(['gpkg_geometry_columns','gpkg_contents','gpkg_spatial_ref_sys'].every(name=>tables.has(name)));
  const info=db.exec("SELECT g.table_name, g.column_name, g.srs_id, lower(g.geometry_type_name), s.organization, s.organization_coordsys_id FROM gpkg_geometry_columns g JOIN gpkg_spatial_ref_sys s ON g.srs_id=s.srs_id JOIN gpkg_contents c ON g.table_name=c.table_name AND g.srs_id=c.srs_id WHERE c.data_type='features' LIMIT 2")[0]?.values;
  check(info?.length===1);
  const [table,column,srs,type,organization,code]=info[0];
  check(tables.has(table)&&['polygon','multipolygon','geometry'].includes(type));
  check(typeof organization==='string'&&organization.toUpperCase()==='EPSG'&&Number.isSafeInteger(code)&&code>0,unsupported);
  const identifier=name=>{
    check(typeof name==='string'&&name.length>0&&name.length<=256&&!name.includes('\0'));
    return '"'+name.replaceAll('"','""')+'"';
  };
  const columns=db.exec('PRAGMA table_info('+identifier(table)+')')[0]?.values.map(row=>row[1]);
  check(columns?.includes(column)&&columns.length<=256);
  // SQLite table and geometry names come from verified metadata, never from SQL text.
  const statement=db.prepare('SELECT * FROM '+identifier(table)+' LIMIT '+(featureLimit+1));
  const limits={vertices:0},features=[];
  try{
    const names=statement.getColumnNames(),index=names.indexOf(column);
    check(index>=0);
    while(statement.step()){
      check(features.length<featureLimit,large);
      const row=statement.get(),properties={};
      for(let i=0;i<names.length;i++){
        const field=names[i],v=row[i];
        if(i===index||v instanceof Uint8Array||['__proto__','constructor','prototype'].includes(field))continue;
        properties[field]=v;
      }
      features.push({type:'Feature',geometry:decodeGeometry(row[index],srs,limits),properties});
    }
  }finally{statement.free();}
  check(features.length>0);
  return {features,crs:'EPSG:'+code};
}
self.onmessage=async({data})=>{
  let db;
  try{
    if(data.bytes)check(data.bytes.byteLength>100&&data.bytes.byteLength<=fileLimit,large);
    const SQL=await database();
    db=new SQL.Database(data.bytes?new Uint8Array(data.bytes):undefined);
    if(data.bytes)self.postMessage(readPackage(db));
    else{
      const bytes=writePackage(db,data.features);
      self.postMessage({bytes},[bytes.buffer]);
    }
  }catch(error){
    const safe=[large,invalid,badGeometry,unsupported,'The local GeoPackage reader could not start. Reload and try again.'];
    self.postMessage({error:safe.includes(error.message)?error.message:data.bytes?invalid:'Could not create the GeoPackage. Check the area names and try again.'});
  }finally{db?.close();}
};
