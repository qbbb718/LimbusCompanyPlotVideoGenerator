-- 角色表
CREATE TABLE IF NOT EXISTS characters (
    character_id TEXT PRIMARY KEY NOT NULL,
    character_name TEXT NOT NULL,
    height INTEGER DEFAULT 170,
    color_bg TEXT DEFAULT '076,054,031',        -- 直接设置颜色字符串默认值
    color_text TEXT DEFAULT '251,219,179',    -- 直接设置颜色字符串默认值
    faction TEXT DEFAULT '无阵营',
    character_card_image_path TEXT,    -- 角色名片图片路径
    folder_name TEXT,                   -- 角色对应的拼音子目录名
    -- 角色标签：JSON 字符串数组（如 ["主角","N公司"]），由 TagUtils 读写。
    -- 必须是可空列：老库靠 DatabaseInitializer 的 ALTER TABLE 补上，历史数据为空
    tags TEXT
);

-- 立绘表
CREATE TABLE IF NOT EXISTS portraits (
    portrait_id TEXT PRIMARY KEY NOT NULL,
    character_id TEXT NOT NULL, -- 所属角色ID
    image_path TEXT NOT NULL,
    port_name TEXT,
    emotion TEXT,
    face_x INTEGER DEFAULT 0,
    face_y INTEGER DEFAULT 0,
    length INTEGER DEFAULT 100,
    adj_x INTEGER DEFAULT 0,
    adj_y INTEGER DEFAULT 0,
    dim BOOLEAN DEFAULT 1,
    thumbnail_path TEXT
    -- 暂时移除外键约束: FOREIGN KEY (character_id) REFERENCES characters (character_id) ON DELETE CASCADE
);

-- 角色-立绘关联表（多对多关系）
CREATE TABLE IF NOT EXISTS character_portraits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    character_id TEXT NOT NULL,
    portrait_id TEXT NOT NULL,
    is_default BOOLEAN DEFAULT 0, -- 标记是否为默认立绘
    display_order INTEGER DEFAULT 0, -- 显示顺序
    created_time DATETIME DEFAULT CURRENT_TIMESTAMP,

    -- 复合主键确保唯一性
    UNIQUE(character_id, portrait_id)
);

-- 背景表：存储背景资源元数据（文件路径、显示名等）
-- 注意：新库必须带上 thumbnail_path。DatabaseInitializer 只在"表已存在"时才补这一列，
-- 全新安装走的是本脚本建表；少了这一列，第一次启动就有背景相关 SQL 报
-- "table backgrounds has no column named thumbnail_path"（保存背景、导入背景都会失败），
-- 要等到第二次启动才自愈。字段与 initial_schema.sql / BackgroundDAO 保持一致。
CREATE TABLE IF NOT EXISTS backgrounds (
    background_id TEXT PRIMARY KEY NOT NULL,
    image_path TEXT NOT NULL,
    display_name TEXT,
    source TEXT,
    thumbnail_path TEXT,
    created_time DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 背景标签表（可选）：用于将tag附加到背景
CREATE TABLE IF NOT EXISTS background_tags (
    tag_id INTEGER PRIMARY KEY AUTOINCREMENT,
    tag_name TEXT UNIQUE NOT NULL
);

-- 背景-标签关联表（多对多）
CREATE TABLE IF NOT EXISTS background_tag_map (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    background_id TEXT NOT NULL,
    tag_id INTEGER NOT NULL,
    created_time DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (background_id) REFERENCES backgrounds(background_id) ON DELETE CASCADE,
    FOREIGN KEY (tag_id) REFERENCES background_tags(tag_id) ON DELETE CASCADE,
    UNIQUE(background_id, tag_id)
);

-- 音频表：存储音频资源元数据
-- 与前端/DAO保持一致，使用 uuid/name/path/type/tags 字段
CREATE TABLE IF NOT EXISTS audios (
    uuid TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    path TEXT NOT NULL,
    type TEXT,
    tags TEXT,
    created_time DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 记录表：存储视频记录
CREATE TABLE IF NOT EXISTS records (
    record_id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    created_time DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_time DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 记录-角色关联表
CREATE TABLE IF NOT EXISTS record_characters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    record_id TEXT NOT NULL,
    character_id TEXT NOT NULL,
    display_order INTEGER DEFAULT 0,
    FOREIGN KEY (record_id) REFERENCES records(record_id) ON DELETE CASCADE,
    FOREIGN KEY (character_id) REFERENCES characters(character_id) ON DELETE CASCADE,
    UNIQUE(record_id, character_id)
);

-- 创建索引提高查询性能
CREATE INDEX IF NOT EXISTS idx_portraits_character ON portraits(character_id);
CREATE INDEX IF NOT EXISTS idx_portraits_emotion ON portraits(emotion);
CREATE INDEX IF NOT EXISTS idx_char_portrait_char ON character_portraits(character_id);
CREATE INDEX IF NOT EXISTS idx_char_portrait_port ON character_portraits(portrait_id);
CREATE INDEX IF NOT EXISTS idx_background_tag_map_bg ON background_tag_map(background_id);
CREATE INDEX IF NOT EXISTS idx_background_tag_map_tag ON background_tag_map(tag_id);
CREATE INDEX IF NOT EXISTS idx_record_characters_record ON record_characters(record_id);
CREATE INDEX IF NOT EXISTS idx_record_characters_character ON record_characters(character_id);

-- 应用设置表（key-value 存储，如输出路径等持久化配置）
CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT,
    updated_time DATETIME DEFAULT CURRENT_TIMESTAMP
);