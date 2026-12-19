/* Dataset, field, area and user-defined map names stay unchanged. */
(function(){const d=window.PortalTranslations['zh-CN'];for(const row of `
Contents|内容
Add|添加
Hide|隐藏
Show|显示
Hide on this map|在当前地图隐藏
Use project data|使用项目数据
Add layers to design your map.|添加图层，开始制图。
More|更多
Load records|加载记录
Analysis input details|分析输入详情
Project Data|项目数据
Study Areas|研究区
Map Layers|地图图层
Add data to the project|向项目添加数据
Add a dataset to this map|向当前地图添加数据
Create Study Area|创建研究区
Search project data…|搜索项目数据…
Search project data|搜索项目数据
No matching datasets.|没有匹配的数据。
Data added to any map will appear here.|此处汇总项目中所有地图添加的数据。
Hidden on this map|当前地图中已隐藏
Dataset details|数据详情
Project only|尚未加入地图
Used on {count} maps|用于 {count} 张地图
On this map|已在当前地图
Add to current map|添加到当前地图
Partial coverage|覆盖不全
Source unavailable|数据源不可用
Use|用途
Status|状态
Data extent (EPSG:4326)|数据范围 (EPSG:4326)
Extent type|范围类型
Bounding box of the records. Saving a Study Area is optional.|记录的最小外接矩形。可按需另存为研究区。
Loading boundary|加载范围
Working format|处理格式
Bounds (EPSG:4326)|边界坐标 (EPSG:4326)
Zoom to loading boundary|定位加载范围
Original format|原始格式
Release|版本
File size|文件大小
Load another area|加载其他区域的记录
Extract by area|按范围提取现有记录
Save loading boundary as Study Area|将加载范围保存为研究区
Study Area saved|已保存研究区
Maps in this project|此项目中的地图
Current map|当前地图
Show layer|显示图层
Remove from map|从地图移除
Remove from project|从项目移除
Remove “{name}” from the project?|确定从项目中移除“{name}”吗？
It will also be removed from these maps.|以下地图中的该图层也将被移除。
This cannot be undone. Original files on your computer will stay in place.|此操作无法撤销。电脑上的原始文件会保留。
`.trim().split('\n')){const at=row.indexOf('|');d[row.slice(0,at)]=row.slice(at+1);}})();
