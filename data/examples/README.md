# Dupont Circle example Project

The building layer contains 30 records from **Building Footprints**, published by the District of Columbia Office of the Chief Technology Officer (OCTO), DC GIS. The publisher licenses these records under the Creative Commons Attribution 4.0 International License. [DC GIS dataset](https://opendata.dc.gov/datasets/DCGIS::building-footprints) · [Publisher item and license](https://www.arcgis.com/home/item.html?id=a657b34942564aa8b06f293cb0934cbd) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

On December 3, 2026, the example queried the publisher for the IDs of every building intersecting the rectangle from (−77.0448, 38.9112) to (−77.0433, 38.91215) in EPSG:4326. It then requested those IDs as GeoJSON with all source attributes and full geometries in EPSG:4326. The file includes the returned IDs, extract time, source credit and license. [DC GIS feature service](https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/Facility_and_Structure/MapServer/1)

US Buildings added the study boundary, map style and location bookmark. The Project embeds this fixed geographic subset so a reader can open the table and repeat the count. [Download the example Project](dupont-circle.usbf.json)
