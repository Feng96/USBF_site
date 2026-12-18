/* Relationship names, selection rules and area measurements. */
(function(){
 const d=window.PortalTranslations['zh-CN'];
 for(const row of `
Spatial relationship|空间关系
All saved study areas|全部已保存研究区
Select by spatial relationship|按空间关系筛选
Intersects · includes boundary contact|相交 · 包含仅接触边界
Within · fully inside|完全落入 · 允许内侧贴边
Partly inside|部分落入
Touches only|仅接触边界
Outside · disjoint|范围外 · 完全不相交
Positive area inside|有面积落入
Representative point inside or on the boundary|代表点位于范围内或边界上
Include any contact, even a shared edge or corner.|包含所有相交记录，共边或共点也计入。
No part lies outside and some interior lies inside. A footprint may share an edge with the area.|整个要素均在范围内，且部分内部位于范围内部。建筑轮廓可以从内侧贴边。
Some interior lies inside and some part lies outside. A shared edge alone does not qualify.|一部分在范围内部，一部分在外部。仅共边或共点不计入。
The geometries meet only at the boundary. They share no interior.|只在边界接触，内部没有重合。
Only disjoint records in the chosen input qualify. Areas beyond the loaded data are not searched.|仅统计当前输入中与研究范围完全分离的记录。不会搜索未加载的数据。
The input already intersects the saved area. Choose all workset records or a selection to find records outside that same area.|当前输入已经按保存范围筛选。要查找该范围以外的记录，请将输入改为全部记录或已选记录。
Include polygons with positive area inside, including fully contained polygons. Boundary contact alone contributes zero.|包含与研究范围重合面积大于零的面，包括完全落入的面。仅接触边界的面不计入。
Test one point on each feature, including points on the boundary. The rest of the feature may extend outside.|按每个要素上的一个代表点判断，边界上的点也计入。其余部分可以在范围外。
Each original record is tested once against the combined area.|先合并研究范围，再对每条原始记录判断一次。
Each zone is tested separately. A building can match more than one zone.|逐区统计。同一栋建筑可能在多个区中计入。
Replaces the selection with matching original records. A layer with several polygons is treated as one combined area.|用匹配的原始记录替换当前选择。图层中的多个面按合并范围判断。
Spatial relationships require a browser workset. Native zone reports support intersects only.|请用浏览器中的分析数据集进行空间关系分析。本地引擎的分区报告仅支持相交。
Local engine selection includes every record touching or overlapping the drawn polygon. Other relationships require a browser workset.|本地引擎会选中与所绘多边形接触或重叠的记录。其他关系需使用浏览器中的分析数据集。
Choose a supported spatial relationship.|请选择支持的空间关系。
Choose a nonempty polygon boundary.|请选择非空的多边形边界。
Zone|分区
Within|完全落入
Outside|范围外
Intersects|相交
No geometry|无几何
Matching records|匹配记录数
Whole footprint area · m²|完整轮廓面积 · 平方米
Area inside · m²|实际落入面积 · 平方米
Both areas sum the matching footprints. Only the part inside the zone contributes to the second area. Overlapping footprints can count the same ground twice.|两项面积均按匹配记录逐栋累加。完整面积保留整栋轮廓，实际落入面积只计分区内的部分。不同建筑重叠的部分可能重复计算。
Spatial relationships for all input records|当前输入的空间关系分布
Intersects includes within, partly inside and touches. Empty geometry is excluded from every relationship.|相交包括完全落入、部分落入和仅接触边界。无几何的记录不计入任何空间关系。
Download relationship counts and areas · CSV|下载空间关系与面积统计 · CSV
The local engine returns whole footprint areas only. Area inside and other relationships are unavailable.|本地引擎仅返回完整轮廓面积，无法提供实际落入面积及其他空间关系。
{output} result features from {input} input records.|输入 {input} 条记录，输出 {output} 个要素。
`.trim().split('\n')){
  const i=row.indexOf('|');d[row.slice(0,i)]=row.slice(i+1);
 }
})();
