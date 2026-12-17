# iHiking.me · 3D 徒步地图

从雨崩村出发，跟着背包客走到雪山脚下。切到全球地图，可以旋转地球，从中国山径一路看到新西兰的火山湖。

[手机和电脑直接打开](https://ihiking.me/) · [全球地图](https://ihiking.me/?view=globe) · [麦理浩径](https://ihiking.me/?trail=maclehose) · [手机扫码](docs/ihiking.me.png)

![雨崩冰湖线](docs/yubeng.jpg)

[江浙沪目录](https://ihiking.me/?collection=jzh) · [江浙经典 58 条](https://ihiking.me/?collection=classics) · [第一视角体验九溪](https://ihiking.me/?trail=jiuxi&view=walk&collection=jzh) · [扫码看九溪](docs/jiuxi-walk.png)

[雪峰下的石径 · 360°](https://ihiking.me/?trail=plan-aiguille&view=real&spot=8) · [九溪十站实拍](https://ihiking.me/?trail=jiuxi&view=real) · [虞山雄鹰线](https://ihiking.me/?trail=xiongying&view=real) · [湖州路线](https://ihiking.me/?collection=jzh&city=湖州)

## 选线

- [中国目录](https://ihiking.me/?collection=china)收录 110 条，分布在 24 个省级地区。按省区、城市筛选后可用前后箭头切换同一地区的路线。也可以在全球地图上点中国，或直接搜索地名。
- [江浙沪](data/江浙沪.md)有 66 条。经典清单 58 项中，2 条有完整主线，45 条展示选段，7 条展示同山域或相关地标的路段，4 条仅有接驳段。目录可单独筛选相关与接驳段。收录名称不保证复现原作者的走法。
- [海外](data/全球选线.md)有 13 条，分布在 11 个国家。除首批海外路线外，新收录法国霞慕尼蓝湖登山道。
- 全部 123 条配有卫星影像、近远景地形和海拔剖面。里程合计约 949 公里，按展示方向估算，含可能重合的路段。序号仅表示浏览顺序。本站按需读取静态文件，不需要账号、定位或第三方地图服务。收藏保存在当前浏览器。

## 沿途实景

目录点「可看实景」查找沿途照片与周边全景。25 条路线有站内实拍素材。进路线后点「实景」，从离当前进度最近的站点开始看。用缩略图、箭头或自动播放切换站点。普通照片可左右滑动、点「全图」看完整画面。360° 全景可拖动环顾、滚轮或双指缩放。关闭后，地图进度与所选站点对齐。链接中的 `spot` 从 1 开始计数。

- 115 张沿途照片来自 [Wikimedia Commons](https://commons.wikimedia.org/)。另有 14 个 360° 实拍站点，由 ordinatous 拍摄并在 [Panoramax](https://api.panoramax.xyz/) 按 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 发布，包含蓝湖沿线 13 个站点和[布雷旺峰](https://ihiking.me/?trail=mont-blanc&view=real&spot=360)附近 1 个站点。
- 各图的标题、作者、来源链接、许可与拍摄位置详见 [public/views](public/views) 中以路线 ID 命名的 JSON。原图经缩放、WebP 转码，缩略图与相应照片沿用各自许可。照片许可与步道数据库许可分开，分发时须保留署名与来源。
- 里程来自拍摄坐标在步道折线上的近似投影。照片可能拍自旁路，坐标也可能有偏差。站点之间存在空白，年份、天气、镜头方向各有差异，无法据此判断实时路况。

**只供观赏。** 线路未经实地核验，收录不代表开放。请遵守当地公告，不擅入管控区域。模型不提供导航、通行判断或救援服务。里程按展示方向估算，未另计返程。海拔和爬升取自地表模型，建筑、林冠、陡崖与水边的误差可能很大。为方便浏览，山体可放大起伏，徒步者尺寸、步幅及速度经过艺术处理。

## 江浙 360° 全景

| 路线 | 有拍摄坐标的全景 | 其他观看方式 |
| --- | --- | --- |
| [九溪十八涧](https://ihiking.me/?trail=jiuxi&view=360) | 九溪烟树和龙井村两端 | [龙井茶山航拍](https://ihiking.me/?trail=jiuxi&view=360&spot=3)和九溪山谷 |
| [虞山雄鹰线](https://ihiking.me/?trail=xiongying&view=360) | 3.45 至 4.76 公里间 5 站，含巨石夹道、藏海寺、剑阁 | [剑门景区](https://ihiking.me/?trail=xiongying&view=360&spot=6) |
| [八都岕乌龙古道](https://ihiking.me/?trail=badu-wulong&view=360) | 山径暂无可核实站点 | [许家村山脚公路](https://www.360cities.net/image/changxing-ancient-ginkgo-corridor-283-zhejiang-province)距图示起点约 300 米。古银杏公园和方一村为谷地周边画面 |

点击「360° 全景」或「周边 360°」加载外部播放器。点站名、箭头或使用链接中的 `spot` 选站。里程来自拍摄坐标向轨迹的最近点投影。无精确坐标的周边作品不改变地图进度。站点之间没有连续街景。

- [沿线站点与原链接](data/street-views.json)使用 [Google 地图官方嵌入](https://about.google/brand-resource-center/products-and-services/geo-guidelines/)。若访问受限，可在底部切换至 720云，或看站内照片。
- [周边全景](src/panoramas.ts)按 [720云用户协议第 5.3 条](https://www.720yun.com/bbs/article?id=288&isApp=1)作非商业展示，保留原播放器、作者、平台与原作链接。部分场景限时预览，后续观看可能有广告或收费。商业使用需另行取得授权。
- 360Cities 的作品以外链打开。全景由原站托管，可能变更或失效，离线包不包含第三方画面。部署时若设置 CSP，请在 `frame-src` 中允许 `https://www.google.com/maps/embed` 与 `https://www.720yun.com`。

## 本地预览

在这个目录运行以下命令。验证环境为 Node.js 26、npm 和 Chrome。已附上地形与步道，无需运行数据采集脚本。

```sh
npm ci
npm run dev
```

[雨崩冰湖线](http://127.0.0.1:5186/) · [中国香港麦理浩径](http://127.0.0.1:5186/?trail=maclehose) · [全球地图](http://127.0.0.1:5186/?view=globe) · [富士山](http://127.0.0.1:5186/?trail=fuji) · [平面模式](http://127.0.0.1:5186/?trail=yubeng&flat=1)

构建后还可双击 [打开徒步地图.command](打开徒步地图.command)，或运行 `python3 scripts/preview.py --open`。预览仅绑定本机，默认端口 4186。

![全球选线](docs/globe.jpg)

## 操作

| 目的 | 操作 |
| --- | --- |
| 找路线 | 打开左上角精选清单，或按 / 搜索地点和路线，按里程、最高海拔排序 |
| 调整镜头 | 拖动旋转，滚轮或双指缩放，右键、Shift 拖动或双指平移。点指南针朝北，双击或按 Home 复位 |
| 第一视角 | 点左上方「第一视角」，拖动环顾，双击回正。点海拔图跳到沿途任一位置，或点「切回跟随」保留进度 |
| 比例尺 | 全景可放大至初始倍率的 36 倍。比例尺按焦点所在水平面估算，不代表固定比例或卫星影像分辨率 |
| 跟随徒步者 | 点「开始漫游」，空格播放或暂停，点击倍速切换 0.5、1、2、4 倍，Esc 恢复全景 |
| 查看地形 | 悬停、点按或拖动海拔剖面。手机右下角可展开。右侧图层按钮切换等高线，2D 切至平面图 |
| 分享 | 复制链接包含路线、里程进度和视图。回环地址只适用于本机预览 |
| 无 WebGL 2 | 自动使用卫星平面图，可平移、缩放和沿线播放，也可用清单选线 |

第一视角按地形网格的三角面计算脚下高程，取消垂直放大。视点约离地 1.64 米，默认水平速度为 1.52 米/秒，可用 0.5–8 倍速。转头随前后路径方向平滑变化。路面、草木、天空和阴影由程序模拟，另设独立的实景入口。原始卫星影像和高程分辨率有限，无法识别真实的路宽、桥梁、台阶或路障。

![九溪十八涧第一视角示意](docs/jiuxi-walk.jpg)

## 验证与打包

```sh
npm run package
env TEST_WEBKIT=1 npm run test:browser
# 开发服务器运行期间执行，或用 SITE 指定已部署的站点根地址
env TEST_WEBKIT=1 node qa/scenes.mjs
env TEST_WEBKIT=1 node qa/hosted.mjs
```

打包重建目录，运行离线单测、类型检查和生产构建，验证两个 ZIP。浏览器测试使用本机 Chrome 和 Playwright，未安装 WebKit 时可去掉 `env TEST_WEBKIT=1`。测试覆盖收藏、分享链接、选线和漫游流程、历史记录、触屏布局、无 WebGL 回退及跨站请求检查。截图保存在 `OSSTACK_SCRATCH_ROOT` 下，未设置时使用临时目录中的 osstack。

- `build/ihiking.me-local.zip` 解压后可从 Python 3.9+ 本机预览，不需要 Node.js。
- `build/ihiking.me-static.zip` 与 `dist/` 为站点根目录内容。使用支持 JS 模块、WebP 和静态二进制文件的 HTTP 服务器。不要双击 index.html。
- 发布时上传 `dist/` 下的静态内容，保持目录结构和原始文件名。目录、HTML 与站点脚本应使用同一构建版本。

## 数据维护

线路清单由 [sources.json](data/sources.json) 指定。线路依据 [OpenStreetMap](https://www.openstreetmap.org/copyright) 的原始相连节点，未使用旧库的启发式轨迹。步道派生数据库按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。每条记录包含来源、WGS84 有序坐标、截取范围、采集日与坐标哈希。[地形说明](data/地形.md)记录近远景精度、异常处理和离线重建方式。

- `scripts/trails.py`、`scripts/world.py` 定义手选 OSM 关系或路径。新增线路先核实连续性、覆盖范围与地名。刷新快照时需核对上游变化，不能用直线补断点。
- `scripts/terrain.py` 生成 Mapzen 或 Copernicus 高程网格。按路线选择 512 × 512 近景和三倍宽的 256 × 256 远景。
- `scripts/sentinel.py` 需要 rasterio、numpy、shapely、requests。从 [Element 84 Earth Search](https://earth-search.aws.element84.com/v1) 查找低云量 Sentinel-2 L2A 数据，选取与网格相交的 [COG](https://registry.opendata.aws/sentinel-2-l2a-cogs/) 窗口并重投影。各路线来源和范围在 `public/sentinel/<id>.json`。影像时间、云量和雪线可能不同。重新取数时需重新核对范围和影像质量。
- `npm run catalog` 根据近景计算剖面和估算爬升，每条轨迹生成一个独立的 `public/tracks/<id>.json`。沿线高程每约 30 米取样，用三点加权平均降低噪声后累加正高差，海拔起伏小于 50 米的路线隐藏爬升。
- 启动开发服务器后，在另一终端运行 `npm run covers`，从同一实时模型生成缩略图。更新单条可在命令后追加 `-- yubeng`。
- [完整署名和许可](public/credits.txt)包含影像、NASA 地球纹理、前端依赖。分发时请保留[地形署名](public/terrain/credits.txt)和步道数据库。
