package com.lbc_plot.plot.model;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import com.fasterxml.jackson.annotation.*;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import com.lbc_plot.render.audio.model.AudioCommand;
import com.lbc_plot.render.video.BackgroundVisual;
import com.lbc_plot.render.video.Camera;
import com.lbc_plot.render.video.CharacterVisual;
import com.lbc_plot.render.video.EffectVisual;
import com.lbc_plot.render.video.TempImageVisual;
import com.lbc_plot.resource.model.MyCharacter;

import java.awt.image.BufferedImage;
import java.util.List;

@JsonIgnoreProperties(ignoreUnknown = true)
public class Record {
    private String uuid; // 避免修改顺序破坏dirty
    private int durationFrames; // 持续时间（帧数）
    private Dialogue dialogue; // 文本对话内容
    /**
     * 单条记录的「结尾停留帧数」（可空）。
     *
     * <p>语义：语音与动画都播完之后，本条记录还要再多停多少帧。
     * {@code null} = 没有单独设置，跟随工程级设置（导出 / 时长请求里的 {@code stayFrames}，
     * 缺省 {@link com.lbc_plot.config.ProjectConfig#DEFAULT_STAY_FRAMES}）。
     *
     * <p>必须随记录一起序列化：导出时记录是请求体的一部分，JSON 里没有它，后端只会用工程级值，
     * 用户在「文本」页给单条记录调的停留时长就丢了（与 camera / effects 同理）。
     * 生效处见 {@link com.lbc_plot.common.util.RecordDurationCalculator#effectiveStayFrames}。
     */
    private Integer stayFrames;
    /**
     * 摄像机（每条记录一个）。
     *
     * <p>要随记录一起序列化：出片时记录是作为请求体发给后端的，JSON 里没有 camera
     * 就渲染不出用户设定的取景。缺省 (960,540,1.0) 是恒等变换，旧工程不受影响。
     */
    private Camera camera;
    private List<BackgroundVisual> bg; // 背景视觉元素（顺序即层级：首项在画面最前，见 getBackgroundVisuals）
    private List<CharacterVisual> chars; // 角色立绘列表
    private List<TempImageVisual> tempImages; // 临时图片（NPC、道具等）
    private List<EffectVisual> effects; // 特效列表（交叉溶解等，渲染视频时要读，所以随记录一起序列化）
    private List<AudioCommand> audioCommands; // 音频操作列表
    private boolean isDirty; // 在上次导出后是否进行过修改
    @JsonIgnore
    private BufferedImage preImage; // 预览图, 无UI的

    /**
     * 全参数构造函数
     */
    public Record(String uuid, Dialogue dialogue, Camera camera,
            List<BackgroundVisual> bg, List<CharacterVisual> chars,
            List<TempImageVisual> tempImages,
            List<EffectVisual> effects, List<AudioCommand> audioCommands,
            boolean isDirty, BufferedImage preImage) {
        this.uuid = (uuid != null) ? uuid : UUID.randomUUID().toString();
        this.dialogue = dialogue;
        this.camera = (camera != null) ? camera : new Camera();
        this.bg = (bg != null) ? new ArrayList<>(bg) : new ArrayList<>();
        this.chars = (chars != null) ? new ArrayList<>(chars) : new ArrayList<>();
        this.tempImages = (tempImages != null) ? new ArrayList<>(tempImages) : new ArrayList<>();
        this.effects = (effects != null) ? new ArrayList<>(effects) : new ArrayList<>();
        this.audioCommands = (audioCommands != null) ? new ArrayList<>(audioCommands) : new ArrayList<>();
        this.isDirty = isDirty;
        this.preImage = preImage;

        calculateDuration();
    }

    // 必须添加无参构造器（Jackson反射需要）
    protected Record() {
    }

    void calculateDuration() {
        durationFrames = 0;
        // if(有音频)
    }

    // Getter 和 Setter 方法
    public String getUuid() {
        return uuid;
    }

    public void setUuid(String uuid) {
        this.uuid = uuid;
        this.isDirty = true;
    }

    public int getDurationFrames() {
        return durationFrames;
    }

    public void setDurationFrames(int durationFrames) {
        this.durationFrames = durationFrames;
        this.isDirty = true;
    }

    /**
     * 本条记录的结尾停留帧数；{@code null} = 跟随工程级设置。
     *
     * @return 停留帧数（可能为 null）
     */
    @JsonProperty("stayFrames")
    public Integer getStayFrames() {
        return stayFrames;
    }

    /**
     * 设置本条记录的结尾停留帧数（{@code null} = 恢复跟随工程级设置）。
     *
     * @param stayFrames 停留帧数
     */
    public void setStayFrames(Integer stayFrames) {
        this.stayFrames = stayFrames;
        this.isDirty = true;
    }

    public Dialogue getDialogue() {
        return dialogue;
    }

    public void setDialogue(Dialogue dialogue) {
        this.dialogue = dialogue;
        this.isDirty = true;
    }

    /**
     * 摄像机。
     *
     * <p>与 {@code effects} 同理：不能 {@code @JsonIgnore}，否则导出视频时请求体里没有取景信息，
     * 渲染端只能按恒等变换出片，用户拖好的镜头会丢。
     */
    @JsonProperty("camera")
    public Camera getCamera() {
        return camera;
    }

    public void setCamera(Camera camera) {
        this.camera = camera;
        this.isDirty = true;
    }

    /**
     * 背景视觉元素列表。**顺序即层级**：首项在画面最前（顶层），末项在最底层；
     * 渲染时倒序遍历（先画末尾），与前端「背景」列表顺序一致，见
     * {@link com.lbc_plot.render.engine.RenderOfImage#renderPre} 与 {@link BackgroundVisual} 的类注释。
     *
     * <p>保存 / 加载、预览、播放、导出都直接用这个数组的顺序，没有单独的 z 字段，
     * 所以调整层级只需要交换数组元素（前端「上移 / 下移」就是交换相邻两项）。
     */
    @JsonProperty("bg")
    public List<BackgroundVisual> getBackgroundVisuals() {
        return bg;
    }

    public void setBackgroundVisuals(List<BackgroundVisual> bg) {
        this.bg = bg;
        this.isDirty = true;
    }

    @JsonIgnore
    public BackgroundVisual getFirstBackgroundVisual() {
        return bg.get(0);
    }

    @JsonProperty("chars")
    public List<CharacterVisual> getCharacters() {
        return chars;
    }

    public void setCharacters(List<CharacterVisual> chars) {
        this.chars = chars;
        this.isDirty = true;
    }

    public List<TempImageVisual> getTempImages() {
        return tempImages;
    }

    public void setTempImages(List<TempImageVisual> tempImages) {
        this.tempImages = tempImages;
        this.isDirty = true;
    }

    /**
     * @function 获取特效列表
     *
     *           <p>不能像 {@code camera}/{@code preImage} 那样 {@code @JsonIgnore}：导出视频时
     *           记录要作为请求体发给后端，JSON 里没有特效的话渲染端就不知道要叠交叉溶解。
     */
    @JsonProperty("effects")
    public List<EffectVisual> getEffects() {
        return effects;
    }

    public void setEffects(List<EffectVisual> effects) {
        this.effects = effects;
        this.isDirty = true;
    }

    public List<AudioCommand> getAudioCommands() {
        return audioCommands;
    }

    public void setAudioCommands(List<AudioCommand> audioCommands) {
        this.audioCommands = audioCommands;
        this.isDirty = true;
    }

    @JsonProperty("isDirty")
    public boolean isDirty() {
        return isDirty;
    }

    public void setDirty(boolean dirty) {
        isDirty = dirty;
    }

    public BufferedImage getPreImage() {
        return preImage;
    }

    public void setPreImage(BufferedImage preImage) {
        this.preImage = preImage;
        // 预览图更新不标记为dirty，因为这只是缓存
    }

    // 一些便捷方法
    public void markClean() {
        this.isDirty = false;
    }

    public void addBackgroundVisual(BackgroundVisual background) {
        if (this.bg == null)
            this.bg = new ArrayList<>();
        this.bg.add(background);
        this.isDirty = true;

        // 如果对话尚未指定 location，优先使用背景的 name 作为 location
        try {
            if (this.dialogue != null) {
                String currentLoc = this.dialogue.getLocation();
                if (currentLoc == null || Dialogue.DEFAULT_LOCATION.equals(currentLoc)) {
                    if (background != null && background.getBackground() != null
                            && background.getBackground().getName() != null
                            && !background.getBackground().getName().isBlank()) {
                        this.dialogue.setLocation(background.getBackground().getName());
                    }
                }
            }
        } catch (Exception ex) {
            // 忽略任何异常以保证 API 稳定性
        }
    }

    public void addCharacterVisual(CharacterVisual character) {
        if (this.chars != null) {
            this.chars.add(character);
            this.isDirty = true;
        }
    }

    public void addTempImageVisual(TempImageVisual tempImage) {
        if (this.tempImages != null) {
            this.tempImages.add(tempImage);
            this.isDirty = true;
        }
    }

    public void removeTempImageVisual(TempImageVisual tempImage) {
        if (this.tempImages != null) {
            this.tempImages.remove(tempImage);
            this.isDirty = true;
        }
    }

    public void addEffectVisual(EffectVisual effect) {
        if (this.effects != null) {
            this.effects.add(effect);
            this.isDirty = true;
        }
    }

    public void addAudioCommand(AudioCommand audioCommand) {
        if (this.audioCommands != null) {
            this.audioCommands.add(audioCommand);
            this.isDirty = true;
        }
    }

    public void removeBackgroundVisual(BackgroundVisual background) {
        if (this.bg != null) {
            this.bg.remove(background);
            this.isDirty = true;
        }
    }

    public void removeCharacterVisual(CharacterVisual character) {
        if (this.chars != null) {
            this.chars.remove(character);
            this.isDirty = true;
        }
    }

    @Override
    public String toString() {
        return "Record{" +
                "uuid='" + uuid + '\'' +
                ", durationFrames=" + durationFrames +
                ", dialogue=" + dialogue +
                ", isDirty=" + isDirty +
                '}';
    }

    /**
     * 建造者模式 - 用于创建复杂的 Record 对象
     */
    @JsonDeserialize(builder = Record.Builder.class)
    public static class Builder {
        @JsonProperty
        private String uuid;
        @JsonProperty
        private int durationFrames;
        @JsonProperty
        private Dialogue dialogue;
        @JsonProperty
        private Camera camera = new Camera();
        @JsonProperty
        private List<BackgroundVisual> bg = new ArrayList<>();
        @JsonProperty
        private List<CharacterVisual> chars = new ArrayList<>();
        @JsonProperty
        private List<TempImageVisual> tempImages = new ArrayList<>();
        @JsonProperty
        private List<EffectVisual> effects = new ArrayList<>();
        @JsonProperty
        private List<AudioCommand> audioCommands = new ArrayList<>();
        @JsonProperty
        private boolean isDirty = true;
        @JsonIgnore
        private BufferedImage preImage; // 图片不序列化

        /**
         * 单条记录的结尾停留帧数（{@code null} = 跟随工程级设置）。
         *
         * <p>反序列化走的是这个 Builder（见类上的 {@code @JsonDeserialize}），
         * 所以这里必须有同名字段，否则请求体里的 {@code stayFrames} 会被丢掉，
         * 后端只会用工程级值渲染。
         */
        @JsonProperty
        private Integer stayFrames;

        public Builder() {
        }

        public Builder uuid(String uuid) {
            this.uuid = uuid;
            return this;
        }

        public Builder dialogue(Dialogue dialogue) {
            this.dialogue = dialogue;
            return this;
        }

        public Builder camera(Camera camera) {
            this.camera = camera;
            return this;
        }

        public Builder addBackground(BackgroundVisual background) {
            this.bg.add(background);
            // If dialogue is present and location is default, apply background name
            try {
                if (this.dialogue != null) {
                    String loc = this.dialogue.getLocation();
                    if (loc == null || Dialogue.DEFAULT_LOCATION.equals(loc)) {
                        if (background != null && background.getBackground() != null
                                && background.getBackground().getName() != null
                                && !background.getBackground().getName().isBlank()) {
                            this.dialogue.setLocation(background.getBackground().getName());
                        }
                    }
                }
            } catch (Exception ex) {
                // ignore
            }
            return this;
        }

        public Builder addCharacter(CharacterVisual character) {
            this.chars.add(character);
            return this;
        }

        public Builder addTempImage(TempImageVisual tempImage) {
            this.tempImages.add(tempImage);
            return this;
        }

        public Builder addEffect(EffectVisual effect) {
            this.effects.add(effect);
            return this;
        }

        public Builder addAudioCommand(AudioCommand audioCommand) {
            this.audioCommands.add(audioCommand);
            return this;
        }

        public Builder isDirty(boolean isDirty) {
            this.isDirty = isDirty;
            return this;
        }

        public Builder preImage(BufferedImage preImage) {
            this.preImage = preImage;
            return this;
        }

        /** 单条记录的结尾停留帧数（{@code null} = 跟随工程级设置） */
        public Builder stayFrames(Integer stayFrames) {
            this.stayFrames = stayFrames;
            return this;
        }

        public Record build() {
            Record record = new Record(uuid, dialogue, camera,
                    bg, chars, tempImages, effects, audioCommands,
                    isDirty, preImage);
            // 直接赋字段而不是走 setter：构造阶段不该再"标脏"一次（isDirty 由 builder 自己决定）
            record.stayFrames = this.stayFrames;
            return record;
        }
    }
}