package com.lbc_plot.render.engine;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.File;
import java.util.concurrent.CompletableFuture;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import com.lbc_plot.common.util.VideoAudioMerger;
import com.lbc_plot.common.util.RecordDurationCalculator;
import com.lbc_plot.config.ProjectConfig;
import com.lbc_plot.render.audio.model.AudioCommand;
import com.lbc_plot.render.audio.model.AudioCommandType;
import com.lbc_plot.render.audio.model.AudioSegment;
import com.lbc_plot.render.audio.model.AudioTimeline;
import com.lbc_plot.plot.model.Record;
import com.lbc_plot.render.audio.AudioTimelineBuilder;
import com.lbc_plot.render.audio.FFmpegAudioProcessor;
import com.lbc_plot.render.audio.FrameInfo;
import com.lbc_plot.render.audio.TimelineToFFmpegConverter;
import com.lbc_plot.render.video.StartTransition;
import com.lbc_plot.render.video.VideoConcatenator;

/**
 * 批量视频处理管理器
 *
 * 主要职责：将多个Record（剧本记录）合成为一个完整的视频文件
 * 处理流程：渲染单个Record → 连接视频 → 处理音频 → 合并音视频
 *
 * 关键概念：
 * - Record: 单个剧本记录，包含对话、背景、音频指令等
 * - FrameInfo: 记录每个Record在最终视频中的时间位置信息
 * - AudioTimeline: 音频时间线，管理所有音频片段的播放时机和音量
 */
public class BatchVideoProcessor {
    private static final Logger logger = LoggerFactory.getLogger(BatchVideoProcessor.class);

    /** 进度回调接口 — 供外部（如 Controller）监听处理进度 */
    @FunctionalInterface
    public interface ProgressListener {
        void onProgress(int stage, int current, int total, String message);
    }

    /**
     * 处理Record列表并生成最终视频
     * 
     * 完整处理流程：
     * 阶段1: 逐个渲染Record为无声视频片段
     * 阶段2: 连接所有无声视频片段为一个完整视频
     * 阶段3: 根据音频指令生成混合音频轨道
     * 阶段4: 将无声视频与混合音频合并为最终视频
     * 
     * @param records    Record列表，按剧本顺序排列
     * @param outputPath 最终输出视频路径
     * @param tempDir    临时视频文件目录，用于存储中间文件
     * @param plot       是否是剧情模式（影响渲染样式）
     * @param width      视频宽度（像素）
     * @param height     视频高度（像素）
     * @param frameRate  视频帧率（fps）
     * @throws Exception 处理失败时抛出
     */
    public static void processRecordList(
            List<Record> records,
            String outputPath,
            String tempDir,
            boolean plot,
            int width,
            int height,
            int frameRate) throws Exception {
        processRecordList(records, outputPath, tempDir, plot, width, height, frameRate, null, RenderOfVideo.LAYER_FULL, false);
    }

    /**
     * 带分层类型的版本
     */
    public static void processRecordList(
            List<Record> records,
            String outputPath,
            String tempDir,
            boolean plot,
            int width,
            int height,
            int frameRate,
            String layerType) throws Exception {
        processRecordList(records, outputPath, tempDir, plot, width, height, frameRate, null, layerType, false);
    }

    /**
     * 带进度回调的版本
     */
    public static void processRecordList(
            List<Record> records,
            String outputPath,
            String tempDir,
            boolean plot,
            int width,
            int height,
            int frameRate,
            ProgressListener progress) throws Exception {
        processRecordList(records, outputPath, tempDir, plot, width, height, frameRate, progress, RenderOfVideo.LAYER_FULL, false);
    }

    /**
     * 带进度回调和分层类型的版本
     * @param keepTempFiles 是否保留中间文件（便于下次导出跳过未修改的 Record）
     */
    public static void processRecordList(
            List<Record> records,
            String outputPath,
            String tempDir,
            boolean plot,
            int width,
            int height,
            int frameRate,
            ProgressListener progress,
            String layerType,
            boolean keepTempFiles) throws Exception {
        processRecordList(records, outputPath, tempDir, plot, width, height, frameRate, progress, layerType,
                keepTempFiles, ProjectConfig.DEFAULT_STAY_FRAMES);
    }

    /**
     * 带「结尾停留帧数」的版本（工程级设置，随导出请求传入）。
     *
     * <p>它参与每条记录的时长（{@code max(文字, 音频, 动画) + stayFrames}），也进片段缓存指纹——
     * 少了指纹这一环，"改了停留帧数再导出"会复用老长度的片段，音画直接错位。</p>
     *
     * <p>单条记录设了自己的 {@code stayFrames}（「文本」页可调）时<b>以记录为准</b>，
     * 见 {@link RecordDurationCalculator#effectiveStayFrames}；这里传的只是工程级兜底值。</p>
     *
     * @param keepTempFiles 是否保留中间文件（便于下次导出跳过未修改的 Record）
     * @param stayFrames    工程级结尾停留帧数（记录自己没设时用它）
     */
    public static void processRecordList(
            List<Record> records,
            String outputPath,
            String tempDir,
            boolean plot,
            int width,
            int height,
            int frameRate,
            ProgressListener progress,
            String layerType,
            boolean keepTempFiles,
            int stayFrames) throws Exception {

        logger.info("开始处理 {} 个Record", records.size());
        long totalStartTime = System.currentTimeMillis();

        // 创建临时目录 - 用于存储中间生成的视频和音频文件
        File tempDirectory = new File(tempDir);
        if (!tempDirectory.exists() && !tempDirectory.mkdirs()) {
            throw new IOException("无法创建临时目录: " + tempDir);
        }
        logger.info("临时目录正常");

        // 音频处理相关变量
        List<FrameInfo> frameInfos = new ArrayList<>(); // 记录每条Record在最终视频中的帧数信息
        int currentFrame = 0; // 当前累计帧数，用于计算每个Record的开始位置

        List<String> videoPaths = new ArrayList<>(); // 存储所有临时视频文件的路径
        try {
            // ==================== 阶段1: 逐个导出Record视频 ====================
            // 将每个Record渲染为独立的视频文件，此时视频不包含音频
            logger.info("=== 阶段1: 渲染单个Record视频 ===");
            if (progress != null) progress.onProgress(1, 0, records.size(), "开始渲染Record视频...");
            for (int i = 0; i < records.size(); i++) {
                Record record = records.get(i);
                // 交叉溶解需要"上一条记录"的最后一帧；第一条记录没有上一条，传 null
                Record previousRecord = i > 0 ? records.get(i - 1) : null;
                String videoExt = getVideoExtension(layerType);
                String videoFileName = generateVideoFileName(record, videoExt);
                String videoPath = tempDir + File.separator + videoFileName;

                // 先加入路径列表以保证拼接顺序
                videoPaths.add(videoPath);

                File tempVideoFile = new File(videoPath);
                // 时长指纹：影响成片时长的设置（剧情类型/分辨率/帧率/停留帧数）变了也要重渲，
                // 否则会拿老设置渲出来的片段冒充新设置（成片时长会不对）。
                // 停留帧数取**这条记录实际生效的值**（记录自己的优先，见 effectiveStayFrames）：
                // 只改了单条记录的停留时长时，别的记录仍能复用缓存，而这一条必须重渲。
                int effectiveStay = RecordDurationCalculator.effectiveStayFrames(record, stayFrames);
                String clipFingerprint = ClipCacheFingerprint.of(plot, width, height, frameRate,
                        effectiveStay, layerType);
                File clipFingerprintFile = ClipCacheFingerprint.sidecarOf(videoPath);
                // 勾了交叉溶解的记录不从缓存复用：它开头叠的是"上一条记录的最后一帧"，
                // 上一条被修改、或者记录被拖动换了位置，缓存里的叠化画面就过期了，
                // 而缓存文件名只认自己的 uuid，分辨不出这些变化。这类记录重渲一次即可保证正确。
                // 黑屏/白屏转场只叠纯色、不依赖别的记录，未修改时照常复用缓存。
                boolean reuseCachedClip = canReuseRenderedClip(record, tempVideoFile.exists(),
                        clipFingerprint, clipFingerprintFile);
                if (reuseCachedClip) {
                    // Record 未修改且临时视频已存在 → 跳过渲染
                    int frameCount = RecordDurationCalculator.calculateDurationFrames(record, frameRate, plot,
                            stayFrames);
                    logger.info("跳过未修改的Record {}/{}, uuid={}, 帧数={} (复用已有视频)",
                            i + 1, records.size(), record.getUuid(), frameCount);

                    FrameInfo frameInfo = new FrameInfo(record.getUuid(), currentFrame, frameCount);
                    frameInfos.add(frameInfo);
                    currentFrame += frameCount;

                    if (progress != null) progress.onProgress(1, i + 1, records.size(),
                            String.format("跳过Record %d/%d (未修改)", i + 1, records.size()));
                } else {
                    // Record 已修改或文件不存在 → 正常渲染
                    if (StartTransition.isCrossDissolve(record) && tempVideoFile.exists() && !record.isDirty()) {
                        logger.info("Record {} 启用了交叉溶解，不复用缓存片段（叠的是上一条记录的画面）",
                                record.getUuid());
                    }
                    logger.info("处理第 {}/{} 个Record: {}", i + 1, records.size(), videoFileName);

                    long recordStartTime = System.currentTimeMillis();

                    RenderResult recordResult = RenderOfVideo.exportRecordVideoStreaming(
                            record, plot, width, height, videoPath, frameRate, layerType, previousRecord, stayFrames);

                    // 渲完立刻记下这次用的设置指纹，供下次判断能否复用
                    ClipCacheFingerprint.write(clipFingerprintFile, clipFingerprint);

                    long recordDuration = System.currentTimeMillis() - recordStartTime;

                    logger.info("Record {} 导出完成，耗时: {}ms", videoFileName, recordDuration);

                    FrameInfo frameInfo = new FrameInfo(
                            record.getUuid(), currentFrame, recordResult.getFrameCount());
                    frameInfos.add(frameInfo);
                    currentFrame += recordResult.getFrameCount();
                    logger.debug("Record {} 帧数信息: 开始帧={}, 帧数={}",
                            record.getUuid(), frameInfo.getStartFrame(), frameInfo.getFrameCount());

                    if (progress != null) progress.onProgress(1, i + 1, records.size(),
                            String.format("渲染Record %d/%d", i + 1, records.size()));
                }
            }

            // ==================== 阶段2: 连接所有视频（无声） ====================
            logger.info("=== 阶段2: 连接无声视频 ===");
            if (progress != null) progress.onProgress(2, 0, 1, "连接无声视频...");
            String videoExt = getVideoExtension(layerType);
            String silentVideoPath = tempDir + File.separator + "silent_video" + videoExt;
            VideoConcatenator.concatenateVideos(videoPaths, silentVideoPath);
            if (progress != null) progress.onProgress(2, 1, 1, "无声视频连接完成");
            logger.info("无声视频生成完成: {}", silentVideoPath);

            // ==================== 阶段3: FFmpeg音频处理 ====================
            logger.info("=== 阶段3: 音频处理 ===");
            if (progress != null) progress.onProgress(3, 0, 1, "处理音频...");
            String audioPath = tempDir + File.separator + "mixed_audio.wav";

            // 构建音频时间线 - 将离散的音频指令转换为连续的播放计划
            AudioTimelineBuilder timelineBuilder = new AudioTimelineBuilder();

            // ========== 调试信息：分析音频时间线 ==========
            // 这部分代码用于诊断音频相关问题，如音量逐渐变大等
            logger.info("=== 音频时间线调试信息 ===");
            AudioTimeline audioTimeline = timelineBuilder.buildTimeline(records, frameInfos, frameRate);

            // 分析BGM片段：检查是否有重叠或重复播放的问题
            Map<String, List<AudioSegment>> bgmSegmentsByFile = new HashMap<>();
            for (AudioSegment segment : audioTimeline.getSegments()) {
                if (segment.getType() == AudioCommandType.BGM_ACTIVE) {
                    bgmSegmentsByFile.computeIfAbsent(segment.getAudioId(), k -> new ArrayList<>()).add(segment);
                }
            }

            // 输出BGM分析结果 - 帮助识别音频叠加问题
            logger.info("BGM片段分析:");
            for (Map.Entry<String, List<AudioSegment>> entry : bgmSegmentsByFile.entrySet()) {
                List<AudioSegment> segments = entry.getValue();
                logger.info("BGM文件 {} 有 {} 个片段:", entry.getKey(), segments.size());
                for (int i = 0; i < segments.size(); i++) {
                    AudioSegment seg = segments.get(i);
                    double startTime = seg.getStartFrame() / frameRate;
                    double endTime = seg.getEndFrame() / frameRate;
                    logger.info("  片段{}: 时间 {}-{}秒 ({}秒), 音量: {}",
                            i, String.format("%.2f", startTime), String.format("%.2f", endTime),
                            String.format("%.2f", endTime - startTime), seg.getVolume());

                    // 检查片段重叠：如果当前片段在前一个片段结束前开始，说明有重叠
                    if (i > 0) {
                        AudioSegment prevSeg = segments.get(i - 1);
                        if (seg.getStartFrame() < prevSeg.getEndFrame()) {
                            logger.warn("  警告: 与上一个片段重叠! 可能导致音量叠加");
                        }
                    }
                }
            }

            // 检查总音量：如果总音量异常高，可能有多重播放问题
            double totalBgmVolume = 0;
            double totalSfxVolume = 0;
            for (AudioSegment segment : audioTimeline.getSegments()) {
                if (isBgmSegment(segment)) {
                    totalBgmVolume += segment.getVolume();
                } else {
                    totalSfxVolume += segment.getVolume();
                }
            }
            logger.info("音量统计 - 总BGM音量: {}, 总音效音量: {}", totalBgmVolume, totalSfxVolume);
            // ========== 调试信息结束 ==========

            // 使用FFmpeg处理音频时间线，生成混合音频文件
            FFmpegAudioProcessor audioProcessor = new FFmpegAudioProcessor();
            audioProcessor.processAudioTimeline(audioTimeline, audioPath);

            logger.info("音频生成完成: {}", audioPath);
            if (progress != null) progress.onProgress(3, 1, 1, "音频处理完成");

            // ==================== 阶段4: 合并音视频 ====================
            logger.info("=== 阶段4: 合并音视频 ===");
            if (progress != null) progress.onProgress(4, 0, 1, "合并音视频...");

            // 方法1: 直接映射合并（推荐，速度更快）
            // 视频轨原样 copy，音频转 AAC 并用静音补齐，成片长度 = 视频时间线长度（各 Record 帧数之和），
            // 所以 BGM/音效比视频短时不会截断结尾片段
            VideoAudioMerger.mergeVideoAudioDirect(silentVideoPath, audioPath, outputPath);

            // 方法2: 以最长文件为准的合并（备选方案）
            // 成片长度取 max(视频, 音频)，适合希望 BGM 播完才结束的场景
            // VideoAudioMerger.mergeVideoAudioLongest(silentVideoPath, audioPath,
            // outputPath);

            logger.info("音视频合并完成: {}", outputPath);
            if (progress != null) progress.onProgress(4, 1, 1, "音视频合并完成");

        } finally {
            // 根据用户选项决定是否保留临时文件
            // 保留临时文件可在下次导出时跳过未修改的 Record，加速导出
            if (!keepTempFiles) {
                cleanupTempDir(tempDirectory);
            } else {
                logger.info("保留临时文件于: {}", tempDir);
            }
        }

        long totalDuration = System.currentTimeMillis() - totalStartTime;
        logger.info("批量视频处理完成，总耗时: {}ms", totalDuration);
    }

    /**
     * @function 判断是否可以复用上次渲染好的片段（"保留中间文件"时的缓存判断）
     *
     *           <p>三个条件都满足才复用：
     *           <ol>
     *           <li>片段文件还在；</li>
     *           <li>记录上次导出后没被改过（{@code isDirty == false}）；</li>
     *           <li>记录没有勾选交叉溶解——它开头叠的是<b>上一条记录</b>的最后一帧，而上一条被修改、
     *           或者记录被拖动换了位置，都会让已渲染片段里的叠化画面过期，缓存文件名又只认自己的 uuid，
     *           从文件名上分辨不出这些变化。这类记录直接重渲，代价是每条记录多渲一次。</li>
     *           </ol>
     *
     *           <p>黑屏/白屏转场没有这个顾虑：它们叠的是纯色，只取决于自己的记录，
     *           记录没改过就可以正常复用缓存。
     *
     * @param record     要渲染的记录
     * @param clipExists 该记录上次渲染出的片段文件是否存在
     * @return 可以跳过渲染、直接复用旧片段时返回 true
     */
    static boolean canReuseRenderedClip(Record record, boolean clipExists) {
        return canReuseRenderedClip(record, clipExists, null, null);
    }

    /**
     * 带「时长指纹」的复用判断。
     *
     * <p>{@code isDirty} 只能反映"记录本身改没改"，反映不了工程级/全局设置（剧情类型、分辨率、
     * 帧率、结尾停留帧数）的变化。用户改了这些再导出时，旧片段会被误复用，成片还是老设置渲的。
     * 指纹旁文件就是为了堵这个口子（见 {@link ClipCacheFingerprint}）。
     *
     * @param expectedFingerprint 期望的指纹；null = 不做指纹校验（兼容旧调用）
     * @param sidecar             片段旁边的指纹文件
     */
    static boolean canReuseRenderedClip(Record record, boolean clipExists, String expectedFingerprint,
            File sidecar) {
        if (!clipExists || record.isDirty()) {
            return false;
        }
        if (StartTransition.isCrossDissolve(record)) {
            return false;
        }
        if (expectedFingerprint != null) {
            String actual = ClipCacheFingerprint.read(sidecar);
            if (!expectedFingerprint.equals(actual)) {
                logger.info("片段指纹不一致，重渲: uuid={}, 期望={}, 实际={}",
                        record.getUuid(), expectedFingerprint, actual);
                return false;
            }
        }
        return true;
    }

    /**
     * 判断是否为BGM片段
     * 用于音频分析和调试
     */
    private static boolean isBgmSegment(AudioSegment segment) {
        return segment.getType() == AudioCommandType.BGM_ACTIVE;
    }

    /**
     * 生成有意义的视频文件名（包含顺序信息和Record标识）
     *
     * 文件名格式: record_{RecordID}.{extension}
     * 例如: record_abc123.mp4, record_def456.mov
     *
     * 这样命名便于：
     * 1. 按顺序识别视频片段
     * 2. 通过RecordID关联到原始数据
     * 3. 调试时快速定位问题Record
     *
     * @param record 当前Record对象
     * @param ext    文件扩展名（含点，如 ".mp4" 或 ".mov"）
     * @return 生成的文件名
     */
    private static String generateVideoFileName(Record record, String ext) {
        return String.format("record_%s%s", record.getUuid(), ext);
    }

    /**
     * 根据分层类型返回视频文件扩展名
     * 透明通道层使用 .mov（支持 alpha），不透明层使用 .mp4
     */
    private static String getVideoExtension(String layerType) {
        if (RenderOfVideo.LAYER_UI_ONLY.equals(layerType) || RenderOfVideo.LAYER_CHARACTERS_ONLY.equals(layerType)) {
            return ".mov";
        }
        return ".mp4";
    }

    /**
     * 清理临时视频文件（可选）
     * 
     * 注意：在调试阶段建议保留临时文件，便于排查问题
     * 在生产环境可以启用以节省磁盘空间
     * 
     * @param videoPaths 要清理的临时视频文件路径列表
     */
    /**
     * 递归删除临时目录及其所有内容
     */
    private static void cleanupTempDir(File dir) {
        if (dir == null || !dir.exists()) return;
        File[] files = dir.listFiles();
        if (files != null) {
            for (File f : files) {
                if (f.isDirectory()) {
                    cleanupTempDir(f);
                } else {
                    if (!f.delete()) {
                        logger.warn("无法删除临时文件: {}", f.getAbsolutePath());
                    }
                }
            }
        }
        if (!dir.delete()) {
            logger.warn("无法删除临时目录: {}", dir.getAbsolutePath());
        } else {
            logger.info("已清理临时目录: {}", dir.getAbsolutePath());
        }
    }

    private static void cleanupTempFiles(List<String> videoPaths) {
        logger.info("开始清理临时文件");
        int deletedCount = 0;

        for (String videoPath : videoPaths) {
            File file = new File(videoPath);
            if (file.exists() && file.delete()) {
                deletedCount++;
            } else {
                logger.warn("无法删除临时文件: {}", videoPath);
            }
        }

        logger.info("清理完成，删除了 {}/{} 个临时文件", deletedCount, videoPaths.size());
    }

    /**
     * 只处理特定的Record（用于增量更新）
     * 
     * 使用场景：
     * - 修改了某个Record的内容，只需重新渲染该Record
     * - 避免重新渲染所有Record，提高效率
     * 
     * 限制：目前会重新连接所有视频，未来可优化为只替换特定片段
     * 
     * @param recordIndex     需要更新的Record索引（0-based）
     * @param records         完整的Record列表
     * @param finalOutputPath 最终输出视频路径
     * @param tempDir         临时文件目录
     */
    public static void updateSingleRecord(
            int recordIndex,
            List<Record> records,
            String finalOutputPath,
            String tempDir) throws Exception {

        if (recordIndex < 0 || recordIndex >= records.size()) {
            throw new IllegalArgumentException("Record索引越界: " + recordIndex + ", 有效范围: 0-" + (records.size() - 1));
        }

        Record record = records.get(recordIndex);
        String videoFileName = generateVideoFileName(record, ".mp4");
        String videoPath = tempDir + File.separator + videoFileName;

        logger.info("更新第 {} 个Record: {}", recordIndex + 1, videoFileName);

        // 重新导出单个Record视频（带上前一条记录，交叉溶解才能取到它的最后一帧）
        RenderOfVideo.exportRecordVideoStreaming(record,
                true, // 通常使用剧情模式
                ProjectConfig.VIDEO_WIDTH,
                ProjectConfig.VIDEO_HEIGHT,
                videoPath,
                ProjectConfig.FRAME_RATE,
                RenderOfVideo.LAYER_FULL,
                recordIndex > 0 ? records.get(recordIndex - 1) : null);

        // 获取所有视频文件路径（按顺序）
        // 注意：这里会使用之前生成的所有视频文件，只更新其中一个
        List<String> allVideoPaths = new ArrayList<>();
        for (int i = 0; i < records.size(); i++) {
            String fileName = generateVideoFileName(records.get(i), ".mp4");
            allVideoPaths.add(tempDir + File.separator + fileName);
        }

        // 重新连接所有视频（包含更新后的Record）
        // TODO: 未来优化：可以只更新变化的部分，避免全量重新连接
        VideoConcatenator.concatenateVideos(allVideoPaths, finalOutputPath);

        logger.info("单个Record更新完成");
    }

    /**
     * 渲染单个Record的结果封装
     * 
     * 用于传递渲染过程的元数据：
     * - 实际生成的帧数（可能与计算值有差异）
     * - 渲染耗时（用于性能监控）
     * - 开始时间（用于时间线对齐）
     */
    public static class RenderResult {
        private final int frameCount; // 实际渲染的帧数
        private final long startTimeMs; // 渲染开始时间（时间戳）
        private final long durationMs; // 渲染耗时（毫秒）

        public RenderResult(int frameCount, long startTimeMs, long durationMs) {
            this.frameCount = frameCount;
            this.startTimeMs = startTimeMs;
            this.durationMs = durationMs;
        }

        // getter方法
        public int getFrameCount() {
            return frameCount;
        }

        public long getStartTimeMs() {
            return startTimeMs;
        }

        public long getDurationMs() {
            return durationMs;
        }

        @Override
        public String toString() {
            return String.format("RenderResult{frameCount=%d, durationMs=%d}", frameCount, durationMs);
        }
    }

    /**
     * 异步版本的批量处理入口：将每个Record的渲染提交到 {@code AsyncRenderService}
     * 并等待所有渲染完成后继续后续的合并流程。
     */
    public static void processRecordListAsync(
            List<Record> records,
            String outputPath,
            String tempDir,
            boolean plot,
            int width,
            int height,
            int frameRate,
            com.lbc_plot.render.service.AsyncRenderService asyncService) throws Exception {
        processRecordListAsync(records, outputPath, tempDir, plot, width, height, frameRate, asyncService,
                ProjectConfig.DEFAULT_STAY_FRAMES);
    }

    /** 异步版（带结尾停留帧数），语义与同步版一致 */
    public static void processRecordListAsync(
            List<Record> records,
            String outputPath,
            String tempDir,
            boolean plot,
            int width,
            int height,
            int frameRate,
            com.lbc_plot.render.service.AsyncRenderService asyncService,
            int stayFrames) throws Exception {

        if (asyncService == null) {
            // 回退到同步方式
            processRecordList(records, outputPath, tempDir, plot, width, height, frameRate, null,
                    RenderOfVideo.LAYER_FULL, false, stayFrames);
            return;
        }

        // 交叉溶解要读"上一条记录的最后一帧"，而异步渲染任务只携带单条记录（见 AsyncRenderService），
        // 拆开提交会静默丢掉特效；含交叉溶解时直接走同步流程，保证画面正确。
        // （黑屏/白屏转场不依赖其它记录，异步流程也能正常处理。）
        if (records.stream().anyMatch(StartTransition::isCrossDissolve)) {
            logger.info("检测到交叉溶解特效：异步渲染无法携带上一条记录的画面，回退到同步流程");
            processRecordList(records, outputPath, tempDir, plot, width, height, frameRate);
            return;
        }

        logger.info("开始异步处理 {} 个Record", records.size());

        File tempDirectory = new File(tempDir);
        if (!tempDirectory.exists() && !tempDirectory.mkdirs()) {
            throw new IOException("无法创建临时目录: " + tempDir);
        }

        List<java.util.concurrent.CompletableFuture<RenderResult>> futures = new ArrayList<>();
        List<String> videoPaths = new ArrayList<>();
        List<FrameInfo> frameInfos = new ArrayList<>();
        // 每条记录渲完之后要补写的指纹旁文件（[路径, 指纹]）
        List<String[]> clipFingerprints = new ArrayList<>();

        int currentFrame = 0;

        // 提交所有渲染任务（跳过未修改且有缓存视频的Record）
        for (int i = 0; i < records.size(); i++) {
            Record record = records.get(i);
            String videoFileName = generateVideoFileName(record, ".mp4");
            String videoPath = tempDir + File.separator + videoFileName;
            videoPaths.add(videoPath);

            File tempVideoFile = new File(videoPath);
            String clipFingerprint = ClipCacheFingerprint.of(plot, width, height, frameRate,
                    stayFrames, RenderOfVideo.LAYER_FULL);
            File clipFingerprintFile = ClipCacheFingerprint.sidecarOf(videoPath);
            clipFingerprints.add(new String[] { clipFingerprintFile.getAbsolutePath(), clipFingerprint });
            if (canReuseRenderedClip(record, tempVideoFile.exists(), clipFingerprint, clipFingerprintFile)) {
                int frameCount = RecordDurationCalculator.calculateDurationFrames(record, frameRate, plot,
                        stayFrames);
                logger.info("跳过未修改的Record(异步) {}/{}, uuid={}, 帧数={}",
                        i + 1, records.size(), record.getUuid(), frameCount);
                futures.add(CompletableFuture.completedFuture(
                        new RenderResult(frameCount, System.currentTimeMillis(), 0)));
            } else {
                CompletableFuture<RenderResult> future = asyncService.submitRenderTask(record, plot, width, height,
                        videoPath, frameRate);
                futures.add(future);
            }
        }

        // 等待并收集渲染结果（按提交顺序）
        for (int i = 0; i < futures.size(); i++) {
            RenderResult result = futures.get(i).get();
            Record record = records.get(i);
            // 渲完补写指纹（复用的条目也会写一遍，幂等且能自愈旧缓存）
            if (i < clipFingerprints.size()) {
                String[] entry = clipFingerprints.get(i);
                ClipCacheFingerprint.write(new File(entry[0]), entry[1]);
            }
            FrameInfo frameInfo = new FrameInfo(record.getUuid(), currentFrame, result.getFrameCount());
            frameInfos.add(frameInfo);
            currentFrame += result.getFrameCount();
            logger.info("异步渲染完成: {} 帧数={}", generateVideoFileName(record, ".mp4"), result.getFrameCount());
        }

        // 之后流程与同步方法相同：连接视频、处理音频、合并
        logger.info("所有渲染任务完成，开始连接视频");
        String silentVideoPath = tempDir + File.separator + "silent_video.mp4";
        VideoConcatenator.concatenateVideos(videoPaths, silentVideoPath);

        String audioPath = tempDir + File.separator + "mixed_audio.wav";
        AudioTimelineBuilder timelineBuilder = new AudioTimelineBuilder();
        AudioTimeline audioTimeline = timelineBuilder.buildTimeline(records, frameInfos, frameRate);
        FFmpegAudioProcessor audioProcessor = new FFmpegAudioProcessor();
        audioProcessor.processAudioTimeline(audioTimeline, audioPath);

        VideoAudioMerger.mergeVideoAudioDirect(silentVideoPath, audioPath, outputPath);
        logger.info("异步批量视频处理完成: {}", outputPath);
    }
}