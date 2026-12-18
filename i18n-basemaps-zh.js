/* Basemap interface only; source names, file names and configuration values remain opaque. */
Object.assign(window.PortalTranslations['zh-CN'], Object.fromEntries(`
Basemaps|底图
REFERENCE MAP|参考底图
Close basemaps|关闭底图选项
Basemap options|底图选项
Reference maps|参考底图
Custom web tiles|自定义网络瓦片
Upload basemap|上传底图
Reference maps provide visual context. They do not change the analysis records.|参考底图提供显示背景，不改变分析记录。
Light canvas|浅色画布
Esri Light Gray Canvas · a quiet reference map|Esri Light Gray Canvas · 简洁的参考底图
Street names, places and local context|街道名称、地点与周边背景
Satellite imagery|卫星影像
Esri World Imagery · reference imagery only|Esri World Imagery · 仅作为参考影像
USGS aerial imagery|USGS 航空影像
U.S. aerial photographs for viewing roofs and streets. Image dates vary by location.|用美国航空影像查看屋顶与街道。各地影像的拍摄日期有所不同。
Dark canvas|深色画布
Esri Dark Gray Canvas · muted context for bright layers|Esri Dark Gray Canvas · 适合搭配明亮图层的深色背景
USGS The National Map · contours, roads and geographic context|USGS The National Map · 等高线、道路与地理背景
Terrain relief|地形晕渲
Esri World Terrain Base · shaded terrain, without building attributes|Esri World Terrain Base · 地形背景，不含建筑属性
USGS shaded relief|USGS 地形晕渲
See the slopes and valleys around U.S. buildings using USGS 3DEP elevation data.|用 USGS 3DEP 高程数据查看美国建筑周边的坡地和山谷。
NASA night lights (2016)|NASA 夜间灯光（2016）
Global nighttime lighting at 500 m resolution. Best viewed at city or regional scale.|全球夜间灯光影像，分辨率为 500 米，适合查看城市或区域范围的灯光分布。
Blank canvas|空白画布
No reference tiles · a white background for your own layers|无参考瓦片 · 使用白色背景显示用户图层
Use custom basemap|使用自定义底图
Connect a public raster tile service. The service must allow browser access.|连接公开的 Raster 瓦片服务；服务必须允许浏览器访问。
Basemap name|底图名称
HTTPS XYZ template|HTTPS XYZ 模板
Tile size|瓦片大小
Minimum zoom|最小缩放级别
Maximum zoom|最大缩放级别
Tile scheme|瓦片方案
Source attribution|来源署名
Apply custom tiles|应用自定义瓦片
Open a PNG, JPG or WebP image, or a USBF XYZ configuration JSON. Files stay in this browser.|打开 PNG、JPG、WebP 图像或 USBF XYZ 配置 JSON；文件保留在当前浏览器中。
Basemap file|底图文件
Image placement · EPSG:4326|图像放置范围 · EPSG:4326
Enter the image rectangle in longitude / latitude, or place it over the current map view. This stretches the image to that rectangle; it does not detect its location.|输入图像矩形范围的经纬度，或将图像放到当前地图范围。这会把图像铺到该矩形内，不会自动识别图像位置。
Place over current view|放到当前地图范围
Images: up to 16 MiB, 8,192 pixels per edge and 24 megapixels. This entry does not import vector MapLibre styles or GeoTIFF.|图像上限为 16 MiB、每边 8,192 像素及 24 百万像素。此入口不导入 Vector MapLibre 样式或 GeoTIFF。
Apply uploaded basemap|应用上传的底图
XYZ JSON example|XYZ JSON 示例
Custom basemaps reopen from Project files, not map links.|自定义底图通过 Project 文件重新打开，地图链接不包含自定义底图。
Preparing basemap…|正在准备底图…
Basemap applied. Your data layers are unchanged.|底图已应用，数据图层保持不变。
Enter a public HTTPS XYZ template with {z}, {x} and {y}.|请输入包含 {z}、{x} 和 {y} 的公开 HTTPS XYZ 模板。
Custom tiles need a public HTTPS address without embedded credentials or a fragment.|自定义瓦片需使用公开 HTTPS 地址，不能包含内嵌登录信息或 URL 片段。
Enter west, south, east and north in EPSG:4326.|请使用 EPSG:4326 输入西、南、东、北边界。
Image bounds need west < east and south < north inside the map latitude range.|图像边界需满足西小于东、南小于北，并位于地图支持的纬度范围内。
Choose a USBF XYZ configuration or a PNG, JPG or WebP image. General MapLibre styles are not supported here.|请选择 USBF XYZ 配置或 PNG、JPG、WebP 图像，此入口不支持通用 MapLibre 样式。
This custom basemap configuration contains unsupported fields.|此自定义底图配置含有不支持的字段。
Enter a basemap name.|请输入底图名称。
Keep source attribution within 4,000 characters.|来源署名请控制在 4,000 个字符以内。
Choose valid tile size, scheme and zoom levels from 0 to 22.|请选择有效的瓦片大小、方案，以及 0 到 22 之间的缩放级别。
Image bounds must use four EPSG:4326 corners.|图像边界必须使用四个 EPSG:4326 角点。
Image corners must describe a west/south/east/north rectangle.|图像角点必须构成由西、南、东、北边界定义的矩形。
Choose an undamaged PNG, JPG or WebP image.|请选择未损坏的 PNG、JPG 或 WebP 图像。
Use an image up to 8,192 pixels per edge and 24 megapixels.|请使用每边不超过 8,192 像素、总像素不超过 24 百万的图像。
This basemap is unavailable. Open its project file or choose another basemap.|此底图当前不可用，请打开对应的 Project 文件或选择其他底图。
Choose an image file up to 16 MiB.|请选择不超过 16 MiB 的图像文件。
This image exceeds the graphics texture size available on this device.|此图像超出了当前设备支持的图形纹理大小。
The image could not be decoded. Choose another image.|此图像无法解码，请选择其他图像。
Basemap change cancelled.|底图更改已取消。
Choose a basemap file first.|请先选择底图文件。
Keep the XYZ JSON configuration within 64 KiB.|XYZ JSON 配置请控制在 64 KiB 以内。
The XYZ configuration JSON is invalid.|XYZ 配置 JSON 无效。
Image configurations need their original image. Choose an image file instead.|图像配置需要原始图像文件，请选择对应图像。
West|西
East|东
`.trim().split('\n').map(row => { const at=row.indexOf('|'); return [row.slice(0,at),row.slice(at+1)]; })));
Object.assign(window.PortalTranslations['zh-CN'],{
 'NAIP aerial imagery':'NAIP 航空影像',
 'USDA aerial photos for roofs and parcels in the contiguous U.S. Mostly 0.6 m imagery. Dates vary by location.':'USDA 航空影像，适合查看美国本土相连各州的屋顶和地块。分辨率多为 0.6 米，拍摄日期因地点而异。',
 'Maxar WorldView':'Maxar WorldView',
 'High-resolution satellite imagery for roofs and buildings. Requires licensed Maxar access through your local engine.':'适合查看屋顶和建筑的高分辨率卫星影像。需要通过本地引擎连接已获授权的 Maxar 账户。',
 'Maxar denied access. Check the WorldView imagery permissions for your account.':'Maxar 拒绝了访问。请确认账户有权使用 WorldView 影像。',
 'Maxar request limit reached. Wait before retrying.':'已达到 Maxar 请求限额，请稍后重试。',
 'WorldView timed out. Retry or choose NAIP.':'WorldView 请求超时，请重试或选择 NAIP。',
 'Could not load WorldView. Check the local engine and its network connection.':'无法加载 WorldView。请检查本地引擎及其网络连接。',
 'Shared maps do not include access to licensed WorldView imagery.':'共享地图不包含 WorldView 影像的访问授权。',
 'Connect a local engine with WorldView support to use licensed Maxar imagery.':'请连接支持 WorldView 的本地引擎，以使用已获授权的 Maxar 影像。',
 'Update USBF Engine to use WorldView or choose NAIP.':'请更新 USBF Engine 以使用 WorldView，或选择 NAIP。',
 'The local engine has no Maxar API key configured.':'本地引擎尚未配置 Maxar API 密钥。',
 'Select WorldView to use your licensed imagery in this tab.':'选择 WorldView，即可在此标签页使用已获授权的影像。',
 'NAIP covers the contiguous U.S. Move the map or choose another basemap.':'NAIP 覆盖美国本土相连各州。请将地图移到覆盖区或更换底图。',
 'Change basemap':'更换底图','Connect WorldView':'连接 WorldView','View options':'查看选项',
 'Pair USBF Engine with this tab. In the desktop app, open WorldView and enter your Maxar API key. Then choose WorldView on the map. Imagery requests may count against your Maxar plan.':'先在此标签页配对本地引擎 USBF Engine。在桌面程序中点击 WorldView，输入 Maxar API 密钥。回到地图选择 WorldView。影像请求可能消耗 Maxar 套餐额度。',
 'WorldView setup instructions':'查看 WorldView 配置说明','Local engine settings':'本地引擎设置','Use NAIP instead':'改用 NAIP',
 'Checking WorldView access…':'正在检查 WorldView 权限…'
});
