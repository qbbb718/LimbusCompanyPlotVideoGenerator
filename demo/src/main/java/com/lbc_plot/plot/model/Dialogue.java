package com.lbc_plot.plot.model;

import java.util.ArrayList;
import java.util.List;

import com.fasterxml.jackson.annotation.*;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import com.lbc_plot.config.ProjectConfig;
import com.lbc_plot.render.video.CharacterRef;
import com.lbc_plot.resource.model.MyCharacter;

/**
 * 对话内容类
 */
@JsonIgnoreProperties(ignoreUnknown = true)
@JsonDeserialize(builder = Dialogue.Builder.class)
public class Dialogue {
    // 常量定义
    public static final String DEFAULT_NARRATOR = "旁白";
    public static final String DEFAULT_TEXT = "...";
    public static final String DEFAULT_LOCATION = "default";
    public static final String DEFAULT_FACTION = "中立";

    // 枚举类型
    public enum Align {
        LEFT, CENTER
    }

    public enum Emotion {
        NORMAL, HAPPY, ANGRY, SAD, SURPRISED, CONFUSED, NERVOUS, BLUSH, HURT;

        /**
         * 大小写不敏感反序列化，兼容前端传入的小写值 (如 "normal", "happy")
         */
        @com.fasterxml.jackson.annotation.JsonCreator
        public static Emotion fromString(String value) {
            if (value == null)
                return NORMAL;
            try {
                return Emotion.valueOf(value.toUpperCase());
            } catch (IllegalArgumentException e) {
                return NORMAL; // 无法识别时回退到 NORMAL
            }
        }
    }

    // 成员变量
    private String text; // 具体文本
    private String location; // 场景地点
    private List<CharacterRef> speakerC; // 说话人列表
    private String speakerName; // 说话人名字
    private String faction; // 所属阵营
    private Align align; // 对齐方式
    private int speed; // 文字显示速度的修改值
    private Emotion emotion; // 情绪

    // 自由文本（说话人类型）
    private boolean freeText; // true: 说话人不上屏，对话内容以旁白字体/字号居中显示
    private boolean bold; // 自由文本：加粗
    private boolean italic; // 自由文本：斜体
    private boolean hideUI = true; // 自由文本：隐藏UI（默认勾选，跳过对话框/名片/地点等UI层）
    private String freeTextColor; // 自由文本：文字颜色（#RRGGBB / #AARRGGBB；为空时用默认文字颜色）
    private int freeTextFontSize = ProjectConfig.DIALOGUE_FONT_SIZE; // 自由文本：字号（设计画布像素）
    private int freeTextX; // 自由文本：文字中心相对画面中心的 X 偏移（设计画布像素）
    private int freeTextY; // 自由文本：文字中心相对画面中心的 Y 偏移（设计画布像素）

    // 临时名片（手填说话人名字、speakerC 为空时由前端/渲染端生成）的自定义颜色
    private String tempCardColorText; // 文字颜色（#RRGGBB；为空/非法时用默认文字颜色）
    private String tempCardColorBg; // 背景颜色（#RRGGBB；为空/非法时用默认背景颜色）

    // TODO
    //

    // Getter 和 Setter 方法
    public String getText() {
        return text;
    }

    public void setText(String text) {
        String normalized = normalizeText(text);
        this.text = (normalized == null || normalized.isEmpty()) ? DEFAULT_TEXT : normalized;
    }

    public String getLocation() {
        return location;
    }

    public void setLocation(String location) {
        this.location = (location == null || location.trim().isEmpty()) ? DEFAULT_LOCATION : location.trim();
    }

    public List<CharacterRef> getSpeakerC() {
        return new ArrayList<>(speakerC);
    }

    public void setSpeakerC(List<CharacterRef> speakerC) {
        this.speakerC = (speakerC == null) ? new ArrayList<>() : new ArrayList<>(speakerC);
        // 旁白强制单人说话
        if (this.speakerName.equals(DEFAULT_NARRATOR) && this.speakerC.size() > 1) {
            this.speakerC = List.of(this.speakerC.get(0));
        }
    }

    public void addSpeaker(CharacterRef characterRef) {
        if (characterRef != null) {
            if (this.speakerName.equals(DEFAULT_NARRATOR) && !this.speakerC.isEmpty()) {
                return; // 旁白只能有一个说话人
            }
            this.speakerC.add(characterRef);
        }
    }

    public String getSpeakerName() {
        return speakerName;
    }

    public void setSpeakerName(String speaker) {
        this.speakerName = (speaker == null || speaker.trim().isEmpty())
                ? (this.speakerC.isEmpty() ? DEFAULT_NARRATOR : this.speakerC.get(0).getCharacterName())
                : speaker.trim();
        // 如果设置为旁白，调整对齐方式
        if (this.speakerName.equals(DEFAULT_NARRATOR)) {
            this.align = Align.CENTER;
            // 旁白强制单人说话
            if (this.speakerC.size() > 1) {
                this.speakerC = List.of(this.speakerC.get(0));
            }
        }
    }

    public String getFaction() {
        return faction;
    }

    public void setFaction(String faction) {
        this.faction = (faction == null || faction.trim().isEmpty())
                ? (this.speakerC.isEmpty() ? DEFAULT_FACTION : this.speakerC.get(0).getFaction())
                : faction.trim();
    }

    public Align getAlign() {
        return align;
    }

    public void setAlign(Align align) {
        this.align = (align == null) ? (this.speakerName.equals(DEFAULT_NARRATOR) ? Align.CENTER : Align.LEFT) : align;
    }

    public int getSpeed() {
        return speed;
    }

    public void setSpeed(int speed) {
        this.speed = speed;
    }

    public Emotion getEmotion() {
        return emotion;
    }

    public void setEmotion(Emotion emotion) {
        this.emotion = (emotion == null) ? Emotion.NORMAL : emotion;
    }

    /**
     * 是否为"自由文本"说话人类型。
     *
     * <p>自由文本不带角色名片：说话人不上屏，对话内容改为以旁白字体/字号在画面水平与垂直中心显示。
     */
    public boolean isFreeText() {
        return freeText;
    }

    public void setFreeText(boolean freeText) {
        this.freeText = freeText;
    }

    /** 自由文本：是否加粗。非自由文本模式下不参与渲染。 */
    public boolean isBold() {
        return bold;
    }

    public void setBold(boolean bold) {
        this.bold = bold;
    }

    /** 自由文本：是否斜体。非自由文本模式下不参与渲染。 */
    public boolean isItalic() {
        return italic;
    }

    public void setItalic(boolean italic) {
        this.italic = italic;
    }

    /**
     * 自由文本：是否隐藏UI（默认 true）。
     *
     * <p>勾选后整层UI（对话框 / 说话人名片 / 地点牌）都不渲染，画面只保留背景、立绘与居中文本。
     * 仅在 {@link #isFreeText()} 为 true 时生效。
     */
    public boolean isHideUI() {
        return hideUI;
    }

    public void setHideUI(boolean hideUI) {
        this.hideUI = hideUI;
    }

    /**
     * 自由文本：文字颜色（十六进制字符串，如 {@code #FBDBB3}）。
     *
     * <p>为空或非法时渲染使用 {@link ProjectConfig#DEFAULT_TEXT_COLOR}，所以旧工程/未设置颜色的记录
     * 仍与旁白颜色一致。未设置时 JSON 里不写出该字段，避免普通对话的工程文件变啰嗦。
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public String getFreeTextColor() {
        return freeTextColor;
    }

    public void setFreeTextColor(String freeTextColor) {
        this.freeTextColor = freeTextColor;
    }

    /**
     * 自由文本：字号（设计画布像素）。
     *
     * <p>默认与旁白一致（{@link ProjectConfig#DIALOGUE_FONT_SIZE}）；配置为 0/负数时渲染回退默认字号。
     */
    public int getFreeTextFontSize() {
        return freeTextFontSize;
    }

    public void setFreeTextFontSize(int freeTextFontSize) {
        this.freeTextFontSize = freeTextFontSize;
    }

    /** 实际用于渲染的字号：非法值（<=0）回退到默认字号，旧工程也能正常显示。 */
    @JsonIgnore
    public int getEffectiveFreeTextFontSize() {
        return freeTextFontSize > 0 ? freeTextFontSize : ProjectConfig.DIALOGUE_FONT_SIZE;
    }

    /**
     * 自由文本：文字中心相对画面中心的 X 偏移（设计画布像素，正数向右）。
     *
     * <p>0 表示水平居中；渲染时锚点 = {@link ProjectConfig#FREE_TEXT_CENTER_X} + 本值。
     */
    public int getFreeTextX() {
        return freeTextX;
    }

    public void setFreeTextX(int freeTextX) {
        this.freeTextX = freeTextX;
    }

    /**
     * 自由文本：文字中心相对画面中心的 Y 偏移（设计画布像素，正数向下）。
     *
     * <p>0 表示垂直居中；渲染时锚点 = {@link ProjectConfig#FREE_TEXT_CENTER_Y} + 本值。
     */
    public int getFreeTextY() {
        return freeTextY;
    }

    public void setFreeTextY(int freeTextY) {
        this.freeTextY = freeTextY;
    }

    /**
     * 临时名片：文字颜色（十六进制字符串，如 {@code #FBDBB3}）。
     *
     * <p>只有说话人引用 {@code speakerC} 为空、由 {@code speakerName} 现场生成临时名片时才参与渲染。
     * 为空或非法时渲染使用 {@link ProjectConfig#DEFAULT_TEXT_COLOR}；未设置时 JSON 里不写出该字段，
     * 旧工程保持不变。
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public String getTempCardColorText() {
        return tempCardColorText;
    }

    public void setTempCardColorText(String tempCardColorText) {
        this.tempCardColorText = tempCardColorText;
    }

    /**
     * 临时名片：背景颜色（十六进制字符串，如 {@code #4C361F}）。
     *
     * <p>为空或非法时渲染使用 {@link ProjectConfig#DEFAULT_BG_COLOR}。
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public String getTempCardColorBg() {
        return tempCardColorBg;
    }

    public void setTempCardColorBg(String tempCardColorBg) {
        this.tempCardColorBg = tempCardColorBg;
    }

    /**
     * NLP分析情绪 - 简单实现
     */
    public Emotion emotionNLP() {
        if (text == null || text.isEmpty()) {
            return Emotion.NORMAL;
        }

        String lowerText = text.toLowerCase();
        // 先检测强烈标点（多个感叹号或问号倾向于惊讶/生气/紧张）
        int exclam = countChar(lowerText, '!');
        int qmark = countChar(lowerText, '?');
        int ellipses = countSubstring(lowerText, "...");

        if (exclam >= 2) {
            // 多个叹号更可能是生气或惊讶，使用关键词进一步判定
            if (lowerText.contains("生气") || lowerText.contains("愤怒") || lowerText.contains("可恶")) {
                return Emotion.ANGRY;
            }
            if (lowerText.contains("开心") || lowerText.contains("哈哈") || lowerText.contains("好耶")) {
                return Emotion.HAPPY;
            }
            return Emotion.SURPRISED;
        }

        if (qmark >= 2) {
            return Emotion.CONFUSED;
        }

        // 直接关键词匹配（中文扩展）
        if (containsAny(lowerText, "开心", "高兴", "快乐", "喜悦", "哈哈", "嘻嘻", "好可爱", "好棒", "太棒了")) {
            return Emotion.HAPPY;
        }
        if (containsAny(lowerText, "生气", "愤怒", "可恶", "混蛋", "气死", "讨厌")) {
            return Emotion.ANGRY;
        }
        if (containsAny(lowerText, "悲伤", "难过", "哭泣", "眼泪", "伤心", "难受", "呜呜")) {
            return Emotion.SAD;
        }
        if (containsAny(lowerText, "惊讶", "吃惊", "天哪", "什么", "居然", "竟然", "哇")) {
            return Emotion.SURPRISED;
        }
        if (containsAny(lowerText, "困惑", "疑惑", "为什么", "怎么回事", "搞不清楚")) {
            return Emotion.CONFUSED;
        }
        if (containsAny(lowerText, "紧张", "害怕", "担心", "怕", "心跳")) {
            return Emotion.NERVOUS;
        }
        if (containsAny(lowerText, "脸红", "害羞", "不好意思", "羞涩", "羞耻")) {
            return Emotion.BLUSH;
        }
        if (containsAny(lowerText, "受伤", "疼痛", "痛", "好痛", "哎哟", "伤口")) {
            return Emotion.HURT;
        }

        // 英文短语支持（基础）
        if (containsAny(lowerText, "happy", "glad", "joy", "lol", "haha")) {
            return Emotion.HAPPY;
        }
        if (containsAny(lowerText, "angry", "mad", "furious", "damn", "shit")) {
            return Emotion.ANGRY;
        }
        if (containsAny(lowerText, "sad", "sorry", "sorry to", "cry")) {
            return Emotion.SAD;
        }
        if (containsAny(lowerText, "wow", "surprised", "what the", "oh my")) {
            return Emotion.SURPRISED;
        }
        if (containsAny(lowerText, "confused", "puzzled", "huh", "what?")) {
            return Emotion.CONFUSED;
        }
        if (containsAny(lowerText, "nervous", "scared", "afraid", "worried")) {
            return Emotion.NERVOUS;
        }

        // 省略号和单问号视为犹豫/困惑的轻度信号
        if (ellipses > 0 || qmark == 1) {
            return Emotion.CONFUSED;
        }

        return Emotion.NORMAL;
    }

    private static int countChar(String s, char c) {
        int cnt = 0;
        for (int i = 0; i < s.length(); i++) {
            if (s.charAt(i) == c)
                cnt++;
        }
        return cnt;
    }

    private static int countSubstring(String s, String sub) {
        int idx = 0, cnt = 0;
        while ((idx = s.indexOf(sub, idx)) >= 0) {
            cnt++;
            idx += sub.length();
        }
        return cnt;
    }

    private static boolean containsAny(String s, String... tokens) {
        for (String t : tokens) {
            if (s.contains(t))
                return true;
        }
        return false;
    }

    /**
     * 渲染到画面 - 文字自动换行
     */
    public void apply() {
        // 这里调用你之前写的文字渲染方法
        try {
            // 假设你有一个渲染器实例
            // textRenderer.addTextLayer(this.text, this.getSpeakerCharacter());

            // 或者使用你之前写的 addTextLayer 方法
            // addTextLayer(this.text, this.getSpeakerCharacter());

            System.out.println("渲染对话: " + this);

        } catch (Exception e) {
            System.err.println("渲染对话失败: " + e.getMessage());
        }
    }

    /**
     * 获取主要的说话人角色（第一个）
     */
    @JsonIgnore
    public CharacterRef getSpeakerCharacter() {
        return speakerC != null && !speakerC.isEmpty() ? speakerC.get(0) : null;
    }

    /**
     * 判断是否为旁白
     */
    @JsonIgnore
    public boolean isNarrator() {
        return DEFAULT_NARRATOR.equals(speakerName);
    }

    @Override
    public String toString() {
        return String.format("Dialogue{location='%s', speaker='%s', text='%s', emotion=%s, freeText=%s}",
                location, speakerName, text, emotion, freeText);
    }

    /**
     * 私有构造函数 - 只能通过Builder创建
     */
    private Dialogue(Builder builder) {
        // 应用Builder的参数
        this.text = builder.text;
        this.location = builder.location;
        this.speakerC = builder.speakerC;
        this.speakerName = builder.speakerName;
        this.faction = builder.faction;
        this.align = builder.align;
        this.speed = builder.speed;
        this.emotion = builder.emotion;
        this.freeText = builder.freeText;
        this.bold = builder.bold;
        this.italic = builder.italic;
        this.hideUI = builder.hideUI;
        this.freeTextColor = builder.freeTextColor;
        this.freeTextFontSize = builder.freeTextFontSize;
        this.freeTextX = builder.freeTextX;
        this.freeTextY = builder.freeTextY;
        this.tempCardColorText = builder.tempCardColorText;
        this.tempCardColorBg = builder.tempCardColorBg;

        // 应用智能默认值逻辑
        applySmartDefaults();
    }

    /**
     * 规范化对话内容：统一换行符为 '\n'，去掉首尾空白，<b>保留内部换行</b>。
     *
     * <p>"对话内容"支持用户手打换行（剧情编辑 → 文本 → 对话内容），渲染端按 '\n' 分段。
     * 这里必须做两件事：
     * <ol>
     *   <li><b>统一换行符</b>：前端 textarea 提交的本来就是 '\n'，但工程文件可能是外部工具存的
     *       CRLF。渲染只认 '\n'，不统一的话 '\r' 会变成一个"看不见的字符"——打字动画多停一帧，
     *       个别字体下还可能画成方块；</li>
     *   <li><b>只去掉首尾空白</b>：内部换行是用户的有效内容，不能被压掉；开头/结尾的空行
     *       对画面没有意义（且会让文字块莫名偏上），顺带在这里清掉。</li>
     * </ol>
     */
    private static String normalizeText(String text) {
        if (text == null) {
            return null;
        }
        return text.replace("\r\n", "\n").replace('\r', '\n').trim();
    }

    /**
     * 应用智能默认值逻辑
     */
    private void applySmartDefaults() {
        // 文本和地点默认值
        this.text = normalizeText(this.text);
        if (this.text == null || this.text.isEmpty()) {
            this.text = DEFAULT_TEXT;
        }
        this.location = (location == null || location.trim().isEmpty()) ? DEFAULT_LOCATION : location.trim();

        // 说话人列表默认值
        this.speakerC = (speakerC == null) ? new ArrayList<>() : new ArrayList<>(speakerC);

        // 说话人名字智能设置
        if (speakerName == null || speakerName.trim().isEmpty()) {
            this.speakerName = this.speakerC.isEmpty() ? DEFAULT_NARRATOR : this.speakerC.get(0).getCharacterName();
        } else {
            this.speakerName = speakerName.trim();
        }

        // 阵营智能设置
        if (faction == null || faction.trim().isEmpty()) {
            this.faction = this.speakerC.isEmpty() ? DEFAULT_FACTION : this.speakerC.get(0).getFaction();
        } else {
            this.faction = faction.trim();
        }

        // 对齐方式智能设置
        if (align == null) {
            this.align = this.speakerName.equals(DEFAULT_NARRATOR) ? Align.CENTER : Align.LEFT;
        }

        // 情绪默认值
        if (emotion == null) {
            this.emotion = Emotion.NORMAL;
        }

        // 旁白强制单人说话
        if (this.speakerName.equals(DEFAULT_NARRATOR) && this.speakerC.size() > 1) {
            this.speakerC = List.of(this.speakerC.get(0)); // 只保留第一个
        }
    }

    /**
     * Builder静态内部类
     */
    public static class Builder {
        // Builder中的参数（与Dialogue类对应）
        @JsonProperty
        private String text;
        @JsonProperty
        private String location;
        @JsonProperty
        private List<CharacterRef> speakerC;
        @JsonProperty
        private String speakerName;
        @JsonProperty
        private String faction;
        @JsonProperty
        private Align align = Align.LEFT; // 默认左对齐
        @JsonProperty
        private int speed;
        @JsonProperty
        private Emotion emotion;

        // 自由文本（说话人类型）相关字段。hideUI 默认勾选，旧工程 JSON 里没有该字段时也按"隐藏UI"处理。
        @JsonProperty
        private boolean freeText;
        @JsonProperty
        private boolean bold;
        @JsonProperty
        private boolean italic;
        @JsonProperty
        private boolean hideUI = true;
        @JsonProperty
        private String freeTextColor;
        @JsonProperty
        private int freeTextFontSize = ProjectConfig.DIALOGUE_FONT_SIZE;
        @JsonProperty
        private int freeTextX;
        @JsonProperty
        private int freeTextY;
        // 临时名片的自定义颜色（为空/非法时渲染回退默认色）
        @JsonProperty
        private String tempCardColorText;
        @JsonProperty
        private String tempCardColorBg;

        /**
         * Builder构造函数
         */
        public Builder() {
            // 可以设置一些默认值
            this.speed = ProjectConfig.DEFAULT_DIALOGUE_SPEED;
            this.emotion = Emotion.NORMAL;
        }

        // 链式设置方法
        public Builder text(String text) {
            this.text = text;
            return this;
        }

        public Builder location(String location) {
            this.location = location;
            return this;
        }

        public Builder speakerC(List<CharacterRef> speakerC) {
            this.speakerC = speakerC;
            return this;
        }

        public Builder addSpeaker(CharacterRef characterRef) {
            if (this.speakerC == null) {
                this.speakerC = new ArrayList<>();
            }
            this.speakerC.add(characterRef);

            // 自动设置关联属性
            if (characterRef != null) {
                this.speakerName = characterRef.getCharacterName();
                this.faction = characterRef.getFaction();
            }
            return this;
        }

        public Builder speakerName(String speakerName) {
            this.speakerName = speakerName;
            return this;
        }

        public Builder faction(String faction) {
            this.faction = faction;
            return this;
        }

        public Builder align(Align align) {
            this.align = align;
            return this;
        }

        public Builder speed(int speed) {
            this.speed = speed;
            return this;
        }

        public Builder emotion(Emotion emotion) {
            this.emotion = emotion;
            return this;
        }

        /** 说话人类型：自由文本（说话人不上屏，对话内容居中显示） */
        public Builder freeText(boolean freeText) {
            this.freeText = freeText;
            return this;
        }

        /** 自由文本：加粗 */
        public Builder bold(boolean bold) {
            this.bold = bold;
            return this;
        }

        /** 自由文本：斜体 */
        public Builder italic(boolean italic) {
            this.italic = italic;
            return this;
        }

        /** 自由文本：隐藏UI（默认勾选） */
        public Builder hideUI(boolean hideUI) {
            this.hideUI = hideUI;
            return this;
        }

        /** 自由文本：文字颜色（#RRGGBB / #AARRGGBB；null 表示用默认文字颜色） */
        public Builder freeTextColor(String freeTextColor) {
            this.freeTextColor = freeTextColor;
            return this;
        }

        /** 自由文本：字号（设计画布像素） */
        public Builder freeTextFontSize(int freeTextFontSize) {
            this.freeTextFontSize = freeTextFontSize;
            return this;
        }

        /** 自由文本：文字中心相对画面中心的 X 偏移（设计画布像素） */
        public Builder freeTextX(int freeTextX) {
            this.freeTextX = freeTextX;
            return this;
        }

        /** 自由文本：文字中心相对画面中心的 Y 偏移（设计画布像素） */
        public Builder freeTextY(int freeTextY) {
            this.freeTextY = freeTextY;
            return this;
        }

        /** 临时名片：文字颜色（#RRGGBB；null 表示用默认文字颜色） */
        public Builder tempCardColorText(String tempCardColorText) {
            this.tempCardColorText = tempCardColorText;
            return this;
        }

        /** 临时名片：背景颜色（#RRGGBB；null 表示用默认背景颜色） */
        public Builder tempCardColorBg(String tempCardColorBg) {
            this.tempCardColorBg = tempCardColorBg;
            return this;
        }

        /**
         * 构建Dialogue对象
         */
        public Dialogue build() {
            return new Dialogue(this);
        }
    }

    /**
     * 静态工厂方法创建Builder
     */
    public static Builder builder() {
        return new Builder();
    }

}