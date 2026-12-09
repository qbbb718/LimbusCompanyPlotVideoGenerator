- [API 文档](#api-文档)
  - [目录](#目录)
  - [1. 健康检查与系统](#1-健康检查与系统)
    - [健康检查](#健康检查)
    - [初始化音频系统](#初始化音频系统)
  - [2. 剧情记录 (Records)](#2-剧情记录-records)
    - [获取所有记录](#获取所有记录)
    - [创建新记录](#创建新记录)
    - [更新记录](#更新记录)
    - [删除记录](#删除记录)
    - [文本转记录](#文本转记录)
    - [导入记录](#导入记录)
    - [导出记录](#导出记录)
    - [生成视频](#生成视频)
  - [3. 角色 (Characters)](#3-角色-characters)
    - [获取所有角色](#获取所有角色)
    - [添加新角色](#添加新角色)
    - [更新角色](#更新角色)
    - [删除角色](#删除角色)
    - [导出角色](#导出角色)
    - [导入角色](#导入角色)
  - [4. 立绘 (Portraits)](#4-立绘-portraits)
    - [添加立绘](#添加立绘)
    - [更新立绘](#更新立绘)
    - [调整立绘顺序](#调整立绘顺序)
    - [删除立绘](#删除立绘)
    - [设置默认立绘](#设置默认立绘)
    - [渲染立绘预览图](#渲染立绘预览图)
  - [5. 背景 (Backgrounds)](#5-背景-backgrounds)
    - [获取所有背景](#获取所有背景)
    - [获取单个背景](#获取单个背景)
    - [获取背景资源文件](#获取背景资源文件)
    - [获取背景缩略图](#获取背景缩略图)
    - [上传背景文件](#上传背景文件)
    - [添加背景](#添加背景)
    - [更新背景](#更新背景)
    - [删除背景](#删除背景)
    - [上传背景缩略图](#上传背景缩略图)
    - [导出背景](#导出背景)
    - [导入背景](#导入背景)
  - [6. 音频 (Audios)](#6-音频-audios)
    - [获取所有音频](#获取所有音频)
    - [添加音频](#添加音频)
    - [更新音频](#更新音频)
    - [删除音频](#删除音频)
    - [获取音频文件](#获取音频文件)
    - [导出音频](#导出音频)
    - [导入音频](#导入音频)
  - [7. 角色名片 (Character Cards)](#7-角色名片-character-cards)
    - [获取角色名片图片](#获取角色名片图片)
    - [用当前参数预览角色名片](#用当前参数预览角色名片)
  - [8. 异步渲染任务 (Async Jobs)](#8-异步渲染任务-async-jobs)
    - [获取任务状态](#获取任务状态)
    - [获取任务详情](#获取任务详情)
    - [获取失败任务](#获取失败任务)
  - [9. 资源包 (Resource Bundle)](#9-资源包-resource-bundle)
    - [导出全部资源](#导出全部资源)
    - [导入全部资源](#导入全部资源)
    - [资源包结构](#资源包结构)
  - [通用响应格式](#通用响应格式)
    - [成功响应](#成功响应)
    - [错误响应](#错误响应)
  - [CORS 配置](#cors-配置)


# API 文档

本文档列出后端提供的所有 REST API 端点，供前端或第三方调用参考。

**基础URL**: `http://localhost:8081/api`

---

## 目录

1. [健康检查与系统](#1-健康检查与系统)
2. [剧情记录 (Records)](#2-剧情记录-records)
3. [角色 (Characters)](#3-角色-characters)
4. [立绘 (Portraits)](#4-立绘-portraits)
5. [背景 (Backgrounds)](#5-背景-backgrounds)
6. [音频 (Audios)](#6-音频-audios)
7. [角色名片 (Character Cards)](#7-角色名片-character-cards)
8. [异步渲染任务 (Async Jobs)](#8-异步渲染任务-async-jobs)

---

## 1. 健康检查与系统

### 健康检查
- **URL**: `GET /health`
- **说明**: 检查后端服务是否正常运行
- **响应**: `Object` - 状态信息
```json
{
  "status": "UP",
  "timestamp": 1722470400000
}
```

### 初始化音频系统
- **URL**: `GET /init-audio`
- **说明**: 初始化音频处理系统（实际调用端点，由AudioController提供）
- **响应**: `Object` - 初始化结果
```json
{
  "status": "success",
  "message": "音频系统初始化成功"
}
```
- **备用端点**: `GET /plot-video/init-audio` (返回String格式，由PlotVideoController提供)

### 运行期默认值
- **URL**: `GET /config/defaults`
- **说明**: 把后端 `application*.yml` 的 `project.*`（缺省见 `ProjectConfig` 的常量）里前端也要用的几个默认值给前端。
  前端启动时读一次，避免在自己那边再抄一份常量 —— 抄的那份会和成片实际用的值悄悄分叉。
  读不到时前端回落到自己镜像的常量，**不影响编辑与导出**。
- **响应**: `Object`
```json
{
  "defaultStayFrames": 75,
  "defaultDialogueSpeed": 3,
  "frameRate": 30
}
```
- **字段**:
  - `defaultStayFrames`: 结尾停留帧数默认值（「文本」页单条记录的「结尾停留（帧）」留空时用的就是它）
  - `defaultDialogueSpeed`: 新建记录的默认显示速度档位（1~6）
  - `frameRate`: 帧率（帧 ↔ 秒换算）

---

## 2. 剧情记录 (Records)

### 获取所有记录
- **URL**: `GET /records`
- **说明**: 获取所有剧情记录列表
- **响应**: `List<Record>`

### 创建新记录
- **URL**: `POST /records`
- **说明**: 创建新的剧情记录
- **请求体**: `Record` JSON 对象
- **响应**: `Record` - 创建后的记录

### 更新记录
- **URL**: `PUT /records/{id}`
- **说明**: 更新指定ID的剧情记录
- **路径参数**: `id` - 记录UUID
- **请求体**: `Record` JSON 对象
- **响应**: `Record` - 更新后的记录

### 删除记录
- **URL**: `DELETE /records/{id}`
- **说明**: 删除指定ID的剧情记录
- **路径参数**: `id` - 记录UUID

### 文本转记录
- **URL**: `POST /text-to-records`
- **说明**: 将纯文本脚本解析为剧情记录列表
- **请求体**:
```json
{
  "text": "[BGM名称]\n{背景图片名称}\n说话人: 对话内容(情绪)%位置%\n旁白: 对话内容"
}
```
- **`%位置%`**: 可选，角色在画面中横向的位置，用百分比填写，`%0%` 最左，`%50%` 画面中间，`%100%` 最右；不写则默认居中。
  解析后换算为 `CharacterVisual.adjX`（画面宽 1920 时：`%0%` → `-960`，`%50%` → `0`，`%100%` → `+960`）。
  可写在情绪之前或之后（`…(HAPPY)%70%` 与 `…%70%(HAPPY)` 等价）。旧的 `<位置>` 写法已废弃，不再识别。
- **标点兼容**: 说话人冒号兼容半角 `:` 与全角 `：`；情绪括号兼容半角 `()` 与全角 `（）`；位置百分号兼容 `%` 与 `％`；行首行尾的全角空格（U+3000）会被忽略。
- **情绪取值**: 支持英文枚举名/小写 code（`HAPPY` / `happy`）与资源库中文显示名（`开心` / `生气` / `悲伤` / `惊讶` / `困惑` / `害羞` / `受伤` / `正常`）。无法识别的括号内容会保留在正文中，不会被吞掉。
- **响应**: `List<Record>`

### 导入记录
- **URL**: `POST /records/import`
- **说明**: 从JSON文件导入记录
- **请求体**: `multipart/form-data`，字段名 `file`
- **响应**: `List<Record>`

### 导出记录
- **URL**: `POST /records/export`
- **说明**: 导出记录为JSON文件
- **请求体**:
```json
{
  "records": [ ... ]
}
```
- **响应**: 文件下载 (JSON)

### 渲染单条记录的预览图
- **URL**: `POST /records/preview`
- **说明**: 按当前设置把一条记录渲染成 PNG 预览图（结果按 `uuid + 分辨率 + 剧情模式` 缓存在 `projects/temp/previews/`）
- **查询参数**:
  - `width`（默认 1920）/ `height`（默认 1080）- 预览图尺寸
  - `forceRefresh`（默认 false）- 跳过缓存重新渲染
  - `plot`（默认 true）- 是否剧情模式：全局设置里选「剧情」为 `true`，选「人格故事」为 `false`。
    该值直接传给 `RenderOfImage.renderPre(record, plot, width, height)`，两种模式各存一份缓存
- **请求体**: `Record` JSON 对象
- **响应**: PNG 图片字节流

### 查询记录时长
- **URL**: `POST /records/duration`
- **说明**: 算出这条记录在成片里有多少帧，并返回构成。公式
  `时长 = max(文字, 音频, 动画) + 结尾停留帧数`（音频要探测文件、动画要读 clip 参数，前端算不出来）。
  预览的时间轴与导出用的是同一套计算，所以这里的数就是成片的帧数
- **请求体**:
```json
{
  "record": { ... },
  "plot": true,
  "stayFrames": 75
}
```
- **`stayFrames`**: **工程级**结尾停留帧数（「全局设置 → 结尾停留时长」），不传时用后端 config 的默认值。
  单条记录在「文本」页设了自己的 `record.stayFrames` 时**以记录为准**，
  优先级：`record.stayFrames` > 请求里的 `stayFrames` > `ProjectConfig.DEFAULT_STAY_FRAMES`
- **响应**:
```json
{
  "frames": 315,
  "audioFrames": 240,
  "textFrames": 180,
  "animationFrames": 315,
  "stayFrames": 150,
  "frameRate": 30
}
```
- **`stayFrames`（响应）**: 这条记录**实际生效**的停留帧数（记录自己的优先），前端时长条的「结尾停留」分项显示的就是它

### 生成视频
- **URL**: `POST /generate-video`
- **说明**: 根据记录列表异步生成视频，立即返回 `taskId`，进度用 `GET /generate-video/progress/{taskId}` 轮询
- **请求体**:
```json
{
  "records": [ ... ],
  "outputPath": "E:\\导出目录",
  "width": 1920,
  "height": 1080,
  "frameRate": 30,
  "layerTypes": ["FULL"],
  "keepTempFiles": false,
  "projectName": "我的项目",
  "plot": true,
  "stayFrames": 75
}
```
- **`outputPath`**: 导出目录（不是文件名），目录不存在时后端会创建
- **`layerTypes`**: 导出分层，取值 `FULL` / `UI_ONLY` / `BG_CHARACTERS` / `BACKGROUND_ONLY` / `CHARACTERS_ONLY`，
  分别追加后缀 `_full` / `_ui` / `_bg_characters` / `_bg` / `_characters`（透明层导出 `.mov`，其余 `.mp4`）
- **`projectName`**: 项目名称，作为导出视频文件名前缀（`项目名称_video_<时间戳><后缀>.mp4`）；
  名称里的非法文件名字符会被过滤，为空则不加前缀
- **`plot`**: 是否剧情模式（全局设置的「剧情类型」：剧情 `true` / 人格故事 `false`），
  默认 `true`；该值传给 `BatchVideoProcessor.processRecordList(...)` 影响画面样式
- **`stayFrames`**: **工程级**结尾停留帧数（「全局设置 → 结尾停留时长」），默认 75（帧）。
  单条记录自带 `record.stayFrames` 时以记录为准（优先级同上），并且它会进片段缓存指纹 ——
  只改某一条记录的停留时长再导出，只会重渲那一条的片段
- **响应**: 任务ID（`taskId`）

---

## 3. 角色 (Characters)

### 获取所有角色
- **URL**: `GET /characters`
- **说明**: 获取所有角色列表（包含立绘信息）
- **响应**: `List<MyCharacter>`

### 添加新角色
- **URL**: `POST /characters`
- **说明**: 创建新角色
- **请求体**: `MyCharacter` JSON 对象
- **响应**: `MyCharacter` - 创建后的角色

### 更新角色
- **URL**: `PUT /characters/{id}`
- **说明**: 更新指定ID的角色
- **路径参数**: `id` - 角色ID
- **请求体**: `MyCharacter` JSON 对象
- **响应**: `MyCharacter` - 更新后的角色
- **立绘顺序**: 响应里的 `portraits` 保持**请求体顺序**（也就是刚写入的 `display_order`），
  默认立绘可以在列表任意位置，**不再**被挪到第一位；`defaultPortrait` 标记按库里实际写入的结果回填
  （请求体一个标记都没带时也不会丢），前端因此可以只依赖 `defaultPortrait` 判断"谁是默认"。
  拖拽排序后前端会单独调用 [调整立绘顺序](#调整立绘顺序) 立即持久化。

### 删除角色
- **URL**: `DELETE /characters/{id}`
- **说明**: 删除指定ID的角色
- **路径参数**: `id` - 角色ID
- **查询参数**: `deleteFiles` (可选, 默认false) - 是否同时删除关联文件

### 导出角色
- **URL**: `POST /characters/export`
- **说明**: 把一个或多个角色打成 ZIP 导出（资源管理 → 角色 → 多选导出）
- **请求体**: 角色 ID 数组；传空数组或不传表示导出全部角色
```json
["char_1762360609515", "char_1762360609516"]
```
- **响应**: ZIP 文件（`characters.json` + 各角色的立绘原图与缩略图）

### 导入角色
- **URL**: `POST /characters/import`
- **说明**: 导入由「导出角色」生成的 ZIP
- **请求体**: `multipart/form-data`，字段名 `file`
- **响应**: `List<MyCharacter>` - 导入后的角色列表
- **说明**: ID 冲突的角色会被分配新 ID（导入是"新增"而不是覆盖已有角色）；包里找不到立绘文件时，
  对应立绘的图片路径会被清空，其余字段照常导入

---

## 4. 立绘 (Portraits)

### 添加立绘
- **URL**: `POST /characters/{characterId}/portraits`
- **说明**: 为指定角色添加立绘
- **路径参数**: `characterId` - 角色ID
- **请求体**: `Portrait` JSON 对象
- **响应**: `Portrait` - 创建后的立绘

### 更新立绘
- **URL**: `PUT /characters/{characterId}/portraits/{portraitId}`
- **说明**: 更新指定角色的立绘
- **路径参数**:
  - `characterId` - 角色ID
  - `portraitId` - 立绘ID
- **请求体**: `Portrait` JSON 对象
- **响应**: `Portrait` - 更新后的立绘

### 调整立绘顺序
- **URL**: `PUT /characters/{characterId}/portraits/order`
- **说明**: 保存立绘的显示顺序（资源管理 → 角色 → 立绘列表拖拽排序后立即调用）
- **路径参数**: `characterId` - 角色ID
- **请求体**: 立绘 ID 数组，顺序 = 从第一张到最后一张
```json
["portrait_1762360609515", "portrait_1762360609516", "portrait_1762360609517"]
```
- **行为**:
  - 更新 `character_portraits.display_order`，**不碰**已有的默认标记 / 立绘文件 / 名片缓存
  - 默认立绘可以位于任意位置：排序不会把它挪到第一，也不会清掉它的 `is_default`
  - 历史数据的默认标记不是"恰好一个"时（老库没有 / 旧 bug 多个），排序后保留显示顺序最靠前的那张为唯一默认，避免默认身份随顺序漂移
  - 刚上传、还没点「保存」写进 `portraits` 表的立绘ID会被跳过（下次保存角色时按同一份顺序写入），不报错
  - 重复ID只认第一次，空ID忽略；空数组 / 空请求体是安全的空操作

### 删除立绘
- **URL**: `DELETE /characters/{characterId}/portraits/{portraitId}`
- **说明**: 删除指定立绘
- **路径参数**:
  - `characterId` - 角色ID
  - `portraitId` - 立绘ID
- **查询参数**: `deleteFiles` (可选, 默认false) - 是否同时删除文件
- **关联关系**: 只删这一条 `character_portraits` 记录，其它立绘的默认标记不受影响；
  删掉的正是默认立绘时，会把剩下的显示顺序最靠前的一张（`display_order` 最小）提为默认，
  保证角色"至少有一张默认立绘"；这**不**意味着默认立绘必须排第一（它可以在任意位置）

### 设置默认立绘
- **URL**: `PUT /characters/{characterId}/portraits/{portraitId}/default`
- **说明**: 将指定立绘设为角色的默认立绘。
  立绘的**文件**在上传接口就已保存，但 portraits 表里的**记录**要等保存角色
  （`PUT /characters/{id}`）才写；所以这里允许带上立绘数据，库里查不到这条记录时
  先用它补写一条记录，再补关联、设默认（不带请求体时查不到仍然报"立绘不存在"）。
- **路径参数**:
  - `characterId` - 角色ID
  - `portraitId` - 立绘ID
- **请求体**: `Portrait` JSON 对象（可选，仅在库里还没有这条立绘记录时用于补写）

### 渲染立绘预览图
- **URL**: `POST /portraits/preview`
- **说明**: 按当前裁剪参数渲染「立绘在画面中的效果」——背景 + 立绘 + 边框 + 界面 UI，
  不渲染台词和角色名片。供「资源管理 → 角色 → 编辑立绘」里的「预览」按钮使用；
  渲染逻辑与视频静态帧一致（复用 `RenderOfImage.renderPreExceptDialogue`）。
- **请求体**: `multipart/form-data`
  - `file`（可选）- 新立绘原图；与 `imagePath` 二选一。新立绘还没上传时直接传文件，
    预览不会往 `assets/characters` 写任何文件（临时文件渲染完即删）
  - `imagePath`（可选）- 已有立绘的相对路径（如 `char_xxx/portrait_xxx.png`）
  - `faceX` / `faceY` / `length` - 当前裁剪框左上角与边长（原图像素）
  - `adjX` / `adjY` - 立绘手动偏移（设计画布像素）
  - `height` - 角色身高（cm），决定立绘纵向落点
  - `backgroundId`（可选）- 预览背景 ID；为空时取背景库第一张
  - `compare`（可选，**可重复**）- 对比角色，每个值形如 `立绘ID:水平偏移`：
    - `立绘ID` - `portraits` 表里的立绘 ID，后端据此读原图与裁剪参数（只认已保存的立绘）
    - `水平偏移` - 1080p 设计画布像素，负数在左、正数在右；超过 ±1920 会被夹回
    - 最多 4 个，多余的忽略；格式不对 / 立绘不存在 / 图片读不出来时返回 400 + 中文 `message`
    - 对比角色走与当前立绘相同的身高 + 裁剪框规则，画在当前立绘**下层**；
      前端目前发 1~2 个（右侧 +461、左侧 -461 这类偏移由「间距」换算而来）
- **响应**: PNG 图片字节流（1920×1080）

---

## 5. 背景 (Backgrounds)

### 获取所有背景
- **URL**: `GET /backgrounds`
- **说明**: 获取所有背景资源列表
- **响应**: `List<Background>`

### 获取单个背景
- **URL**: `GET /backgrounds/{id}`
- **说明**: 获取指定ID的背景信息
- **路径参数**: `id` - 背景UUID
- **响应**: `Background`

### 获取背景资源文件
- **URL**: `GET /backgrounds/{filename:.+}`
- **说明**: 获取背景图片文件
- **路径参数**: `filename` - 文件名
- **响应**: 图片二进制数据

### 获取背景缩略图
- **URL**: `GET /backgrounds/thumbnails/{filename:.+}`
- **说明**: 获取背景缩略图
- **路径参数**: `filename` - 文件名
- **响应**: 图片二进制数据

### 上传背景文件
- **URL**: `POST /backgrounds/upload`
- **说明**: 上传背景图片文件
- **请求体**: `multipart/form-data`
  - `file`: 图片文件
  - `name` (可选): 背景名称
  - `tags` (可选): 标签，逗号分隔
- **响应**: `Background` - 创建后的背景

### 添加背景
- **URL**: `POST /backgrounds`
- **说明**: 添加背景记录（不上传文件）
- **请求体**: `Background` JSON 对象
- **响应**: `Background`

### 更新背景
- **URL**: `PUT /backgrounds/{id}`
- **说明**: 更新背景信息
- **路径参数**: `id` - 背景UUID
- **请求体**: `Background` JSON 对象
- **响应**: `Background`

### 删除背景
- **URL**: `DELETE /backgrounds/{id}`
- **说明**: 删除背景
- **路径参数**: `id` - 背景UUID

### 上传背景缩略图
- **URL**: `POST /backgrounds/{id}/thumbnail`
- **说明**: 为指定背景上传缩略图
- **路径参数**: `id` - 背景UUID
- **请求体**: `multipart/form-data`，字段名 `file`
- **响应**: `Background`

### 导出背景
- **URL**: `POST /backgrounds/export`
- **说明**: 把一张或多张背景打成 ZIP 导出（资源管理 → 背景 → 多选导出）
- **请求体**: 背景 UUID 数组；传空数组或不传表示导出全部背景
```json
["3f0d7a3e-...", "9b1c2d4f-..."]
```
- **响应**: ZIP 文件（`backgrounds.json` + 每张背景的原图与缩略图，各占一个以 UUID 命名的目录）

### 导入背景
- **URL**: `POST /backgrounds/import`
- **说明**: 导入由「导出背景」生成的 ZIP
- **请求体**: `multipart/form-data`，字段名 `file`
- **响应**: `List<Background>` - 导入后的背景列表
- **说明**: UUID 冲突时分配新 UUID，图片以新文件名落盘到 `assets/backgrounds`（缩略图落在
  `assets/backgrounds/thumbnails`），因此不会覆盖已有背景

---

## 6. 音频 (Audios)

### 获取所有音频
- **URL**: `GET /audios`
- **说明**: 获取所有音频资源列表
- **响应**: `List<Audio>`

### 添加音频
- **URL**: `POST /audios`
- **说明**: 添加音频记录
- **请求体**: `Audio` JSON 对象
- **响应**: `Audio`

### 更新音频
- **URL**: `PUT /audios/{id}`
- **说明**: 更新音频信息
- **路径参数**: `id` - 音频UUID
- **请求体**: `Audio` JSON 对象
- **响应**: `Audio`

### 删除音频
- **URL**: `DELETE /audios/{id}`
- **说明**: 删除音频
- **路径参数**: `id` - 音频UUID

### 获取音频文件
- **URL**: `GET /audios/{id}/file`
- **说明**: 获取音频文件流
- **路径参数**: `id` - 音频UUID
- **响应**: 音频二进制数据

### 导出音频
- **URL**: `POST /audios/export`
- **说明**: 把一个或多个音频打成 ZIP 导出（资源管理 → 音效 → 多选导出）
- **请求体**: 音频 UUID 数组；传空数组或不传表示导出全部音频
```json
["audio_1762360609515", "audio_1762360609516"]
```
- **响应**: ZIP 文件（`audios.json` + 每个音频文件，各占一个以 UUID 命名的目录）

### 导入音频
- **URL**: `POST /audios/import`
- **说明**: 导入由「导出音频」生成的 ZIP
- **请求体**: `multipart/form-data`，字段名 `file`
- **响应**: `List<Audio>` - 导入后的音频列表
- **说明**: UUID 冲突时分配新 UUID，音频以新文件名落盘到 `assets/audios`

---

## 7. 角色名片 (Character Cards)

### 获取角色名片图片
- **URL**: `GET /character-card/{characterId}`
- **说明**: 获取角色的名片图片（动态生成，内存/磁盘缓存，参数没变时直接复用）
- **路径参数**: `characterId` - 角色ID
- **响应**: PNG 图片二进制数据（`Cache-Control: no-cache`）

### 用当前参数预览角色名片
- **URL**: `POST /character-card/preview`
- **说明**: 用请求体里的参数**即时渲染**一张名片图片，不读也不写名片缓存。
  供「资源管理 → 角色 → 名片预览」右上角的刷新按钮使用：改完名称/阵营/颜色不必先保存、
  也不必重启应用就能看到新名片。真正的保存仍走 `PUT /characters/{id}`（由它刷新缓存）。
- **请求体**:
```json
{
  "characterID": "char_1762360609515",
  "characterName": "测试角色",
  "faction": "边狱公司",
  "colorBg": "#4C361F",
  "colorText": "#FBDBB3",
  "height": 170
}
```
- **响应**: PNG 图片二进制数据（`Cache-Control: no-store`）
- **错误**:
  - `400` - 请求体为空或 `characterName` 为空
  - `500` - 渲染失败

---

## 8. 异步渲染任务 (Async Jobs)

### 获取任务状态
- **URL**: `GET /admin/async-jobs/status`
- **说明**: 获取异步渲染队列的整体状态
- **响应**:
```json
{
  "queued": 0,
  "inProgress": 0,
  "processedTotal": 0,
  "failedTotal": 0,
  "totalAttempts": 0,
  "failedCounts": {}
}
```

### 获取任务详情
- **URL**: `GET /admin/async-jobs/task/{id}`
- **说明**: 获取指定任务详情
- **路径参数**: `id` - 任务ID
- **响应**: `RenderJob`

### 获取失败任务
- **URL**: `GET /admin/async-jobs/failed`
- **说明**: 获取最近失败的任务列表
- **查询参数**: `limit` (可选, 默认50) - 返回数量
- **响应**: `List<RenderJob>`

---

## 9. 资源包 (Resource Bundle)

资源管理页面顶部的「全部资源导入 / 导出」走这里：一次把角色 + 背景 + 音频 + 序列帧动画打成一个 ZIP，
换机 / 备份时不用分四次导出。后端把四类资源各自按上面单类型包的结构放进四个顶级目录，
因此两类包可以互相兼容（单一类型的资源包也能直接传给「导入全部资源」）。

### 导出全部资源
- **URL**: `POST /resources/export`
- **说明**: 导出角色 + 背景 + 音频 + 序列帧动画
- **请求体**: 无
- **响应**: ZIP 文件（结构见下）

### 导入全部资源
- **URL**: `POST /resources/import`
- **说明**: 导入「导出全部资源」生成的 ZIP；也接受角色 / 背景 / 音频 / 序列帧动画的单一类型资源包
- **请求体**: `multipart/form-data`，字段名 `file`
- **响应**: 各类型实际导入的数量 + 非致命警告
```json
{
  "characters": 2,
  "backgrounds": 5,
  "audios": 3,
  "animationClips": 4,
  "warnings": ["动画「坏的.lcaf」导入失败：压缩包里没有找到图片"]
}
```
- **说明**:
  - 包内格式版本高于当前程序支持的版本时返回 `400`，提示先升级程序（当前 `formatVersion = 2`，
    v2 指的是「包里多了 `animation-clips/`」）
  - 所有资源都按"新增"处理：ID 冲突时分配新 ID，不会覆盖本机已有资源
  - `warnings` 里的条目不阻断整个导入（例如包里某一套动画坏了）：其它资源照常进来
  - 单个文件上限 4GB（`spring.servlet.multipart.max-file-size`），足够装下整库素材

### 资源包结构
```
resources_<时间戳>.zip
├─ manifest.json              格式版本（formatVersion）+ 导出时间 + 应用名
├─ characters/
│  ├─ characters.json         角色元数据
│  └─ <角色目录>/             立绘原图与 thumbnails/ 缩略图
├─ backgrounds/
│  ├─ backgrounds.json        背景元数据
│  └─ <背景UUID>/             原图与 thumbnails/ 缩略图
├─ audios/
│  ├─ audios.json             音频元数据
│  └─ <音频UUID>/             音频文件
└─ animation-clips/
   ├─ animation-clips.json    说明用清单（id / name / file / frameCount）
   └─ <动画名>.lcaf           一套动画一个文件（结构与「导出动画文件」完全一致）
```
- 动画为什么是 `.lcaf` 而不是"清单 + 素材文件"：它**没有数据库**，素材目录
  （`clip.json` + `frames/`）压缩成 zip 就是 `.lcaf`，也就是它自己的交换格式。
  导入时原样交给与"手动导入 .lcaf"同一条链路，每帧时长 / 播放参数 / 缩略图摆放都会还原。
- 包内两套动画重名时自动加 `_2`、`_3`，不会互相覆盖。

---

## 10. 情绪动画素材 (Animation Clips)

情绪动画（序列帧）的素材库。一套素材 = 磁盘上 `{dataRoot}/assets/animation-clips/<id>/`
下的 `clip.json` + `frames/0001.png …`，**可跨记录复用**（多条记录的立绘都能引用同一个 id）。

记录里只存**引用 + 时序快照**（`CharacterVisual.emotionAnim`），帧图按 id 从这里取；
素材被删除时渲染只是"不画"，不会让工程打不开。

### 列出全部素材
- **URL**: `GET /animation-clips`
- **响应**: 素材数组（按创建时间倒序）
```json
[
  {
    "id": "flow_a1b2c3d4",
    "name": "花开",
    "canvasWidth": 600,
    "canvasHeight": 600,
    "fps": 30,
    "frameCount": 3,
    "totalFrames": 6,
    "frameHolds": [3, 1, 2],
    "createdAt": 1731000000000,
    "frameBaseUrl": "/assets/animation-clips/flow_a1b2c3d4/frames/",
    "coverUrl": "/assets/animation-clips/flow_a1b2c3d4/frames/0001.png",
    "framesOnDisk": 3,
    "missingFrames": false
  }
]
```
- `frameCount` 是**图有几张**，`totalFrames` 是**一轮播完多少帧**（Σ `frameHolds`）
- `framesOnDisk` 是磁盘上真实存在的张数；`missingFrames: true` 表示素材被人删了一部分

### 获取单个素材
- **URL**: `GET /animation-clips/{id}`
- **响应**: 同上单个对象；不存在返回 `404`

### 从图片序列导入
- **URL**: `POST /animation-clips/import`
- **请求**: `multipart/form-data`
  - `files`：图片（字段名可重复，PNG/JPG 等；顺序由后端按**文件名自然排序**决定）
  - `name`：（可选）素材名；不传则从文件名推导
  - `inferHolds`：（可选，缺省 `true`）是否**按文件名编号自动推算每帧持续帧数**
  - `maxGapFrames`：（可选，缺省 `60`）单张时长上限（帧），超过会被截断并提示
- **响应**:
```json
{ "asset": { "...": "同上" }, "warnings": ["各帧尺寸不一致，已统一居中贴到 1920×1080 的透明画布上"] }
```
- **约束**: 帧数 ≤ 240、单边 ≤ 2048、总时长（Σ `frameHolds`）≤ 900 帧；不满足返回 `400` 并给出中文原因
- 帧图一律**重编码成 PNG** 并居中贴到公共画布；导入要么整套成功，要么什么也不留下（临时目录 + 原子改名）

#### 按文件名编号推算时长（`inferHolds`）
同一批文件名共享相同的前后缀模板（只编号不同）、编号可解析为整数且**严格递增**时启用：

```
xxx_1.png  时长 = 2-1 = 1
xxx_2.png  时长 = 3-2 = 1
xxx_3.png  时长 = 7-3 = 4
xxx_7.png  时长 = 9-7 = 2
xxx_9.png  时长 = 默认（1 帧，最后一张没有后继编号）
```

| 情况 | 行为 | 是否给 warning |
|---|---|---|
| 正常推算 | 用差值；最后一张用默认 1 帧 | ✅ 说明"已按编号推算 + 最后一张按默认" |
| 没有编号 / 单张图 | 不推算，每张 1 帧 | ❌（正常情况，不打扰） |
| 重复编号 / 编号逆序 | 不推算，每张 1 帧 | ✅ |
| 前缀不一致（不属于同一序列） | 不推算，每张 1 帧 | ✅ |
| 差值 > `maxGapFrames` | 截断到上限 | ✅ |
| 推算总时长 > 900 帧 | 整体回落每张 1 帧 | ✅ |

> 任何异常都**不会阻断导入**，最坏结果就是回到"每张 1 帧"。
> 推算值落在 `frameHolds` 里，导入后仍可用 `PUT /animation-clips/{id}` 逐张改。

### 从压缩包导入
- **URL**: `POST /animation-clips/import-zip`
- **请求**: `multipart/form-data`，字段 `file`（`.lcaf` 或 zip），可选 `name` / `inferHolds` / `maxGapFrames`
- **说明**: 包里有 `clip.json` 时，其中的 `frameHolds` / `name` 会被还原（导出再导入完全等价），
  **不再按文件名推算**；包里没带时序（普通图片序列 zip）时才按上面的规则推算
- **包里装的东西自动判断**（`.lcaf` 本身就是 zip，光看扩展名分不出来）：
  - 包里**没有** `.lcaf` 条目 → 当成"一套图片序列 / 一套动画"，回包见下（`assets` 只有一个元素）
  - 包里有 `.lcaf` 条目（别人把几套动画打进一个 zip 再发出来，即**整包**）→ 逐套导入，
    顺序沿用 zip 里的顺序；坏掉的那几套只记进 `failures`，不影响其它
- **响应**:
```json
{
  "asset":  { "id": "flow_b2c3", "name": "惊讶", "...": "最后导入的那套；一套都没进来时为 null" },
  "assets": [ { "id": "flow_a1b2", "name": "开心" }, { "id": "flow_b2c3", "name": "惊讶" } ],
  "count": 2,
  "warnings": ["包里还有角色 / 背景 / 音频，本次只导入了动画；要一次迁移整库请用页面顶部的「导入全部资源」"],
  "failures": ["动画「坏的.lcaf」导入失败：压缩包里没有找到图片"]
}
```
- `asset` 是**最后导入的那套**（老前端只认这个字段，界面默认选中它），`assets` 是本次进来的全部
- `warnings` 里除了整包层面的提示（忽略的图片、还有其它资源），每套自己的提示会带上名字前缀，如
  `「尺寸不一」各帧尺寸不一致，已统一居中贴到 80×50 的透明画布上`
- 一个整包最多 200 套；每套仍然受帧数 ≤ 240 / 单边 ≤ 2048 / 总时长 ≤ 900 帧的约束
- **条目名编码容错**：包内文件名按 UTF-8 → GBK → Cp437 依次尝试解码（中文 Windows 的
  「压缩到 zip」写的是 GBK 且不带 UTF-8 标记）。素材名不取自文件名，所以即便名字只能兜底解码，
  导进来的那几套名字仍然是对的（来自各自的 `clip.json`）

### 改名 / 改每帧持续帧数 / 改播放参数与代表帧摆放
- **URL**: `PUT /animation-clips/{id}`
- **请求体**（只传要改的字段，未出现的保持原样）:
```json
{
  "name": "花开-长版",
  "frameHolds": [5, 1, 2],
  "loop": "hold",
  "iterations": 0,
  "startFrame": 0,
  "fadeInFrames": 3,
  "fadeOutFrames": 0,
  "opacity": 0.9,
  "poster": { "frame": 1, "offsetX": 0.2, "offsetY": -0.3, "scale": 0.5 }
}
```
- **响应**: 更新后的素材对象
- **`poster` 的单位**: `offsetX` / `offsetY` 是**相对头部区域**的偏移，单位 = 头部长度
  （`1.0` = 一个头宽；`-0.3` = 脸框中心往上 0.3 个头宽），`scale` 是缩放倍率（1 = 素材原始像素）。
  头部方框跨角色恒为 `183 × 用户缩放` 场景像素，所以同一份配置换任何角色都落在相同的相对位置。
  序号/偏移/缩放都会被服务端夹到合法范围。
- **说明**: `frameHolds` 的个数必须等于帧数，否则 `400`；这些配置的**编辑入口在
  「资源管理 → 序列帧动画」**（剧情编辑页只选素材、不编辑）。改名/改配置**不会**同步到已引用它的记录
  （记录存的是内联快照，改素材不该让老工程画面变样），需要同步由用户在立绘面板上点「从素材同步」

### 删除素材
- **URL**: `DELETE /animation-clips/{id}`
- **响应**: `{ "success": true }`
- **说明**: 删整个目录。**不动任何记录**：引用它的立绘下次渲染时找不到帧就不画，工程文件不会因此打不开

### 导出动画文件
- **URL**: `POST /animation-clips/{id}/export`
- **请求体**:
```json
{ "targetPath": "D:/share/花开.lcaf" }
```
- **响应**: `{ "success": true, "filePath": "...", "frameCount": 3, "bytes": 164459 }`
- **说明**: 由**后端直接写盘**（与视频导出同一模式，不把几十 MB 字节流搬过 IPC）；
  前端只负责先弹系统保存框拿到路径。目标目录不存在返回 `400`

### 批量导出动画文件
- **URL**: `POST /animation-clips/export-batch`
- **请求体**:
```json
{ "ids": ["flow_a1b2c3d4", "rain_e5f6a7b8"], "targetDir": "D:/share/anim" }
```
- **响应**:
```json
{
  "count": 2,
  "targetDir": "D:/share/anim",
  "files": [
    { "id": "flow_a1b2c3d4", "name": "花开", "filePath": "D:/share/anim/花开.lcaf",
      "frameCount": 3, "bytes": 164459 }
  ],
  "failures": [
    { "id": "rain_e5f6a7b8", "name": "雨滴", "message": "这个素材没有任何帧图，无法导出" }
  ]
}
```
- **说明**:
  - 前端只弹**一次**目录选择框（批量场景下逐套弹"存到哪个文件"没法用），写盘仍在后端
  - 一个目录里两套动画重名时第二套写 `<名字>_2.lcaf`，不会互相覆盖
  - 单套失败**不打断整批**：成功的照常落盘，失败的逐条进 `failures`
  - 目录不存在 / 没选动画 → `400`，并在消息里说明原因

### 动画文件结构（`.lcaf`）
```
花开.lcaf                 (本质是 zip，可以直接用资源管理器打开)
├─ clip.json              元数据：name / canvasWidth / canvasHeight / frameHolds / fps
└─ frames/
   ├─ 0001.png            第 0 张（文件名从 1 开始补零到 4 位）
   └─ 0002.png
```

### 取帧图
- **URL**: `GET /assets/animation-clips/{id}/frames/{n}.png`
- **说明**: 走已有的 `/assets/**` 静态映射，无需新代码；`n` 从 `0001` 开始，缓存 1 小时。
  重新导入会生成**新 id**，因此不会出现"编辑器还在播上一版帧图"

---

## 通用响应格式

### 成功响应
直接返回对应类型的数据对象或列表。

### 错误响应
当发生错误时，后端可能返回：
- HTTP 404: 资源不存在
- HTTP 500: 服务器内部错误，返回错误信息字符串

---

## CORS 配置

后端已配置 CORS，允许以下来源访问：
- `http://localhost:3000`
- `http://127.0.0.1:3000`

---

*文档版本: 2026-06-05*
*维护者: qbbb718*
