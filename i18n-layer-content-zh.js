/* Interface text only; dataset names and original records stay unchanged. */
(function(){const d=window.PortalTranslations['zh-CN'];for(const row of `
Visualization layers|可视化图层
Tiles, live previews and reference imagery. Analysis requires original records.|瓦片、实时预览和参考影像。分析需要使用原始记录。
No visualization layers|尚无可视化图层
Browse data catalog|浏览数据目录
Original records, analysis results and study boundaries. These can also appear on the map.|原始记录、分析结果和研究范围边界，也可以显示在地图上。
No analysis data|尚无分析数据
Prepare analysis data|准备分析数据
Both sections can appear on the map. Map order 1 draws on top.|两个区的数据都可以显示在地图上。地图顺序为 1 的图层绘制在最上方。
Map order|地图顺序
No matching layers in this section.|此区没有匹配的图层。
Work with records|用记录做分析
Jump to a layer group|跳转到图层分组
Jump to|跳转到
Map previews|地图预览
Analysis records|分析记录
Pan and zoom to see buildings on the map.|平移或缩放地图，浏览建筑分布。
Choose an area to load records for tables, statistics and downloads.|选择范围并加载记录，即可查看属性表、统计和下载。
Where are the buildings? Pan and zoom to explore a place.|想看建筑分布在哪里？拖动或缩放地图，就能浏览感兴趣的地方。
How many buildings are in this area? Open a table or count the records you loaded. Moving the map keeps that set of records fixed.|想知道这片区域有多少栋建筑？可以打开属性表，或统计已加载的记录。移动地图不会改变这批记录。
Add a map layer to start exploring.|先添加一个想看的地图图层。
Start with a data source and choose the area you want to count.|先选数据来源，再选想要统计的范围。
Count records step by step|跟着指引统计数量
Both groups can appear on the same map. Use the checkboxes to show or hide layers.|两组图层都能显示在同一张地图上。勾选图层名称旁的方框即可显示，取消勾选即可隐藏。
Choose area & load records|选范围并加载记录
Count & summarize|计数与汇总
Records on your computer|记录保存在本机
Connect the local workspace that contains this file to open its records or count them.|连接保存该文件的本地工作区，即可查看或统计其中的记录。
Partial local result|本地结果仅含部分记录
Some parts did not finish loading. A count includes only the records in this file.|部分数据未加载完成，计数仅包含此文件已有的记录。
The map draws tiles as you browse. Tables and counts use the records in the local file.|浏览时，地图按需绘制瓦片。属性表和计数读取本地文件中的记录。
Zoom to see building outlines. To count buildings, choose an area and load its original records.|缩放地图可以查看建筑轮廓。要统计建筑数量，请选定范围并加载该范围的原始记录。
`.trim().split('\n')){const at=row.indexOf('|');d[row.slice(0,at)]=row.slice(at+1);}})();
