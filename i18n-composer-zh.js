/* Map authoring interface. Map titles, names, fields and source values remain opaque. */
Object.assign(window.PortalTranslations['zh-CN'],Object.fromEntries(`
MAP DESIGN|地图设计
Minimize map designer|最小化地图设计器
Map design view|地图设计视图
Design|设计
Rendered preview|渲染预览
Pan, zoom and style the map beside this editor. Your current view becomes the map frame.|可直接平移、缩放旁边的地图并调整图层样式，当前视图即为出图范围。
Live layout guide|实时版式参考
Draft · not the final export|草稿 · 非最终导出效果
Live copy of the current map|当前地图的实时缩略图
Live thumbnail unavailable. The map remains interactive.|暂时无法显示实时缩略图，仍可直接操作地图。
Complete source credits are retained in the export.|导出文件保留完整来源署名。
Generate a rendered preview to check exact output. The live guide does not download data.|生成渲染预览可检查最终出图效果，实时参考不会下载分析数据。
Generate a preview to check the final rendered map.|请生成预览以检查最终地图效果。
Preview is out of date. Update it to include your latest changes.|预览已过期，请更新以包含最新修改。
Preview matches the captured view and layout.|预览对应已捕获的视图和版式。
No rendered preview yet. Generate one after adjusting the map and layout.|尚无渲染预览，请调整地图和版式后生成。
Update preview|更新预览
Back to design|返回设计
Generate preview|生成预览
Resume map design|继续地图设计
Dismiss map design shortcut|关闭地图设计快捷入口
Rendered map preview|地图渲染预览
Map shows grid counts|当前以网格计数显示
Dense areas show grid counts|密集区域以网格计数显示
Individual feature view|逐个要素显示
Filtered feature view|显示筛选后的要素
No result cells visible here|此处没有可见的结果网格
Loading map tiles…|正在加载地图瓦片…
Each circle counts records in one grid cell. Click a circle to zoom in.|每个圆上的数字是该网格的记录数。点击圆可放大。
Numbered circles show dense grid cells. Detailed tiles may also show individual features.|带数字的圆表示密集网格，其他瓦片可能同时显示单个要素。
Click a feature to inspect its original record.|点击地图上的要素可查看其原始记录。
records in this grid cell|条记录属于此网格
Use the attribute table to inspect records at this scale.|当前比例尺下，可打开属性表查看记录。
Records per grid cell|每个网格的记录数
Each grid cell counts records within one map tile. A record crossing tiles may appear in multiple cells.|每个网格统计单个瓦片内的记录。跨越瓦片的记录可能出现在多个网格中。
Purple cells contain selected records.|紫色网格内含已选记录。
Saved display preview|保存的显示预览
Local result view tiles|本地结果的显示瓦片
Some requested source records were not loaded.|部分请求的源记录未加载。
The map shows a bounded preview of a local result.|地图上仅显示本地结果的有限预览。
Some layers were unavailable when this map was saved.|保存地图时部分图层不可用。
`.trim().split('\n').map(row=>{const i=row.indexOf('|');return[row.slice(0,i),row.slice(i+1)];})));
