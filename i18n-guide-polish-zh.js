/* Task preparation and portable progress: interface text only. */
(function(){
 const d=window.PortalTranslations['zh-CN'];
 for(const line of `
The saved task guide is invalid.|保存的任务引导信息无效。
Connect the local engine to package full result files.|连接本地引擎后，才能打包完整结果文件。
Connect local engine|连接本地引擎
Choose original records that support analysis.|选择支持分析的原始记录。
Choose analysis data|选择分析数据
Connect the workspace containing this full local result.|连接包含此完整本地结果的工作区。
Choose one area for both sources.|为两个数据源选择同一研究区。
Load two original polygon worksets for comparison.|加载两份原始 Polygon 分析数据，以便比较。
Add a second dataset|添加第二份数据
Load at least two original inputs to merge.|至少加载两份原始输入数据，再执行 Merge。
Import another file|导入另一个文件
Choose a complete polygon boundary layer with at most 100 zones.|选择完整的 Polygon 边界图层，每次最多使用 100 个分区。
Choose or import boundaries|选择或导入边界
Choose the original height field, or use another dataset.|选择原始高度字段，或使用另一份数据。
Choose height field|选择高度字段
Select records, or explicitly choose all workset records.|先选择记录，或明确改用分析数据集的全部记录。
Choose an area to filter these records.|选择研究区，筛选范围内的记录。
Complete these requirements|请先补齐这些条件
Ready for this step|此步骤所需条件已具备
Use existing data or choose an area|使用已有数据或选择区域
Save the Project to keep this task and its input choices. Reopening checks the data again before you continue.|保存 Project 可保留当前任务和输入选择。重新打开后会检查数据，再继续任务。
A Project saves map settings, task progress and available outcome snapshots. Downloaded files and external dependencies have their own locations.|Project 保存地图设置、任务进度和可用的成果快照。已下载文件和外部数据依赖各有存放位置。
Task restored. Review the checked inputs and saved outcomes before continuing.|任务已恢复。请检查输入条件和已保存成果，再继续操作。
The saved selection no longer matches this data. Select records again.|保存的选择集与当前数据不匹配，请重新选择记录。
The saved result does not match these records. Run the result step again.|保存的结果与这些记录不匹配，请重新执行结果步骤。
The restored input needs attention. Run the result step after fixing its requirements.|恢复的输入需要检查。请补齐条件后重新执行结果步骤。
Tasks & results|任务与成果
Checking the original local result file…|正在检查原始本地结果文件…
The original local result file is unavailable. Verify its dependency.|原始本地结果文件不可用，请检查数据依赖。
Verify dependencies|检查数据依赖
View saved outcome|查看已保存成果
Generate a result before reviewing this step.|请先生成结果，再进行检查。
Return to result step|返回执行步骤
Review the result before saving or finishing.|请先检查结果，再保存或完成任务。
Review result|检查结果
Show checked requirements|查看已具备的条件
Data coverage details|数据覆盖详情
Import a boundary file|导入边界文件
Common tasks|常用任务
More tasks|更多任务
Return to task|返回任务引导
What would you like to do?|你想完成什么任务？
Choose an area or import a file|选择研究区域或导入文件
Choose another task|选择其他任务
Current step|当前步骤
Count complete.|记录统计已完成。
Calculate detailed statistics|计算详细统计
The input changed. Count the records again.|输入范围已变化，请重新统计记录数。
The local engine returned an invalid record count.|本地引擎返回的记录数无效。
See all steps|查看所有步骤
Task inputs|本任务使用的输入
About this step|了解此步骤
Choose source and area|选择数据源和范围
Choose an analysis layer|选择分析图层
All records in this layer|此图层的全部记录
Selected records in this layer|此图层中选中的记录
Count all records loaded into this layer. To narrow the count, change Records to use.|可直接统计此图层已加载的全部记录。如需缩小范围，请调整下方的记录范围。
Check the record scope below, then click Count records.|确认下方的记录范围，点击“计算记录数”。
Check the records below, then open Download data to choose a format and save the file.|确认下方的记录范围，点击“下载数据”，选择格式并保存文件。
Open Compare sources. Check both layers and the shared area, then run the comparison.|打开“比较数据源”，确认两个图层和共同研究区后开始比较。
Records in a study area|研究区内的记录
Change study area|更改研究区
Choose a shared study area|选择共同研究区
Choose a data source and an area, then download the buildings there.|选择数据源和范围，下载范围内的建筑记录。
Count the buildings you load for an area or select from a file.|统计研究区内加载的建筑，或文件中选中的建筑。
Compare two original datasets for the same area.|比较同一研究区内的两份原始数据。
Choose one boundary for both data sources. Load the first source here or use an existing layer.|为两个数据源选择同一范围。可以先加载第一个数据源，也可以使用已有图层。
Choose an online source and an area to load original records, or import your own file.|选择在线数据源和范围，加载原始记录，也可以导入自己的文件。
Map previews are for browsing. Downloading and calculating use original records. Panning or zooming keeps those records fixed.|地图预览用于浏览。下载和计算使用原始记录，平移或缩放地图后，这批记录保持不变。
Load original records|加载原始记录
Choose a source and an area. After loading, this task continues with the new records.|选好数据源和范围。加载完成后，任务会自动使用这批记录继续。
Use the records already loaded, or choose a different data source and area.|使用已加载的记录，或重新选择数据源和范围。
Map previews are for browsing. To count, analyze or download buildings, load original records for an area or import a file.|地图预览用于浏览。要统计、分析或下载建筑，请按范围加载原始记录，也可以导入文件。
Adjust the map view|到地图上调整范围
Choose online data|选择在线数据源
Package full Project|创建含本地文件的 Project 数据包
Count records|计算记录数
Calculate height summary|计算高度统计
After running the tool, choose the completed result here.|运行工具后，在这里选择已完成的结果。
Use the current map view, or return to the map to find a place and adjust the zoom.|使用当前地图画面，也可以先回到地图搜索地点、调整缩放范围。
This Project has no local result files. Confirm the input layers below, then continue to download the editable Project.|此 Project 没有依赖本地引擎结果文件。确认下方图层后，即可继续下载可编辑的 Project。
Download the .usbf.json file. Your teammate can open it from Projects.|下载 .usbf.json 文件。团队成员可以从 Project 面板打开此文件。
Saving keeps this guide and its input choices in the Project.|保存后，Project 会保留本任务引导及其已选输入。
Next|下一步
Select the dataset you want to use below and continue. You can also load another source or import a file.|在下方选好要使用的数据集，然后继续。也可以加载其他来源或导入文件。
Result ready. Continue to review it.|结果已生成，点击下一步检查结果。
`.trim().split('\n')){const i=line.indexOf('|');if(i>0)d[line.slice(0,i)]=line.slice(i+1);}
})();
