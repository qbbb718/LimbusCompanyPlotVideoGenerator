package com.lbc_plot.resource.controller;

import java.util.List;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;
import java.util.logging.Logger;
import java.awt.Color;
import java.io.File;
import java.nio.file.Path;
import org.jdbi.v3.core.mapper.RowMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import com.lbc_plot.resource.character.CharacterCardImageCache;
import com.lbc_plot.common.util.TagUtils;
import com.lbc_plot.resource.dao.CharacterDAO;
import com.lbc_plot.resource.dao.CharacterMapper;
import com.lbc_plot.resource.dao.MyCharacterMapper;
import com.lbc_plot.resource.dao.PortraitDAO;
import com.lbc_plot.resource.model.MyCharacter;
import com.lbc_plot.resource.model.Portrait;
import com.lbc_plot.resource.service.CharacterFolderService;
import com.lbc_plot.resource.service.ResourceTransferService;
import com.lbc_plot.config.ProjectConfig;
import org.jdbi.v3.core.Jdbi;

/**
 * 角色API控制器
 */
@RestController
@RequestMapping("/api")
public class CharacterController {

    private static final Logger logger = Logger.getLogger(CharacterController.class.getName());

    @Autowired
    private Jdbi jdbi;

    @Autowired
    private ResourceTransferService resourceTransferService;

    @Autowired
    private CharacterFolderService characterFolderService;

    @Autowired
    private com.lbc_plot.resource.character.CharacterCardImageCache characterCardImageCache;

    /**
     * 获取所有角色
     */
    @GetMapping("/characters")
    public List<MyCharacter> getCharacters() {
        logger.info("获取所有角色");
        try {
            List<MyCharacter> characters = loadCharactersWithPortraits();

            logger.info("成功获取 " + characters.size() + " 个角色");

            // 记录每个角色的名片图片路径
            for (MyCharacter character : characters) {
                logger.info("角色 " + character.getCharacterName() + " (ID: " + character.getCharacterID() +
                        ") 的名片图片路径: " + character.getCharacterCardImagePath());
            }

            return characters;
        } catch (Exception e) {
            logger.severe("获取角色失败: " + e.getMessage());
            e.printStackTrace();
            return new ArrayList<>();
        }
    }

    /**
     * 一次连接、两次查询加载"全部角色 + 全部立绘"。
     *
     * <p>旧实现用 {@link CharacterMapper} 逐行映射，而它在 {@code map()} 里又对每个角色
     * 调一次 {@code jdbi.withExtension(PortraitDAO...)}。本项目的 DataSource 是
     * {@code DriverManagerDataSource}（没有连接池），每次 {@code withExtension} 都会
     * <b>新开一条 SQLite 连接</b>，于是角色数 N 就多 N 次建连。运行日志里
     * {@code GET /api/characters} 对 2 个角色稳定耗时 3~4 秒（20/20 次全部如此），
     * 这就是典型的 N+1（N+1 次建连）。
     *
     * <p>现在固定两条 SQL、共用同一条连接：先查角色，再一次性查出所有立绘并按
     * characterId 分组挂回去。立绘顺序按 {@code character_portraits.display_order}
     * （默认立绘不再强制置顶），与 {@code PortraitDAO.findByCharacterId} 保持一致，
     * 前端拖拽好的顺序重新打开页面后不变。
     */
    private List<MyCharacter> loadCharactersWithPortraits() {
        return jdbi.withHandle(handle -> {
            RowMapper<MyCharacter> characterMapper = (rs, ctx) -> {
                MyCharacter character = new MyCharacterMapper().map(rs, ctx);
                // folder_name 是后加的列，老库在迁移完成前可能没有它；读不到就留空
                try {
                    character.setFolderName(rs.getString("folder_name"));
                } catch (Exception ignored) {
                    // 列不存在：不阻塞角色列表
                }
                return character;
            };

            List<MyCharacter> characters = handle
                    .createQuery("SELECT * FROM characters ORDER BY character_name")
                    .map(characterMapper)
                    .list();
            if (characters.isEmpty()) {
                return characters;
            }

            // 一次查出所有立绘（含 is_default 标记），按 characterId 分组。
            // 排序规则来自 PortraitDAO（display_order，默认立绘不再置顶），
            // 与 GET 之后的 findByCharacterId 完全一致，避免两处 SQL 漂移。
            Map<String, List<Portrait>> portraitsByCharacter = new HashMap<>();
            handle.attach(PortraitDAO.class)
                    .findAllWithDefaultFlags()
                    .forEach(portrait -> portraitsByCharacter
                            .computeIfAbsent(portrait.getCharacterID(), key -> new ArrayList<>())
                            .add(portrait));

            for (MyCharacter character : characters) {
                character.setPortraits(portraitsByCharacter.getOrDefault(
                        character.getCharacterID(), new ArrayList<>()));
            }
            return characters;
        });
    }

    /**
     * @function 保存后把数据库里实际写入的标签回填到响应对象
     *
     * <p>为什么不能直接相信请求体：{@code UPDATE} 语句曾经漏掉 {@code tags} 列，
     * 事务照样提交成功、接口照样返回角色对象，前端把"保存成功"一处理，
     * 刷新页面标签就没了。这里在事务结束后额外查一次 {@code characters.tags}：
     * <ul>
     *   <li>响应里的标签就是库里的值，界面显示的永远等于实际落库结果；</li>
     *   <li>两者不一致（比如列缺失 / SQL 漏写）时打 warning，日志能直接定位丢在哪一步。</li>
     * </ul>
     * 查询本身失败只记 warning 不抛异常：角色本体已经保存成功，
     * 不能因为一次校验查询把"保存成功"变成用户看到的报错。
     *
     * @param character 刚保存的角色（会被回填 {@code tags}）
     * @param action    动作名（"新增" / "更新"），只用于日志
     */
    private void applyPersistedTags(MyCharacter character, String action) {
        if (character == null || character.getCharacterID() == null
                || character.getCharacterID().isEmpty()) {
            return;
        }
        String characterId = character.getCharacterID();
        try {
            String tagsJson = jdbi.withExtension(CharacterDAO.class,
                    dao -> dao.findTagsJson(characterId));
            if (tagsJson == null) {
                logger.warning(action + "角色后未能读到标签列（角色ID: " + characterId
                        + "），数据库可能缺少 characters.tags 列，请检查启动日志");
                return;
            }

            List<String> persisted = TagUtils.fromJson(tagsJson);
            List<String> requested = character.getTags() == null
                    ? new ArrayList<>()
                    : character.getTags();
            if (!persisted.equals(requested)) {
                logger.warning(action + "角色标签与数据库不一致，以数据库为准。角色ID: " + characterId
                        + "，请求: " + requested + "，数据库: " + persisted);
            } else {
                logger.info(action + "角色标签落库校验通过: " + persisted);
            }
            // 无论是否一致都回填数据库里的值：响应 = 界面看到的 = 库里存的
            character.setTags(persisted);
        } catch (Exception e) {
            logger.warning(action + "角色后校验标签失败（不影响角色保存）: " + e.getMessage());
        }
    }

    /**
     * 为角色登记名片图片路径，并把"真正画名片"排进后台队列（<b>立即返回</b>）。
     *
     * <p>保存角色接口以前在这里同步调用 {@code getCharacterCardImage()} 渲染名片
     * （一次约 1s），接口响应时间全被渲染时长决定。现在只做两件很快的事：
     * 写一行 {@code character_card_image_path}、作废旧缓存并排一个后台任务；
     * 前端随后请求 {@code /api/character-card/{id}} 时会拿到后台画好的图。
     *
     * @param character 刚保存的角色
     */
    private void markCardImagePath(MyCharacter character) {
        if (character == null || character.getCharacterID() == null
                || character.getCharacterID().isEmpty()) {
            return;
        }
        String characterId = character.getCharacterID();
        String cardImagePath = "/api/character-card/" + characterId;
        character.setCharacterCardImagePath(cardImagePath);

        try {
            jdbi.useExtension(CharacterDAO.class,
                    dao -> dao.updateCardImagePath(characterId, cardImagePath));
        } catch (Exception e) {
            // 路径只是给前端一个地址，写失败不影响名片生成（接口仍会按 ID 返回图片）
            logger.warning("保存名片图片路径失败（不影响名片生成）: " + e.getMessage());
        }

        try {
            characterCardImageCache.requestRefresh(character);
        } catch (Exception e) {
            logger.warning("排队生成名片图片失败（不影响角色保存）: " + e.getMessage());
        }
    }

    /**
     * 添加新角色
     */
    @PostMapping("/characters")
    public MyCharacter addCharacter(@RequestBody MyCharacter character) {
        try {
            logger.info("添加新角色: " + character.getCharacterName());

            // 确保角色ID存在
            if (character.getCharacterID() == null || character.getCharacterID().isEmpty()) {
                character.setNewCharacterID();
                logger.info("生成新角色ID: " + character.getCharacterID());
            }

            // 确保颜色值不为空
            if (character.getColorBg() == null) {
                character.setColorBg(ProjectConfig.DEFAULT_BG_COLOR);
                logger.info("设置默认背景颜色");
            }
            if (character.getColorText() == null) {
                character.setColorText(ProjectConfig.DEFAULT_TEXT_COLOR);
                logger.info("设置默认文字颜色");
            }

            // 确保阵营不为空
            if (character.getFaction() == null || character.getFaction().trim().isEmpty()) {
                character.setFaction("未设定");
                logger.info("设置默认阵营");
            }

            // 确保集合不为空
            if (character.getPortraits() == null) {
                character.setPortraits(new ArrayList<>());
            }
            // 标签：去空白 + 忽略大小写去重后再落库，保证"界面显示的就是数据库里的"
            character.setTags(TagUtils.normalize(character.getTags()));

            // 使用事务保存角色
            jdbi.inTransaction(handle -> {
                CharacterDAO dao = handle.attach(CharacterDAO.class);
                dao.addCharacter(character);
                return null;
            });

            // 落库校验：把数据库里实际写进去的标签读回来作为响应。
            // 只靠"事务没抛异常"不够 —— SQL 里漏列 / 老库缺列都可能让保存"成功"但标签没写。
            applyPersistedTags(character, "新增");

            // 创建角色目录（目录名=characterId，唯一且不可变）
            try {
                String folderName = characterFolderService.resolveOrCreateFolder(
                        character.getCharacterID());
                character.setFolderName(folderName);
                logger.info("角色目录: " + folderName);
            } catch (Exception e) {
                logger.warning("创建角色目录失败（不影响角色创建）: " + e.getMessage());
            }

            // 名片图片：只登记路径 + 排后台生成，绝不在请求线程里渲染。
            // 以前这里是 getCharacterCardImage() 同步渲染（约 1s），保存角色的接口要等
            // 名片画完才返回，前端「保存」按钮长时间无响应，容易被当成卡死。
            markCardImagePath(character);
            logger.info("成功添加角色: " + character.getCharacterName());
            return character;
        } catch (Exception e) {
            logger.severe("添加角色失败: " + e.getMessage());
            e.printStackTrace();
            throw new RuntimeException("添加角色失败: " + e.getMessage());
        }
    }

    /**
     * 更新角色
     */
    @PutMapping("/characters/{id}")
    public MyCharacter updateCharacter(@PathVariable String id, @RequestBody MyCharacter character) {
        try {
            logger.info("开始更新角色，ID: " + id);

            logger.info("角色名称: " + character.getCharacterName());
            logger.info("角色阵营: " + character.getFaction());
            logger.info("角色身高: " + character.getHeight());

            // 检查颜色值
            try {
                // 直接获取颜色对象
                Color colorBg = character.getColorBg();
                Color colorText = character.getColorText();

                // 如果颜色为空，设置默认值
                if (colorBg == null) {
                    logger.warning("背景颜色为空，使用默认值");
                    character.setColorBg(ProjectConfig.DEFAULT_BG_COLOR);
                } else {
                    // 记录颜色的RGB值
                    logger.info("背景颜色 - R:" + colorBg.getRed() +
                            ", G:" + colorBg.getGreen() +
                            ", B:" + colorBg.getBlue() +
                            ", A:" + colorBg.getAlpha());
                }

                if (colorText == null) {
                    logger.warning("文字颜色为空，使用默认值");
                    character.setColorText(ProjectConfig.DEFAULT_TEXT_COLOR);
                } else {
                    // 记录颜色的RGB值
                    logger.info("文字颜色 - R:" + colorText.getRed() +
                            ", G:" + colorText.getGreen() +
                            ", B:" + colorText.getBlue() +
                            ", A:" + colorText.getAlpha());
                }
            } catch (Exception e) {
                logger.warning("颜色处理异常: " + e.getMessage());
                // 设置默认颜色
                character.setColorBg(ProjectConfig.DEFAULT_BG_COLOR);
                character.setColorText(ProjectConfig.DEFAULT_TEXT_COLOR);
            }

            // 确保阵营不为空
            if (character.getFaction() == null || character.getFaction().trim().isEmpty()) {
                character.setFaction("未设定");
                logger.info("设置默认阵营");
            }

            // 确保集合不为空
            if (character.getPortraits() == null) {
                character.setPortraits(new ArrayList<>());
            }
            // 标签：去空白 + 忽略大小写去重后再落库。
            // 前端可能在请求里带空串 / 全角空格 / 重复标签，这些都不该进数据库。
            character.setTags(TagUtils.normalize(character.getTags()));

            logger.info("最终背景颜色: " + character.getColorBg());
            logger.info("最终文字颜色: " + character.getColorText());
            logger.info("角色标签: " + (character.getTags() != null ? String.join(", ", character.getTags()) : "无"));
            logger.info("立绘数量: " + (character.getPortraits() != null ? character.getPortraits().size() : 0));

            character.setCharacterID(id);

            logger.info("准备执行数据库更新操作");

            // 使用事务更新角色和立绘
            jdbi.inTransaction(handle -> {
                CharacterDAO characterDao = handle.attach(CharacterDAO.class);
                PortraitDAO portraitDao = handle.attach(PortraitDAO.class);

                // 更新角色基本信息
                boolean updated = characterDao.update(character);
                if (!updated) {
                    // 如果更新失败，可能是角色不存在，尝试添加
                    logger.warning("角色更新失败，可能是角色不存在，尝试添加新角色");
                    characterDao.addCharacter(character);
                }

                // 更新立绘信息
                if (character.getPortraits() != null && !character.getPortraits().isEmpty()) {
                    // 重建关联关系前先记下当前的默认立绘。
                    // deleteCharacterPortraits 会连默认标记一起删掉，若不留存快照，
                    // 后面 saveCharacterPortraits 只能退回"列表第一个是默认"，
                    // 用户的默认立绘选择就被重置了。
                    String preservedDefaultPortraitId = portraitDao.findDefaultPortraitId(id);

                    // 先删除旧的关联关系
                    portraitDao.deleteCharacterPortraits(id);

                    // 更新或添加每个立绘
                    for (Portrait portrait : character.getPortraits()) {
                        if (portrait.getPortraitID() == null || portrait.getPortraitID().isEmpty()) {
                            // 如果是新立绘，生成ID
                            portrait.setNewPortraitID();
                        }

                        // 确保立绘属于当前角色
                        portrait.setCharacterID(id);

                        // 检查立绘是否已存在
                        if (portraitDao.existsById(portrait.getPortraitID())) {
                            // 更新现有立绘
                            portraitDao.update(portrait);
                        } else {
                            // 添加新立绘
                            portraitDao.save(portrait);
                            // 添加立绘不需要清除名片缓存，只有修改名片相关属性时才需要
                        }
                    }

                    // 保存新的关联关系（保留原有默认立绘，入参带标记时以入参为准）
                    portraitDao.saveCharacterPortraits(id, character.getPortraits(), preservedDefaultPortraitId);

                    // 返回给前端的立绘顺序就是请求体里的顺序（= 刚写入的 display_order），
                    // defaultPortrait 按库里实际写进去的结果回填。
                    // 注意：**不再**把默认立绘挪到第一位 —— 默认立绘可以在列表任意位置，
                    // 否则用户拖拽排好的顺序一保存就会被改回去。
                    String savedDefaultPortraitId = portraitDao.findDefaultPortraitId(id);
                    applyDefaultPortraitFlags(character.getPortraits(), savedDefaultPortraitId);
                }

                return null;
            });

            logger.info("数据库更新操作完成");

            // 落库校验：用数据库里的实际值回填响应，前端据此更新本地列表，
            // 避免"保存成功但界面/刷新后仍是旧标签"。
            applyPersistedTags(character, "更新");

            // 角色ID不变，目录名（=characterId）不变，无需重命名目录

            // 名片：作废旧图 + 排后台重新生成，接口立即返回。
            // 以前这里先 clearCache() 再 getCharacterCardImage() 同步渲染（约 1s），
            // 保存接口的响应时间被名片渲染时长直接绑架。
            markCardImagePath(character);

            logger.info("成功更新角色: " + character.getCharacterName());
            return character;
        } catch (Exception e) {
            logger.severe("更新角色失败，详细信息:");
            logger.severe("- 异常类型: " + e.getClass().getName());
            logger.severe("- 异常消息: " + e.getMessage());
            logger.severe("- 角色ID: " + id);
            logger.severe("- 角色名称: " + (character != null ? character.getCharacterName() : "null"));

            // 打印堆栈跟踪
            java.io.StringWriter sw = new java.io.StringWriter();
            java.io.PrintWriter pw = new java.io.PrintWriter(sw);
            e.printStackTrace(pw);
            logger.severe("- 堆栈跟踪:" + sw.toString());

            throw new RuntimeException("更新角色失败: " + e.getMessage());
        }
    }

    @DeleteMapping("/characters/{id}")
    public void deleteCharacter(@PathVariable String id,
            @RequestParam(required = false, defaultValue = "false") boolean deleteFiles) {
        try {
            logger.info("删除角色: " + id + ", 删除文件: " + deleteFiles);

            // 如果需要删除文件，先查询立绘（此时图片文件还在），再删除目录和缩略图。
            // PortraitMapper 构建时会调用 ImageReader 验证图片存在，
            // 若先删目录会导致图片加载失败抛异常，DB 记录也无法删除。
            if (deleteFiles) {
                List<Portrait> portraits = jdbi.withExtension(PortraitDAO.class,
                        dao -> dao.findByCharacterId(id));

                // 清理名片图片内存缓存（磁盘文件随角色目录递归删除）。
                // 必须在 deleteFolder 之前调用，因为 clearCache 需要查 DB 拿角色名定位磁盘文件。
                try {
                    characterCardImageCache.clearCache(id);
                } catch (Exception e) {
                    logger.warning("清理名片缓存失败: " + e.getMessage());
                }

                // 删除角色目录（包含立绘原图、缩略图、名片图片——都在 thumbnails 子目录下）
                try {
                    characterFolderService.deleteFolder(id);
                } catch (Exception e) {
                    logger.warning("删除角色目录失败: " + e.getMessage());
                }

                // 兜底：单独删除缩略图文件（兼容旧路径残留，新路径已随目录删除）
                for (Portrait portrait : portraits) {
                    if (portrait.getThumbnailPath() != null && !portrait.getThumbnailPath().isEmpty()) {
                        // thumbnailPath 形如 "/assets/characters/{拼音}/thumbnails/xxx.png"（URL 路径）
                        // 或旧值 "/assets/thumbnails/xxx.png"，去掉前导 / 按工作目录解析
                        String tp = portrait.getThumbnailPath();
                        String fsPath = tp.startsWith("/") ? tp.substring(1) : tp;
                        File thumbnailFile = new File(fsPath);
                        if (thumbnailFile.exists()) {
                            thumbnailFile.delete();
                            logger.info("已删除缩略图文件: " + thumbnailFile.getAbsolutePath());
                        }
                    }
                }
            }

            // 删除关联的立绘记录（portraits 表 + character_portraits 表）
            jdbi.useExtension(PortraitDAO.class, dao -> {
                dao.deleteCharacterPortraits(id);
                dao.deleteByCharacterId(id);
            });
            logger.info("已清理角色 " + id + " 的立绘记录");

            jdbi.useExtension(CharacterDAO.class, dao -> dao.deleteCharacter(id, deleteFiles));
            logger.info("成功删除角色: " + id);
        } catch (Exception e) {
            logger.severe("删除角色失败: " + e.getMessage());
            e.printStackTrace();
            throw new RuntimeException("删除角色失败: " + e.getMessage());
        }
    }

    /**
     * @api 导出角色
     * @endpoint POST /api/characters/export
     * @param characterIds 要导出的角色 ID 列表；传空数组或不传表示导出全部角色
     * @return ZIP 文件（characters.json + 各角色的立绘原图与缩略图）
     *
     * <p>打包逻辑见 {@link ResourceTransferService#exportCharacters(List)}：与"全部资源"导出
     * 共用同一份实现，避免两处 ZIP 结构各写一份后逐渐漂移。
     */
    @PostMapping("/characters/export")
    public ResponseEntity<StreamingResponseBody> exportCharacters(
            @RequestBody(required = false) List<String> characterIds) {
        Path tempZip = null;
        try {
            logger.info("导出角色请求，数量: " + (characterIds != null ? characterIds.size() : 0));
            tempZip = resourceTransferService.exportCharacters(characterIds);
            return TransferHttpSupport.zipDownload(tempZip,
                    "characters_" + System.currentTimeMillis() + ".zip");
        } catch (Exception e) {
            // 响应还没开始写，临时包只能在这里清掉，否则会一直堆在系统临时目录里
            ResourceTransferService.deleteQuietly(tempZip);
            logger.severe("导出角色失败: " + e.getMessage());
            e.printStackTrace();
            throw new RuntimeException("导出角色失败: " + e.getMessage());
        }
    }

    /**
     * @api 导入角色
     * @endpoint POST /api/characters/import
     * @param file 由"导出角色"生成的 ZIP（characters.json 在包根目录）
     * @return 导入后的角色列表（ID 冲突的角色会被分配新 ID，不会覆盖本机已有角色）
     */
    @PostMapping("/characters/import")
    public List<MyCharacter> importCharacters(@RequestParam("file") MultipartFile file) {
        Path tempZip = null;
        try {
            logger.info("导入角色请求，文件: " + file.getOriginalFilename());
            tempZip = ResourceTransferService.saveUploadedZip(file, "characters_import_");
            return resourceTransferService.importCharacters(tempZip);
        } catch (IllegalArgumentException e) {
            // 资源包本身有问题（缺清单、包为空…）：交给 GlobalExceptionHandler 回 400，
            // 让前端能原样显示"这个包为什么不能用"，而不是一句 500
            throw e;
        } catch (Exception e) {
            logger.severe("导入角色失败: " + e.getMessage());
            e.printStackTrace();
            throw new RuntimeException("导入角色失败: " + e.getMessage());
        } finally {
            ResourceTransferService.deleteQuietly(tempZip);
        }
    }

    /**
     * 按库里实际的默认立绘ID回填 {@code defaultPortrait} 标记，**保持入参顺序不变**。
     *
     * <p>用途：PUT /api/characters/{id} 重建完关联关系后，把**库里实际写进去的结果**
     * 反映到响应里。排序由请求体顺序（= display_order）决定，默认立绘可以在任意位置；
     * 这里只负责让"谁是默认"的前端标记与数据库一致（入参可能一个标记都没带，
     * 也可能带了多个），避免角色卡片头像 / 下次打开时挑错图。
     *
     * <p>纯内存整理，不查库、不碰图片，单次保存的开销可以忽略。
     *
     * @param portraits         待回填的立绘列表（可空）
     * @param defaultPortraitId 库里实际的默认立绘ID（可空；为空时所有标记都清掉）
     * @return 原列表（顺序不变）
     */
    static List<Portrait> applyDefaultPortraitFlags(List<Portrait> portraits,
            String defaultPortraitId) {
        if (portraits == null) {
            return null;
        }
        for (Portrait portrait : portraits) {
            // 标记一律按库里的结果重写：入参可能一个都没带，也可能带了多个
            portrait.setDefaultPortrait(defaultPortraitId != null
                    && defaultPortraitId.equals(portrait.getPortraitID()));
        }
        return portraits;
    }

    /**
     * 递归删除目录及其所有内容
     */
    private void deleteDirectory(File directory) {
        File[] files = directory.listFiles();
        if (files != null) {
            for (File file : files) {
                if (file.isDirectory()) {
                    deleteDirectory(file);
                } else {
                    file.delete();
                }
            }
        }
        directory.delete();
    }
}
