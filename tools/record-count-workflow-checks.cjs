/* The import limit is 50,000 features. Count them without taking a geometry or numeric snapshot. */
module.exports=async qa=>{
  const path=require('node:path'),fs=require('node:fs'),{page:p,ok}=qa,n=50000;
  await qa.open();
  const id=await p.evaluate(async n=>{
   const features=Array.from({length:n},(_,i)=>{
    const x=-77+(i%250)*.0002,y=38.9+Math.floor(i/250)*.0002,d=.00005;
    return {type:'Feature',id:i,properties:{identifier:'building-'+i,height_m:i%17?(i*7919)%1000:null,footprint_area:40+i%11,roof:'flat',floors:i%12,source:'USBF benchmark',year:1970+i%54,confidence:(i%100)/100},geometry:{type:'Polygon',coordinates:[[[x,y],[x+d,y],[x+d,y+d],[x,y+d],[x,y]]]}};
   });
   return (await PortalLayers.addGeoJSON('50,000 QA buildings',{type:'FeatureCollection',features},{id:'count-benchmark',dataRole:'buildings',heightField:'height_m'},{restore:true,visible:false})).id;
  },n);
  await p.evaluate(id=>PortalTaskGuides.open('count',{layerId:id,mode:'all'}),id);
  const algorithms=await p.evaluate(async id=>{
    const layer=PortalLayers.layers.get(id),old=[],current=[];
    for(let k=0;k<7;k++){
      const start=performance.now();
      await PortalTaskGuides.summarize(layer,'all',null,false);
      const halfway=performance.now();
      await PortalAnalysisData.countRecords(layer,'all');
      old.push(halfway-start);current.push(performance.now()-halfway);
    }
    return {old,current};
  },id);
  const result=await p.evaluate(async ()=>{
   let fieldAggregates=[],elapsed=[],lastTotal;
   const original=PortalAnalysisData.summarize;
   PortalAnalysisData.summarize=function(values){const start=performance.now();const result=original.apply(this,arguments);fieldAggregates.push({values:values.length,ms:performance.now()-start});return result;};
   try{
    for(let i=0;i<5;i++){
     const start=performance.now();await document.querySelector('[data-workflow-run]').onclick();elapsed.push(performance.now()-start);
    }
    lastTotal=document.querySelector('[data-workflow-result] dd').textContent;
   }finally{PortalAnalysisData.summarize=original;}
   return {fieldAggregates,elapsed,lastTotal};
  });

  ok(result.lastTotal==='50,000'&&!result.fieldAggregates.length,'Five full-layer guide counts return all 50,000 buildings without aggregating any height values');
  await p.evaluate(async id=>{
    const keys=new Map([[id,'bench']]),saved=PortalTaskGuides.serialize({layerKeys:keys}),entry=saved.goals.find(g=>g.goal==='count');
    entry.summary.value={...entry.summary.value,field:'height_m',valid:47058,min:1,max:999,mean:500};
    await PortalTaskGuides.restore(saved,{layersByKey:new Map([['bench',PortalLayers.layers.get(id)]]),projectId:PortalProjects.current.id});
  },id);
  ok(await p.locator('[data-workflow-result] dd').first().innerText()==='50,000','Projects saved with the old count-and-height summary restore the exact record count');
  await p.evaluate(async id=>{document.querySelector('#task-guides-dialog').close();await PortalLayerActions.run('statistics',id,{mode:'all'});},id);
  const stats=async()=>{await p.locator('#analysis-count').click();await p.evaluate(()=>PortalAnalysis.whenReady());return p.evaluate(()=>PortalAnalysis.overview);};
  ok((await stats()).records===n,'The regular layer Statistics action returns 50,000 without a snapshot');
  const download=await qa.download(()=>p.locator('#analysis-stats-download').click(),'record-count.csv');
  const csv=fs.readFileSync(download,'utf8');
  ok(csv.includes('50000')&&csv.includes('50,000 QA buildings')&&!csv.includes('average_height'),'A count downloads with scope and source, without uncalculated height fields');
  await p.locator('#analysis-capture').click();await p.evaluate(()=>PortalAnalysis.whenReady());
  const detailedError=await p.evaluate(()=>PortalAnalysis.error);
  ok(detailedError.includes('20,000'),'Detailed statistics retain the explicit snapshot size limit');
  await p.evaluate(id=>{const l=PortalLayers.layers.get(id);PortalGISSelection.set(l,[l.data.features[2],l.data.features[48]],'replace');},id);
  await p.locator('#analysis-scope').selectOption('selection');
  ok((await stats()).records===2,'Selected-record counts preserve the two original feature identities');
  await p.locator('#analysis-capture').click();await p.evaluate(()=>PortalAnalysis.whenReady());
  ok(await p.evaluate(()=>PortalAnalysis.overview.records===2&&PortalAnalysis.overview.height.valid===2),'Full statistics still calculate height values on the selected records');
  await p.evaluate(id=>{const l=PortalLayers.layers.get(id);PortalGISSelection.set(l,[l.data.features[3]],'replace');},id);
  ok((await stats()).records===1&&await p.evaluate(()=>!PortalAnalysis.snapshot),'Recounting a changed selection cannot mark the previous two-record geometry snapshot as current');
  await p.evaluate(()=>PortalDataWorkspace.saveArea(PortalGISRange.value(turf.bboxPolygon([-77.00001,38.89999,-76.99991,38.90009]),'One QA building',{kind:'box',crs:'EPSG:4326'})));
  await p.locator('#analysis-scope').selectOption('area');
  ok((await stats()).records===1,'An explicit saved area counts only its intersecting building in the 50,000-feature layer');
  await p.evaluate(id=>{document.querySelector('#analysis-workspace').close();PortalTaskGuides.open('count',{layerId:id,mode:'area'});},id);
  await p.locator('[data-workflow-run]').click();
  await p.waitForFunction(()=>document.querySelector('[data-workflow-result] dd')?.textContent==='1');
  ok(qa.errors.length===0,'Guided and regular statistics agree on the saved area with no browser errors');
  fs.writeFileSync(path.join(qa.out,'count-benchmark.json'),JSON.stringify({sourceRecords:n,sourceFields:8,algorithms,guide:result,detailedError,checks:qa.checks},null,2));
};
