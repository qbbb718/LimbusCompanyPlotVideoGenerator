import axios from 'axios';
import log from 'electron-log';
import { MyCharacter } from '@types';

// API基础URL
// 后端地址和 API 前缀
export const BASE_URL = 'http://localhost:8081';
export const API_BASE_URL = BASE_URL + '/api';

// 资源访问路径常量（与后端 WebMvcConfig / AppConfig 保持一致）
export const ASSETS_BASE_URL = BASE_URL + '/assets';
export const BACKGROUNDS_ASSETS_URL = ASSETS_BASE_URL + '/backgrounds';
export const CHARACTERS_ASSETS_URL = ASSETS_BASE_URL + '/characters';
export const AUDIOS_ASSETS_URL = ASSETS_BASE_URL + '/audios';
export const EFFECTS_ASSETS_URL = ASSETS_BASE_URL + '/effects';
export const UI_ASSETS_URL = ASSETS_BASE_URL + '/ui';
export const FONTS_ASSETS_URL = ASSETS_BASE_URL + '/fonts';
export const THUMBNAILS_ASSETS_URL = ASSETS_BASE_URL + '/thumbnails';
export const CHARACTER_CARDS_BASE_URL = API_BASE_URL + '/character-card';

// 创建axios实例
const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json'
  }
});

// 检查是否为404错误
const isNotFoundError = (error: any): boolean => {
  return error &&
    typeof error === 'object' &&
    'response' in error &&
    error.response &&
    typeof error.response === 'object' &&
    'status' in error.response &&
    error.response.status === 404;
};

// API服务类
class ApiService {
  // 健康检查
  async healthCheck() {
    try {
      log.info('开始健康检查');
      const response = await apiClient.get('/health');
      log.info('健康检查成功:', response.data);
      return response.data;
    } catch (error) {
      log.error('健康检查失败:', error);
      throw error;
    }
  }

  // 初始化音频系统
  async initAudio() {
    try {
      log.info('开始初始化音频系统');
      const response = await apiClient.get('/init-audio');
      log.info('音频系统初始化成功:', response.data);
      return response.data;
    } catch (error) {
      log.error('初始化音频系统失败:', error);
      throw error;
    }
  }

  // 获取所有记录
  async getRecords() {
    try {
      log.info('开始获取记录列表');
      const response = await apiClient.get('/records');
      log.info('成功获取记录列表，数量:', response.data?.length || 0);
      return response.data;
    } catch (error) {
      log.error('获取记录失败:', error);
      // 如果接口未实现，返回空数组
      if (isNotFoundError(error)) {
        log.warn('记录接口未实现，返回空数组');
        return [];
      }
      throw error;
    }
  }

  // 创建新记录
  async createRecord(recordData: any) {
    try {
      log.info('开始创建记录:', recordData);
      const response = await apiClient.post('/records', recordData);
      log.info('记录创建成功:', response.data);
      return response.data;
    } catch (error) {
      log.error('创建记录失败:', error);
      throw error;
    }
  }

  // 更新记录
  async updateRecord(id: string, recordData: any) {
    try {
      log.info('开始更新记录:', id, recordData);
      const response = await apiClient.put(`/records/${id}`, recordData);
      log.info('记录更新成功:', response.data);
      return response.data;
    } catch (error) {
      log.error('更新记录失败:', error);
      throw error;
    }
  }

  // 删除记录
  async deleteRecord(id: string) {
    try {
      log.info('开始删除记录:', id);
      const response = await apiClient.delete(`/records/${id}`);
      log.info('记录删除成功');
      return response.data;
    } catch (error) {
      log.error('删除记录失败:', error);
      throw error;
    }
  }

  // 获取所有角色
  async getCharacters() {
    try {
      log.info('开始获取角色列表');
      const response = await apiClient.get('/characters');
      log.info('成功获取角色列表，数量:', response.data?.length || 0);
      return response.data;
    } catch (error) {
      log.error('获取角色失败:', error);
      // 如果接口未实现，返回空数组
      if (isNotFoundError(error)) {
        log.warn('角色接口未实现，返回空数组');
        return [];
      }
      throw error;
    }
  }

  // 获取所有背景
  async getBackgrounds() {
    try {
      log.info('开始获取背景列表');
      const response = await apiClient.get('/backgrounds');
      log.info('成功获取背景列表，数量:', response.data?.length || 0);
      return response.data;
    } catch (error) {
      log.error('获取背景失败:', error);
      // 如果接口未实现，返回空数组
      if (isNotFoundError(error)) {
        log.warn('背景接口未实现，返回空数组');
        return [];
      }
      throw error;
    }
  }

  // 获取单个背景
  async getBackground(id: string) {
    try {
      log.info('开始获取背景:', id);
      const response = await apiClient.get(`/backgrounds/${id}`);
      log.info('成功获取背景:', response.data);
      return response.data;
    } catch (error) {
      log.error('获取背景失败:', error);
      throw error;
    }
  }

  // 获取所有音频
  async getAudios() {
    try {
      log.info('开始获取音频列表');
      const response = await apiClient.get('/audios');
      log.info('成功获取音频列表，数量:', response.data?.length || 0);
      return response.data;
    } catch (error) {
      log.error('获取音频失败:', error);
      // 如果接口未实现，返回空数组
      if (isNotFoundError(error)) {
        log.warn('音频接口未实现，返回空数组');
        return [];
      }
      throw error;
    }
  }

  // 文本转记录
  async textToRecords(text: string) {
    try {

      log.info('[ApiService] 开始文本转记录，文本长度:', text.length);
      log.info('[ApiService] 文本预览:', text.substring(0, 100));
      
      const response = await apiClient.post('/text-to-records', { text });
      
      log.info('[ApiService] 后端响应状态:', response.status);
      log.info('[ApiService] 返回的记录数量:', response.data?.length || 0);
      
      if (response.data && response.data.length > 0) {
        log.info('[ApiService] 第一条记录预览:', JSON.stringify(response.data[0], null, 2));
      }
      
      log.info('[ApiService] 文本转记录成功');
      return response.data;
    } catch (error) {
      log.error('[ApiService] 文本转记录失败:', error);
      log.error('[ApiService] 错误详情:', JSON.stringify(error, null, 2));
      // 如果接口未实现，返回模拟数据
      if (isNotFoundError(error)) {
        log.warn('[ApiService] 文本转记录接口未实现，返回模拟数据');
        // 简单的文本解析，返回模拟记录
        const lines = text.split('\n').filter(line => line.trim());
        const mockRecords = lines.map((line, index) => ({
          uuid: `mock-record-${index}`,
          durationFrames: 120,
          dialogue: {
            text: line,
            location: "未知地点",
            speakerC: [],
            speakerName: "未知",
            faction: "未知",
            align: "LEFT" as any,
            speed: 1.0,
            emotion: "NORMAL" as any
          },
          bg: [],
          chars: [],
          effects: [],
          audioCommands: [],
          isDirty: false
        }));
        log.info('[ApiService] 生成的模拟记录数量:', mockRecords.length);
        return mockRecords;
      }
      throw error;
    }
  }

  // 获取应用设置（从后端数据库加载持久化配置）
  async getSettings(): Promise<Record<string, string>> {
    try {
      const response = await apiClient.get('/settings');
      log.info('获取应用设置成功:', response.data);
      return response.data;
    } catch (error) {
      log.error('获取应用设置失败:', error);
      return {};
    }
  }

  // 保存应用设置到后端数据库
  async updateSettings(settings: Record<string, string>): Promise<Record<string, string>> {
    try {
      const response = await apiClient.put('/settings', settings);
      log.info('保存应用设置成功:', response.data);
      return response.data;
    } catch (error) {
      log.error('保存应用设置失败:', error);
      throw error;
    }
  }

  // 素材自检：素材目录在哪、必需素材（ui/effects/字体）是否齐全
  async getAssetDiagnostics(): Promise<{
    /** 数据根目录（素材、数据库、临时工程、日志的父目录），设置页据此显示"资源存储位置" */
    dataRoot?: string;
    /** 数据根目录被覆盖时是什么覆盖的（环境变量 / JVM 参数），未覆盖时为空串 */
    dataRootOverride?: string;
    assetsDir: string;
    assetsDirExists: boolean;
    workingDir: string;
    bundledDir: string;
    bundledAvailable: boolean;
    missing: string[];
    ok: boolean;
  }> {
    try {
      const response = await apiClient.get('/diagnostics/assets');
      return response.data;
    } catch (error) {
      log.error('素材自检失败:', error);
      throw error;
    }
  }

  // 从安装包补齐缺失素材（幂等，可反复点；只补缺失的文件，不覆盖已有素材）
  async repairAssets(): Promise<{
    sync: {
      bundledDir: string;
      targetDir: string;
      bundledAvailable: boolean;
      bundledFiles: number;
      copied: number;
      skipped: number;
      failed: string[];
      copiedFiles: string[];
      note: string;
      ok: boolean;
    };
    diagnostics: {
      assetsDir: string;
      bundledDir: string;
      bundledAvailable: boolean;
      missing: string[];
      ok: boolean;
    };
  }> {
    try {
      const response = await apiClient.post('/diagnostics/assets/sync');
      log.info('素材补齐结果:', response.data);
      return response.data;
    } catch (error) {
      log.error('素材补齐失败:', error);
      throw error;
    }
  }

  /**
   * 问后端"这条记录最终成片有多少帧"。
   *
   * <p>为什么必须问后端：时长公式是 `max(文字, 音频, 动画) + stayFrames`（见
   * RecordDurationCalculator），前端拿不到音频长度、文字动画的逐帧展开规则也不一致，
   * 自己算只会得到一个近似值——预览的播放头就会与成片错位（播到"结尾"其实还有一截）。
   * 结尾停留帧数由后端按"记录自己的 > 工程级 > config 默认值"解析，这里传的是工程级值。
   *
   * <p>接口失败时**不要抛给调用方**：预览能用近似值继续工作，编辑不该被这条请求打断
   * （调用方接住 rejection 后回落到本地近似）。
   *
   * @param record 记录（前端结构，后端按自己的模型反序列化；记录自己的 stayFrames 会被后端优先采用）
   * @param plot 是否剧情模式（人格故事下动画不参与渲染，也就不该撑长时长）
   * @param stayFrames 工程级结尾停留帧数；不传时后端用默认值
   * @returns 总帧数与分项（audio/text/animation/stay）
   */
  async getRecordDuration(
    record: any,
    plot: boolean = true,
    stayFrames?: number,
  ): Promise<{
    frames: number;
    audioFrames: number;
    textFrames: number;
    animationFrames: number;
    stayFrames: number;
    frameRate: number;
  }> {
    const response = await apiClient.post('/records/duration', { record, plot, stayFrames });
    return response.data;
  }

  /**
   * 读后端 config 里的运行期默认值。
   *
   * <p>为什么问后端而不是在前端再抄一份常量：`project.defaultStayFrames` 可以在
   * application*.yml 里改，前端抄的那份一旦对不上，界面显示的"默认值"就是骗人的。
   * 接口失败时**不要抛给调用方**：调用方回落到自己镜像的常量（离线/后端没起也能用）。
   *
   * @returns 结尾停留帧数默认值 / 默认显示速度 / 帧率
   */
  async getConfigDefaults(): Promise<{
    defaultStayFrames: number;
    defaultDialogueSpeed: number;
    frameRate: number;
  }> {
    const response = await apiClient.get('/config/defaults');
    return response.data;
  }

  // 查询视频生成进度
  async getVideoProgress(taskId: string): Promise<{    stage: number;
    current: number;
    total: number;
    message: string;
    completed: boolean;
    error: boolean;
    outputPath: string;
    elapsedMs: number;
    percent: number;
  }> {
    try {
      const response = await apiClient.get(`/generate-video/progress/${taskId}`);
      return response.data;
    } catch (error) {
      log.error('查询视频进度失败:', error);
      throw error;
    }
  }

  // 生成视频（异步 — 返回 taskId，前端轮询进度）
  // layerTypes: 可选的分层导出列表，如 ["FULL", "UI_ONLY", "BACKGROUND_ONLY"]
  // keepTempFiles: 是否保留中间文件，便于下次导出时跳过未修改的 Record
  // projectName: 项目名称，后端作为导出视频文件名前缀（"项目名称_"）
  // plot: 是否剧情模式（全局设置里的"剧情类型"：剧情 true / 人格故事 false）
  // stayFrames: 结尾停留帧数（工程级设置，参与时长计算与片段缓存指纹）
  async generateVideo(
    records: any[],
    outputPath: string,
    width: number,
    height: number,
    frameRate: number = 30,
    layerTypes: string[] = ["FULL"],
    keepTempFiles: boolean = false,
    projectName: string = "",
    plot: boolean = true,
    stayFrames: number = 75,
  ) {
    try {
      const response = await apiClient.post('/generate-video', {
        records,
        outputPath,
        width,
        height,
        frameRate,
        layerTypes,
        keepTempFiles,
        projectName,
        plot,
        stayFrames,
      });
      return response.data;
    } catch (error) {
      console.error('生成视频失败:', error);
      throw error;
    }
  }

  /**
   * 渲染单条记录的预览图
   * 将 Record JSON 发送到后端，由 RenderOfImage.renderPre() 渲染为 PNG 图片。
   * @param record 要渲染的 Record 对象
   * @param width  预览图宽度，默认 1920
   * @param height 预览图高度，默认 1080
   * @param forceRefresh 强制重新渲染（跳过缓存）
   * @param plot   是否剧情模式（与导出视频用同一个 plot：剧情 true / 人格故事 false）
   * @returns blob URL，可直接用于 <img src>。调用方需在组件卸载时调用 URL.revokeObjectURL()
   */
  async getRecordPreview(record: any, width = 1920, height = 1080, forceRefresh = false, plot = true): Promise<string> {
    try {
      const response = await apiClient.post(
        `/records/preview?width=${width}&height=${height}&forceRefresh=${forceRefresh}&plot=${plot}`,
        record,
        { responseType: 'blob' },
      );
      return URL.createObjectURL(response.data);
    } catch (error) {
      console.error('获取记录预览图失败:', error);
      throw error;
    }
  }

  // 添加新角色
  async addCharacter(characterData: any) {
    try {
      const response = await apiClient.post('/characters', characterData);
      return response.data;
    } catch (error) {
      console.error('添加角色失败:', error);
      throw error;
    }
  }

  // 更新角色
  async updateCharacter(id: string, characterData: any) {
    try {
      console.log('开始更新角色，ID:', id);
      console.log('角色数据:', JSON.stringify(characterData, null, 2));

      const response = await apiClient.put(`/characters/${id}`, characterData);
      console.log('更新角色成功，响应数据:', JSON.stringify(response.data, null, 2));
      return response.data;
    } catch (error: any) {
      console.error('更新角色失败，详细信息:');
      console.error('- 错误对象:', error);
      if (error.response) {
        console.error('- 错误状态码:', error.response.status);
        console.error('- 错误状态文本:', error.response.statusText);
        console.error('- 错误响应数据:', error.response.data);
      } else {
        console.error('- 无响应数据，可能是网络错误或请求未发送');
      }
      console.error('- 请求URL:', `/characters/${id}`);
      console.error('- 请求数据:', JSON.stringify(characterData, null, 2));
      throw error;
    }
  }

  // 删除角色
  async deleteCharacter(id: string, deleteFiles: boolean = false) {
    try {
      const response = await apiClient.delete(`/characters/${id}?deleteFiles=${deleteFiles}`);
      return response.data;
    } catch (error) {
      console.error('删除角色失败:', error);
      throw error;
    }
  }

  // 导出角色为 ZIP 文件
  async exportCharacters(characterIds: string[]): Promise<Blob> {
    try {
      const response = await apiClient.post('/characters/export', characterIds, {
        responseType: 'blob',
      });
      return response.data;
    } catch (error) {
      console.error('导出角色失败:', error);
      throw error;
    }
  }

  // 从 ZIP 文件导入角色
  async importCharacters(file: File): Promise<any[]> {
    try {
      const formData = new FormData();
      formData.append('file', file);
      const response = await apiClient.post('/characters/import', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return response.data;
    } catch (error) {
      console.error('导入角色失败:', error);
      throw error;
    }
  }

  // 导出背景为 ZIP 文件（backgroundIds 为空表示导出全部）
  async exportBackgrounds(backgroundIds: string[]): Promise<Blob> {
    try {
      const response = await apiClient.post('/backgrounds/export', backgroundIds, {
        responseType: 'blob',
      });
      return response.data;
    } catch (error) {
      console.error('导出背景失败:', error);
      throw error;
    }
  }

  // 从 ZIP 文件导入背景
  async importBackgrounds(file: File): Promise<any[]> {
    try {
      const formData = new FormData();
      formData.append('file', file);
      const response = await apiClient.post('/backgrounds/import', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return response.data;
    } catch (error) {
      console.error('导入背景失败:', error);
      throw error;
    }
  }

  // 导出音频为 ZIP 文件（audioIds 为空表示导出全部）
  async exportAudios(audioIds: string[]): Promise<Blob> {
    try {
      const response = await apiClient.post('/audios/export', audioIds, {
        responseType: 'blob',
      });
      return response.data;
    } catch (error) {
      console.error('导出音频失败:', error);
      throw error;
    }
  }

  // 从 ZIP 文件导入音频
  async importAudios(file: File): Promise<any[]> {
    try {
      const formData = new FormData();
      formData.append('file', file);
      const response = await apiClient.post('/audios/import', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return response.data;
    } catch (error) {
      console.error('导入音频失败:', error);
      throw error;
    }
  }

  /**
   * 导出全部资源（角色 + 背景 + 音频 + 序列帧动画）为 ZIP 文件。
   *
   * 资源管理页顶部的「导出全部资源」用它：一次打包整库，换机/备份时不用分四次导出。
   */
  async exportAllResources(): Promise<Blob> {
    try {
      const response = await apiClient.post('/resources/export', undefined, {
        responseType: 'blob',
      });
      return response.data;
    } catch (error) {
      console.error('导出全部资源失败:', error);
      throw error;
    }
  }

  /**
   * 导入全部资源（角色 + 背景 + 音频 + 序列帧动画）。
   *
   * 后端也兼容单一类型的资源包（例如把"角色包"直接传到这个接口），
   * 返回各类型实际导入的数量；`warnings` 里是"整体成功、但有几项没进来"的说明
   * （例如资源包里某一套动画坏了）。
   */
  async importAllResources(file: File): Promise<{
    characters: number;
    backgrounds: number;
    audios: number;
    animationClips?: number;
    warnings?: string[];
  }> {
    try {
      const formData = new FormData();
      formData.append('file', file);
      const response = await apiClient.post('/resources/import', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return response.data;
    } catch (error) {
      console.error('导入全部资源失败:', error);
      throw error;
    }
  }

  // 上传立绘图片文件到后端
  // 文件会被保存到角色目录（目录名=characterId）中，命名为 {portraitId}.{ext}
  async uploadPortraitFile(
    characterId: string,
    portraitId: string,
    file: File,
    emotion: string,
  ): Promise<{ imagePath: string; thumbnailPath: string | null }> {
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('portraitId', portraitId);
      formData.append('emotion', emotion);

      const response = await apiClient.post(
        `/characters/${characterId}/portraits/upload`,
        formData,
        {
          headers: {
            'Content-Type': 'multipart/form-data',
          },
        },
      );
      return response.data;
    } catch (error) {
      console.error('上传立绘文件失败:', error);
      throw error;
    }
  }

  // 上传立绘缩略图（前端裁剪后的小图）
  // 后端按 config 保存到 {characters}/{角色拼音}/{characterThumbnailsSubdir}/thumbnail_{portraitId}.png
  // 返回访问 URL 路径（形如 "/assets/characters/{拼音}/thumbnails/thumbnail_{portraitId}.png"），
  // 该路径会存入 DB portrait.thumbnail_path，前端 <img src> 直接拼接 baseUrl 访问。
  async uploadPortraitThumbnail(
    characterId: string,
    portraitId: string,
    formData: FormData,
  ): Promise<string> {
    try {
      const response = await apiClient.post(
        `/characters/${characterId}/portraits/${portraitId}/thumbnail`,
        formData,
        {
          headers: {
            'Content-Type': 'multipart/form-data',
          },
        },
      );
      return response.data;
    } catch (error) {
      console.error('上传立绘缩略图失败:', error);
      throw error;
    }
  }

  /**
   * 渲染"立绘在画面中的效果"预览图（资源管理 → 角色 → 编辑立绘 → 预览）。
   *
   * <p>后端只渲染背景 + 立绘 + 边框 + 界面 UI，不画台词和角色名片。
   * 新立绘还未上传时把 File 放进 formData 的 `file` 字段；已有立绘只传 `imagePath`，
   * 避免预览动作在磁盘上留下多余文件。
   *
   * <p>对比角色用重复的 `compare` 字段传（每个值形如 `立绘ID:水平偏移`，
   * 偏移单位是 1080p 设计画布像素，负数在左），后端按 ID 从素材库读出来一起渲染。
   *
   * @param formData 字段：file? / imagePath? / faceX / faceY / length / adjX / adjY / height / backgroundId / compare*
   * @returns blob URL，可直接用于 <img src>。调用方需在关闭预览时 URL.revokeObjectURL()
   */
  async getPortraitPreview(formData: FormData): Promise<string> {
    try {
      const response = await apiClient.post('/portraits/preview', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        responseType: 'blob',
      });
      return URL.createObjectURL(response.data);
    } catch (error) {
      console.error('获取立绘预览图失败:', error);
      throw error;
    }
  }

  // 添加立绘
  async addPortrait(characterId: string, portraitData: any) {
    try {
      const response = await apiClient.post(`/characters/${characterId}/portraits`, portraitData);
      return response.data;
    } catch (error) {
      console.error('添加立绘失败:', error);
      throw error;
    }
  }

  // 更新立绘
  async updatePortrait(characterId: string, portraitId: string, portraitData: any) {
    try {
      const response = await apiClient.put(`/characters/${characterId}/portraits/${portraitId}`, portraitData);
      return response.data;
    } catch (error) {
      console.error('更新立绘失败:', error);
      throw error;
    }
  }

  // 删除立绘
  async deletePortrait(characterId: string, portraitId: string) {
    try {
      const response = await apiClient.delete(`/characters/${characterId}/portraits/${portraitId}`);
      return response.data;
    } catch (error) {
      console.error('删除立绘失败:', error);
      throw error;
    }
  }

  // 设置默认立绘
  // 立绘可能还没入库（新加的立绘要等角色「保存」才写 portraits 表），
  // 所以把立绘数据一起带上：后端查不到这条记录时会用请求体补写，避免"立绘不存在"。
  async setDefaultPortrait(characterId: string, portraitId: string, portrait?: any) {
    try {
      const response = await apiClient.put(
        `/characters/${characterId}/portraits/${portraitId}/default`,
        portrait,
      );
      return response.data;
    } catch (error) {
      console.error('设置默认立绘失败:', error);
      throw error;
    }
  }

  // 保存立绘显示顺序（资源管理 → 角色 → 立绘列表拖拽排序）
  // 只更新 character_portraits.display_order，不碰默认标记 / 立绘文件 / 名片缓存。
  async reorderPortraits(characterId: string, portraitIds: string[]) {
    try {
      const response = await apiClient.put(
        `/characters/${characterId}/portraits/order`,
        portraitIds,
      );
      return response.data;
    } catch (error) {
      console.error('保存立绘顺序失败:', error);
      throw error;
    }
  }

  // 添加背景
  async addBackground(backgroundData: any) {
    try {
      const response = await apiClient.post('/backgrounds', backgroundData);
      return response.data;
    } catch (error) {
      console.error('添加背景失败:', error);
      throw error;
    }
  }

  // 更新背景
  async updateBackground(id: string, backgroundData: any) {
    try {
      const response = await apiClient.put(`/backgrounds/${id}`, backgroundData);
      return response.data;
    } catch (error) {
      console.error('更新背景失败:', error);
      throw error;
    }
  }

  // 上传背景原图到后端，返回 { filename, imagePath, autoThumbnailPath }
  // 后端保存到 assets/backgrounds 目录，缩略图保存到 assets/backgrounds/thumbnails/
  async uploadBackgroundFile(
    file: File,
    name?: string,
  ): Promise<{ filename: string; imagePath: string; autoThumbnailPath: string }> {
    try {
      const formData = new FormData();
      formData.append('file', file);
      if (name) formData.append('name', name);

      const response = await apiClient.post('/backgrounds/upload', formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });
      return response.data;
    } catch (error) {
      console.error('上传背景原图失败:', error);
      throw error;
    }
  }

  // 上传背景缩略图（前端裁剪后，单独上传）
  async uploadBackgroundThumbnail(id: string, file: File) {
    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await apiClient.post(`/backgrounds/${id}/thumbnail`, formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });
      return response.data;
    } catch (error) {
      console.error('上传背景缩略图失败:', error);
      throw error;
    }
  }

  // ===== 临时素材（NPC、道具等） =====

  /**
   * 上传临时素材到项目文件夹
   * @returns { uuid, imagePath, url }
   */
  async uploadTempImage(file: File): Promise<{ uuid: string; imagePath: string; url: string }> {
    try {
      const formData = new FormData();
      formData.append('file', file);
      const response = await apiClient.post('/temp-images/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      console.log('[ApiService] 临时素材上传成功:', response.data);
      return response.data;
    } catch (error) {
      console.error('[ApiService] 上传临时素材失败:', error);
      throw error;
    }
  }

  /**
   * 删除临时素材文件
   */
  async deleteTempImage(uuid: string): Promise<{ success: boolean }> {
    try {
      const response = await apiClient.delete(`/temp-images/${uuid}`);
      console.log('[ApiService] 临时素材已删除:', uuid);
      return response.data;
    } catch (error) {
      console.error('[ApiService] 删除临时素材失败:', error);
      throw error;
    }
  }

  // ===== 情绪动画（序列帧）素材库 =====

  /**
   * 素材列表（按创建时间倒序）。
   *
   * <p>素材是跨记录复用的：多条记录的立绘可以引用同一套帧序列。
   */
  async listAnimationClips(): Promise<any[]> {
    try {
      const response = await apiClient.get('/animation-clips');
      return response.data ?? [];
    } catch (error) {
      // 列表拿不到不该让编辑器打不开：界面上退化成"没有素材"即可
      console.warn('[ApiService] 获取动画素材列表失败:', error);
      return [];
    }
  }

  /**
   * 从一批图片导入（多选 / 文件夹里全选都走这里）。
   *
   * <p>顺序由后端按文件名**自然排序**决定（`frame_9` 在 `frame_10` 前面），
   * 前端不需要自己排——两边各排一次只会多一处可能不一致的地方。
   *
   * @param options.inferHolds   是否按文件名编号自动推算每帧持续帧数（缺省 true）
   * @param options.maxGapFrames 单张时长上限（帧），超过会被截断并提示
   */
  async importAnimationClips(
    files: File[],
    name?: string,
    options: { inferHolds?: boolean; maxGapFrames?: number } = {},
  ): Promise<{ asset: any; warnings: string[] }> {
    try {
      const formData = new FormData();
      files.forEach((file) => formData.append('files', file));
      if (name && name.trim()) formData.append('name', name.trim());
      // 开关与上限都要显式发：后端默认开，但用户关掉时必须传 false（缺省不能靠后端猜）
      formData.append('inferHolds', options.inferHolds === false ? 'false' : 'true');
      if (typeof options.maxGapFrames === 'number' && Number.isFinite(options.maxGapFrames)) {
        formData.append('maxGapFrames', String(Math.round(options.maxGapFrames)));
      }
      const response = await apiClient.post('/animation-clips/import', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      console.log('[ApiService] 动画素材导入成功:', response.data?.asset?.id);
      return response.data;
    } catch (error) {
      console.error('[ApiService] 导入动画素材失败:', error);
      throw error;
    }
  }

  /**
   * 从一个 zip / `.lcaf` 导入。
   *
   * <p>包里装的东西由后端**自动判断**：一个 `.lcaf`（或一串帧图）→ 一套动画；
   * 装了好几个 `.lcaf`（别人把动画包解压后又重新打成的 zip）→ **逐套**导入。
   * 所以回包既可能是单套也可能是多套：
   * - `assets`：本次进来的每一套（单套时只有一个元素）；
   * - `asset`：最后那套（老回包只有这个字段，界面默认选中它）；
   * - `failures`：整包里坏掉的那几套，逐条形如 `动画「坏的.lcaf」导入失败：…`。
   */
  async importAnimationClipZip(
    file: File,
    name?: string,
    options: { inferHolds?: boolean; maxGapFrames?: number } = {},
  ): Promise<{
    asset: any | null;
    assets?: any[];
    count?: number;
    warnings: string[];
    failures?: string[];
  }> {
    try {
      const formData = new FormData();
      formData.append('file', file);
      if (name && name.trim()) formData.append('name', name.trim());
      formData.append('inferHolds', options.inferHolds === false ? 'false' : 'true');
      if (typeof options.maxGapFrames === 'number' && Number.isFinite(options.maxGapFrames)) {
        formData.append('maxGapFrames', String(Math.round(options.maxGapFrames)));
      }
      const response = await apiClient.post('/animation-clips/import-zip', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return response.data;
    } catch (error) {
      console.error('[ApiService] 导入动画压缩包失败:', error);
      throw error;
    }
  }

  /** 改名 / 改每帧持续帧数（只传要改的字段） */
  async updateAnimationClip(
    id: string,
    patch: { name?: string; frameHolds?: number[] },
  ): Promise<any> {
    try {
      const response = await apiClient.put(
        `/animation-clips/${encodeURIComponent(id)}`,
        patch,
      );
      return response.data;
    } catch (error) {
      console.error('[ApiService] 更新动画素材失败:', error);
      throw error;
    }
  }

  /** 删除素材（不动任何记录；引用它的立绘只是"找不到帧，不画"） */
  async deleteAnimationClip(id: string): Promise<{ success: boolean }> {
    try {
      const response = await apiClient.delete(`/animation-clips/${encodeURIComponent(id)}`);
      return response.data;
    } catch (error) {
      console.error('[ApiService] 删除动画素材失败:', error);
      throw error;
    }
  }

  /**
   * 导出动画文件（`.lcaf`，本质是 zip）。
   *
   * <p>前端先弹系统保存框拿到绝对路径，再由后端直接写盘
   * ——与视频导出同一个模式，不把几十 MB 字节流来回搬过 IPC。
   */
  async exportAnimationClip(
    id: string,
    targetPath: string,
  ): Promise<{ success: boolean; filePath: string; frameCount: number; bytes: number }> {
    try {
      const response = await apiClient.post(
        `/animation-clips/${encodeURIComponent(id)}/export`,
        { targetPath },
      );
      return response.data;
    } catch (error) {
      console.error('[ApiService] 导出动画素材失败:', error);
      throw error;
    }
  }

  /**
   * 第 index 张帧图（0 起）的可直接用于 `<img src>` 的绝对地址。
   *
   * <p>文件名从 1 开始补零到 4 位，与后端 `AnimationClipStore.frameFile` 一致。
   */
  getAnimationClipFrameUrl(clipId: string, index: number): string {
    if (!clipId) return '';
    const fileNumber = Math.max(0, Math.floor(index)) + 1;
    return `${BASE_URL}/assets/animation-clips/${encodeURIComponent(
      clipId,
    )}/frames/${String(fileNumber).padStart(4, '0')}.png`;
  }

  /**
   * 批量导出动画：把选中的几套各写成一个 `.lcaf` 到**同一个目录**。
   *
   * <p>与单套导出一样由后端直接写盘（不把几十 MB 字节流搬过 IPC），
   * 前端只弹一次目录选择框。单套失败不影响其它套，失败原因逐条回在 `failures` 里。
   *
   * @param ids       要导出的素材 id
   * @param targetDir 目标目录（绝对路径）
   */
  async exportAnimationClipsBatch(
    ids: string[],
    targetDir: string,
  ): Promise<{
    count: number;
    targetDir: string;
    files: { id: string; name: string; filePath: string; frameCount: number; bytes: number }[];
    failures: { id: string; name: string; message: string }[];
  }> {
    try {
      const response = await apiClient.post('/animation-clips/export-batch', { ids, targetDir });
      return response.data;
    } catch (error) {
      console.error('[ApiService] 批量导出动画失败:', error);
      throw error;
    }
  }

  // 删除背景（默认连同磁盘文件一起删除）
  async deleteBackground(id: string, deleteFiles: boolean = true) {
    try {
      const response = await apiClient.delete(
        `/backgrounds/${id}?deleteFile=${deleteFiles ? 'true' : 'false'}`,
      );
      return response.data;
    } catch (error) {
      console.error('删除背景失败:', error);
      throw error;
    }
  }

  // 上传音频文件到后端，返回 { filename, path, originalFilename }
  // 后端保存到 {用户数据目录}/assets/audios，path 形如 /assets/audios/xxx.mp3
  async uploadAudioFile(
    file: File,
    name?: string,
  ): Promise<{ filename: string; path: string; originalFilename: string }> {
    try {
      const formData = new FormData();
      formData.append('file', file);
      if (name) formData.append('name', name);

      const response = await apiClient.post('/audios/upload', formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });
      return response.data;
    } catch (error) {
      console.error('上传音频文件失败:', error);
      throw error;
    }
  }

  // 添加音频
  async addAudio(audioData: any) {
    try {
      const response = await apiClient.post('/audios', audioData);
      return response.data;
    } catch (error) {
      console.error('添加音频失败:', error);
      throw error;
    }
  }

  // 更新音频
  async updateAudio(id: string, audioData: any) {
    try {
      const response = await apiClient.put(`/audios/${id}`, audioData);
      return response.data;
    } catch (error) {
      console.error('更新音频失败:', error);
      throw error;
    }
  }

  // 删除音频
  async deleteAudio(id: string) {
    try {
      const response = await apiClient.delete(`/audios/${id}`);
      return response.data;
    } catch (error) {
      console.error('删除音频失败:', error);
      throw error;
    }
  }

  // 导入记录
  async importRecords(file: File) {
    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await apiClient.post('/records/import', formData, {
        headers: {
          'Content-Type': 'multipart/form-data'
        }
      });
      return response.data;
    } catch (error) {
      console.error('导入记录失败:', error);
      throw error;
    }
  }

  // 导出记录
  async exportRecords(records: any[]) {
    try {
      const response = await apiClient.post('/records/export', { records }, {
        responseType: 'blob'
      });
      return response;
    } catch (error) {
      console.error('导出记录失败:', error);
      throw error;
    }
  }

  // ============================================================
  // 资源URL辅助方法（用于构建正确的前端可访问资源路径）
  // 注意：所有方法均对路径段进行URL编码，以支持中文文件名
  // ============================================================

  /**
   * 构建背景图片URL
   * 背景文件统一通过 Spring 静态资源映射 /assets/backgrounds/ 访问
   * DB中存储的 path 可能是以下格式之一：
   *   - 仅文件名：Story_private_room.png
   *   - /assets/backgrounds/xxx.png（新上传格式）
   *   - assets/backgrounds/xxx.png
   *   - ./assets/backgrounds/xxx.png
   * @param pathOrFilename DB中存储的 path 字段
   */
  getBackgroundUrl(pathOrFilename: string): string {
    if (!pathOrFilename) return '';
    // 若是完整的 http(s) 或 blob: 或 data:，直接返回
    if (/^(https?:|blob:|data:)/i.test(pathOrFilename)) return pathOrFilename;
    // 若已包含 /assets/ 前缀，直接拼 base
    if (pathOrFilename.startsWith('/assets/')) {
      return BASE_URL + pathOrFilename;
    }
    // 其他情况当作文件名（或相对 assets/backgrounds 的路径）
    const normalized = pathOrFilename.replace(/\\/g, '/');
    const bgPrefix = 'assets/backgrounds/';
    const bgIdx = normalized.indexOf(bgPrefix);
    if (bgIdx !== -1) {
      return BASE_URL + '/' + normalized.substring(bgIdx);
    }
    // 旧格式：./assets/xxx.png 或 assets/xxx.png
    if (normalized.startsWith('./assets/')) {
      return BASE_URL + normalized.substring(1);
    }
    if (normalized.startsWith('assets/')) {
      return BASE_URL + '/' + normalized;
    }
    // 纯文件名：放到 backgrounds 目录下
    return `${BACKGROUNDS_ASSETS_URL}/${encodeURIComponent(normalized)}`;
  }

  /**
   * 构建背景缩略图URL
   * 新格式统一存储在 /assets/backgrounds/thumbnails/xxx
   * 兼容旧格式 /assets/thumbnails/xxx 或 ./assets/thumbnails/xxx
   * @param pathOrFilename DB中存储的 thumbnailPath 字段
   */
  getBackgroundThumbnailUrl(pathOrFilename: string): string {
    if (!pathOrFilename) return '';
    if (/^(https?:|blob:|data:)/i.test(pathOrFilename)) return pathOrFilename;
    if (pathOrFilename.startsWith('/assets/')) {
      return BASE_URL + pathOrFilename;
    }
    const normalized = pathOrFilename.replace(/\\/g, '/');
    if (normalized.startsWith('./assets/')) {
      return BASE_URL + normalized.substring(1);
    }
    if (normalized.startsWith('assets/')) {
      return BASE_URL + '/' + normalized;
    }
    // 纯文件名：默认看作 backgrounds/thumbnails 下的文件
    return `${BACKGROUNDS_ASSETS_URL}/thumbnails/${encodeURIComponent(normalized)}`;
  }

  /**
   * 构建临时素材（路人/道具）URL
   *
   * 临时素材存在 {数据目录}/projects/temp/images 下，由后端静态映射 /projects/** 对外提供。
   * 记录里 TempImageVisual.imagePath 有两种历史格式：
   *   - 相对路径：./projects/temp/images/{uuid}.png、projects/temp/images/{uuid}.png
   *   - 绝对路径：C:/Users/<用户>/AppData/Roaming/.../projects/temp/images/{uuid}.png
   *     （后端 RuntimePaths 解析出来的就是绝对路径，现存记录基本都是这一种）
   * 绝对路径直接拼到 BASE_URL 后面会得到 http://localhost:8081/C:/...
   * 静态资源映射匹配不上，图片一直 404 —— 属性面板里的临时素材预览因此一直没显示出来。
   * 两种格式统一截到 "projects/" 这一段再拼，都能落到 /projects/temp/images/{uuid}.png。
   *
   * @param pathOrFilename 记录里保存的 imagePath
   * @returns 可直接用于 <img src> 的绝对 URL；空路径返回 ''
   */
  getTempImageUrl(pathOrFilename: string): string {
    if (!pathOrFilename || !pathOrFilename.trim()) return '';
    const raw = pathOrFilename.trim();
    // 已是完整 URL（或 data:/blob:）直接可用
    if (/^(https?:|blob:|data:)/i.test(raw)) return raw;

    const normalized = raw.replace(/\\/g, '/');
    // 只有 projects/ 之后的部分是静态映射认得的；前缀统一写成小写的 projects（映射区分大小写）
    const projectsMatch = /projects\//i.exec(normalized);
    if (projectsMatch) {
      const rest = normalized.substring(projectsMatch.index + projectsMatch[0].length);
      return `${BASE_URL}/projects/${encodeURI(rest)}`;
    }
    // 其它 URL 路径（如 /projects/xxx 不经过上面的分支时）
    if (normalized.startsWith('/')) return BASE_URL + encodeURI(normalized);
    // 纯文件名 / 其它相对路径：按临时素材目录处理
    return `${BASE_URL}/projects/temp/images/${encodeURIComponent(
      this.extractFilename(normalized),
    )}`;
  }

  /**
   * 构建角色名片图片URL
   * @param characterId 角色ID (如 "char_1762360609515")
   */
  getCharacterCardUrl(characterId: string): string {
    if (!characterId) return '';
    return `${CHARACTER_CARDS_BASE_URL}/${encodeURIComponent(characterId)}`;
  }

  /**
   * 用"当前参数"重新渲染一张角色名片图片（资源管理 → 角色 → 名片预览右上角的刷新按钮）。
   *
   * <p>与 {@link getCharacterCardUrl} 的区别：那个地址走后端缓存、并且只能用数据库里
   * 已保存的角色参数；这里把弹窗里正在编辑、可能还没保存的参数直接发给后端即时渲染，
   * 后端不读也不写名片缓存，所以既能立刻看到新名片，也不会污染已保存的名片。
   *
   * @param character 当前编辑中的角色（颜色可以是十六进制字符串；名称为空时后端返回 400）
   * @returns blob URL，可直接用于 <img src>。调用方需在替换/卸载时 URL.revokeObjectURL()
   */
  async renderCharacterCardPreview(character: MyCharacter): Promise<string> {
    // 名片只用到这几项，按白名单传参：立绘、标签等与名片无关的数据不必来回序列化
    const payload = {
      characterID: character.characterID,
      characterName: character.characterName,
      faction: character.faction,
      colorBg: character.colorBg,
      colorText: character.colorText,
      height: character.height,
    };
    try {
      const response = await apiClient.post('/character-card/preview', payload, {
        responseType: 'blob',
      });
      return URL.createObjectURL(response.data);
    } catch (error) {
      console.error('渲染角色名片预览失败:', error);
      throw error;
    }
  }

  /**
   * 构建立绘图片URL
   * 立绘文件存储在 /assets/characters/ 目录下，通过静态资源方式访问
   * 支持传入路径 (如 "assets/characters/格里高尔-face_depressed_L.png")
   * 或仅文件名 (如 "格里高尔-face_depressed_L.png")
   *
   * 关于中文路径说明：
   * - 文件系统层：Windows NTFS完全支持UTF-8中文文件名，后端 Java NIO Files 操作无问题
   * - URL传输层：通过 encodeURIComponent 对中文文件名编码，避免URL解析错误
   * - Spring Boot：默认使用 UTF-8 解码URL路径，WebMvcConfig已正确配置静态资源映射
   *
   * @param pathOrFilename 立绘的完整相对路径或仅文件名
   */
  getPortraitUrl(pathOrFilename: string): string {
    if (!pathOrFilename) return '';
    const filename = this.extractFilename(pathOrFilename);
    const encoded = encodeURIComponent(filename);
    return `${CHARACTERS_ASSETS_URL}/${encoded}`;
  }

  /**
   * 构建立绘缩略图URL
   * @param thumbnailPath 缩略图的相对路径或仅文件名
   */
  getPortraitThumbnailUrl(thumbnailPath: string): string {
    if (!thumbnailPath) return '';
    const filename = this.extractFilename(thumbnailPath);
    const encoded = encodeURIComponent(filename);
    return `${THUMBNAILS_ASSETS_URL}/${encoded}`;
  }

  /**
   * 构建音频文件URL
   * @param audioIdOrPath 音频ID，或音频文件名，或音频的相对路径
   * @param useApiIdMode true: 通过 /api/audios/{id}/file 方式；false: 通过静态资源路径
   */
  getAudioFileUrl(audioIdOrPath: string, useApiIdMode: boolean = false): string {
    if (!audioIdOrPath) return '';
    if (useApiIdMode) {
      return `${API_BASE_URL}/audios/${encodeURIComponent(audioIdOrPath)}/file`;
    }
    const filename = this.extractFilename(audioIdOrPath);
    const encoded = encodeURIComponent(filename);
    return `${AUDIOS_ASSETS_URL}/${encoded}`;
  }

  /**
   * 构建音频播放URL（用于 <audio> 播放已保存的音频记录）。
   *
   * 与 {@link getAudioFileUrl} 的区别：这里会识别"不可用"的路径并明确返回空字符串。
   * 历史数据里的 path 可能是前端早期存的本地绝对路径（如 C:/assets/audios/x.wav），
   * 那种路径在渲染进程里永远取不到文件；若照 {@link getAudioFileUrl} 只取文件名拼接，
   * 会得到一个必然 404 的 URL（C:/... 被当成文件名编码进 URL），
   * 调用方也就无法区分"能播但加载失败"和"根本没有有效文件"。
   *
   * @param pathOrFilename 数据库中保存的音频 path
   * @returns 可播放的绝对 URL；路径不可用时返回 ''
   */
  getAudioPlaybackUrl(pathOrFilename: string): string {
    if (!pathOrFilename || !pathOrFilename.trim()) return '';

    const raw = pathOrFilename.trim();

    // 已是完整 URL
    if (/^(https?:|blob:|data:)/i.test(raw)) return raw;

    // 盘符绝对路径（Windows）：浏览器/渲染进程无法访问本地磁盘，视为不可用
    if (/^[a-zA-Z]:[\\/]/.test(raw)) return '';

    const normalized = raw.replace(/\\/g, '/');

    // 已带 /assets/ 前缀（后端保存的标准形式）
    if (normalized.startsWith('/assets/')) {
      return BASE_URL + encodeURI(normalized);
    }
    // ./assets/... 或 assets/...
    if (normalized.startsWith('./assets/')) {
      return BASE_URL + encodeURI(normalized.substring(1));
    }
    if (normalized.startsWith('assets/')) {
      return BASE_URL + '/' + encodeURI(normalized);
    }
    // 纯文件名 → 音频目录下
    return `${AUDIOS_ASSETS_URL}/${encodeURIComponent(this.extractFilename(normalized))}`;
  }

  /**
   * 构建特效资源URL
   * @param filename 特效文件名
   */
  getEffectUrl(filename: string): string {
    if (!filename) return '';
    const encoded = encodeURIComponent(this.extractFilename(filename));
    return `${EFFECTS_ASSETS_URL}/${encoded}`;
  }

  /**
   * 构建UI资源URL
   * @param filename UI资源文件名
   */
  getUiAssetUrl(filename: string): string {
    if (!filename) return '';
    const encoded = encodeURIComponent(this.extractFilename(filename));
    return `${UI_ASSETS_URL}/${encoded}`;
  }

  /**
   * 构建字体资源URL
   *
   * <p>字体在 {@code assets/fonts} 下（与后端 FontLoader 读同一份）。
   * 目前只有预览播放时的台词层用它（见 `preview/previewAssets.ts` 的 DIALOGUE_FONT_URL）：
   * 那份中文字体有 23MB，由前端用 CSS Font Loading API 按需加载，不走 CSS @font-face。
   *
   * @param filename 字体文件名（可以带目录，只取最后一段）
   */
  getFontAssetUrl(filename: string): string {
    if (!filename) return '';
    const encoded = encodeURIComponent(this.extractFilename(filename));
    return `${FONTS_ASSETS_URL}/${encoded}`;
  }

  // ============================================================
  // 内部辅助方法
  // ============================================================

  /**
   * 从完整路径中提取仅文件名部分
   * 支持以下输入格式：
   * - "文件名.png" → "文件名.png"
   * - "assets/characters/文件名.png" → "文件名.png"
   * - "assets\\characters\\文件名.png" → "文件名.png"
   * - "./assets/characters/文件名.png" → "文件名.png"
   */
  private extractFilename(pathOrFilename: string): string {
    if (!pathOrFilename) return '';
    const normalized = pathOrFilename.replace(/\\/g, '/');
    const lastSlashIndex = normalized.lastIndexOf('/');
    if (lastSlashIndex === -1) return normalized;
    return normalized.substring(lastSlashIndex + 1);
  }
}

// 导出单例
const apiServiceInstance = new ApiService();
export default apiServiceInstance;
