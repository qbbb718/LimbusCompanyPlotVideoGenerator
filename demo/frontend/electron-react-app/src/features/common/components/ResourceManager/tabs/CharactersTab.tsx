import React, { useMemo, useState, useRef, useEffect } from "react";
import { MyCharacter, Portrait } from "@types";
import ApiService from "@services/ApiService";
import { AppConfig } from "@root/features/common/config/appConfig";
import { getDefaultPortrait } from "@features/common/utils/portraitUtils";
import {
  downloadBlob,
  describeTransferError,
  zipFileName,
} from "@features/common/utils/resourceTransfer";
import { collectTagNames } from "@features/common/utils/tagSuggestions";
import TagChip from "@features/common/components/TagChip";
import "../ResourceManager.css";
import PortraitModal from "./PortraitModal";
import CharacterDetailModal from "./CharacterDetailModal";
import CharacterAvatar from "./CharacterDetailModal/CharacterAvatar";
import { askConfirm } from "@features/common/components/ConfirmDialog";

interface CharactersTabProps {
  /** 当前显示的角色（可能被搜索条件过滤过） */
  characters: MyCharacter[];
  selectedCharacter: MyCharacter | null;
  setSelectedCharacter: (character: MyCharacter | null) => void;
  searchTerm: string;
  setSearchTerm: (term: string) => void;
  openResourceFolder: (
    resourceType: "characters" | "backgrounds" | "audios",
  ) => void;
  setCharacters: (characters: MyCharacter[]) => void;
  /**
   * 未经搜索过滤的完整角色列表。
   *
   * <p>两个用途，都关系到"标签"这件事的正确性：
   * <ol>
   *   <li>标签下拉要展示<b>系统里所有</b>已有标签，不能只统计搜索结果里那几个角色；</li>
   *   <li>保存 / 删除角色时按完整列表做增删改。以前用过滤后的 `characters` 回写，
   *       搜索框里留着关键词保存一次，其它角色就会从界面状态里消失。</li>
   * </ol>
   * 不传时退回使用 `characters`（单独渲染本组件的单测场景）。
   */
  allCharacters?: MyCharacter[];
}

/**
 * 角色标签页组件
 * 用于展示、添加、编辑和管理角色信息
 */
const CharactersTab: React.FC<CharactersTabProps> = ({
  characters, // 角色列表数据（可能已按搜索词过滤）
  selectedCharacter, // 当前选中的角色
  setSelectedCharacter, // 设置选中角色的函数
  searchTerm,
  setSearchTerm, // 设置搜索关键词的函数
  openResourceFolder, // 打开资源文件夹的函数
  setCharacters,
  allCharacters,
}) => {
  /**
   * 写回状态时使用的完整角色列表。
   *
   * <p>不能用 `characters`：它可能是搜索过滤后的子集，拿它回写会把没被搜索命中的
   * 角色从界面状态里删掉（刷新后才回来）。见 CharactersTabProps.allCharacters 的说明。
   */
  const updateBase = allCharacters ?? characters;

  /**
   * 系统里出现过的全部标签：标签输入框的下拉候选。
   *
   * <p>从完整角色列表汇总（去重、忽略大小写、按名称排序）。放进 useMemo，
   * 避免每次输入 / 渲染都重算一遍可能上百个标签。
   */
  const knownTags = useMemo(() => collectTagNames(updateBase), [updateBase]);

  // 控制角色详情弹窗的显示状态
  const [showCharacterModal, setShowCharacterModal] = useState(false);
  const [showPortraitModal, setShowPortraitModal] = useState(false);
  const [editingCharacter, setEditingCharacter] = useState<MyCharacter | null>(
    null,
  );
  const [editingPortrait, setEditingPortrait] = useState<Portrait | null>(null);
  const importFileRef = useRef<HTMLInputElement>(null);

  // 导出多选状态
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedExportIds, setSelectedExportIds] = useState<Set<string>>(new Set());
  const selectAllRef = useRef<HTMLInputElement>(null);

  // 退出选择模式时清空勾选
  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedExportIds(new Set());
  };

  // 全选复选框的 indeterminate（半选）状态
  useEffect(() => {
    if (selectAllRef.current) {
      const count = selectedExportIds.size;
      selectAllRef.current.indeterminate =
        count > 0 && count < characters.length;
    }
  }, [selectedExportIds, characters.length]);

  // 角色列表或搜索词变化时清除多选
  useEffect(() => {
    setSelectedExportIds(new Set());
  }, [characters.length, searchTerm]);

  // 日志函数
  const log = (message: string, data?: any) => {
    console.log(`[CharactersTab] ${message}`, data);
  };

  /** 切换单个角色的导出勾选状态 */
  const toggleExportSelect = (characterId: string) => {
    setSelectedExportIds((prev) => {
      const next = new Set(prev);
      if (next.has(characterId)) {
        next.delete(characterId);
      } else {
        next.add(characterId);
      }
      return next;
    });
  };

  /** 全选/取消全选（仅作用于当前可见角色） */
  const toggleSelectAll = () => {
    const allSelected = characters.every((c) => selectedExportIds.has(c.characterID));
    if (allSelected) {
      setSelectedExportIds(new Set());
    } else {
      setSelectedExportIds(new Set(characters.map((c) => c.characterID)));
    }
  };

  /** 导出角色 — 优先导出勾选的角色，无勾选时导出全部 */
  const handleExportCharacters = async () => {
    try {
      const ids = selectedExportIds.size > 0
        ? Array.from(selectedExportIds)
        : characters.map((c) => c.characterID);
      if (ids.length === 0) {
        alert("没有可导出的角色");
        return;
      }
      log("导出角色", ids);
      const blob = await ApiService.exportCharacters(ids);
      // 触发浏览器下载（文件名与"背景/音频"导出保持一致：类型_日期.zip）
      downloadBlob(blob, zipFileName("characters"));
      alert(`成功导出 ${ids.length} 个角色`);
    } catch (error) {
      console.error("导出角色失败:", error);
      alert(describeTransferError(error, "导出角色失败，请重试"));
    }
  };

  /** 导入角色 — 选择 ZIP 文件后上传 */
  const handleImportCharacters = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      log("导入角色", file.name);
      const importedChars = await ApiService.importCharacters(file);
      // 刷新列表
      const allChars = await ApiService.getCharacters();
      setCharacters(allChars);
      alert(`成功导入 ${importedChars.length} 个角色`);
    } catch (error) {
      console.error("导入角色失败:", error);
      alert(describeTransferError(error, "导入角色失败，请检查文件是否为角色资源包"));
    } finally {
      // 重置 input 以便重复选择同一文件
      e.target.value = "";
    }
  };

  const handleAddCharacter = () => {
    log("添加新角色");
    // 创建一个新的角色对象
    const newCharacter: MyCharacter = {
      characterID: `char_${Date.now()}`,
      characterName: "新角色",
      height: 170,
      faction: "未设定",
      portraits: [],
      colorBg: "#4C361F",
      colorText: "#FBDB3",
      tags: [],
    };

    setCharacters([...updateBase, newCharacter]);
    setSelectedCharacter(newCharacter);
    setEditingCharacter(newCharacter);
    setShowCharacterModal(true);
  };

  const handleDeleteCharacter = async (
    characterId: string,
    deleteFiles: boolean,
  ) => {
    try {
      log("删除角色", { characterId, deleteFiles });
      // 调用API删除角色
      await ApiService.deleteCharacter(characterId, deleteFiles);

      // 从本地状态中移除角色。
      // 用完整列表做过滤：搜索过滤后的 `characters` 只含可见角色，拿它回写会误删其它角色
      const updatedCharacters = updateBase.filter(
        (c) => c.characterID !== characterId,
      );
      setCharacters(updatedCharacters);

      // 如果删除的是当前选中的角色，清除选中状态
      if (selectedCharacter?.characterID === characterId) {
        setSelectedCharacter(null);
      }

      log("角色删除成功", characterId);
    } catch (error) {
      console.error("删除角色失败:", error);
      log("角色删除失败", error);
      alert("删除角色失败，请重试");
    }
  };

  /**
   * 卡片右上角悬浮删除按钮的点击处理。
   * 整个流程只弹一个确认框，确认后连磁盘上的角色素材一起删除。
   *
   * <p>确认框必须走 {@link askConfirm}（应用内），不能用 `window.confirm`：
   * Electron 里原生对话框关掉之后窗口拿不回键盘焦点，之后所有输入框都点不进、打不了字。
   */
  const handleDeleteCharacterFromCard = async (
    e: React.MouseEvent,
    character: MyCharacter,
  ) => {
    // 阻止冒泡，避免同时触发卡片的「选中」与「双击编辑」
    e.stopPropagation();
    const confirmed = await askConfirm({
      title: "删除角色",
      message: `确定删除角色「${character.characterName}」吗？`,
      detail: "将同时删除数据库记录和磁盘中的角色素材（立绘原图与缩略图）。",
      confirmLabel: "删除",
      danger: true,
    });
    if (!confirmed) return;
    handleDeleteCharacter(character.characterID, true);
  };

  return (
    <div className="resource-tab">
      <div className="resource-actions">
        <input
          type="text"
          placeholder="搜索角色..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />
        {selectionMode && (
          <label className="select-all-checkbox">
            <input
              ref={selectAllRef}
              type="checkbox"
              checked={
                characters.length > 0 &&
                characters.every((c) => selectedExportIds.has(c.characterID))
              }
              onChange={toggleSelectAll}
            />
            全选
          </label>
        )}

        

        <button className="btn-primary" onClick={handleAddCharacter}>
          ➕ 添加角色
        </button>
        <button onClick={() => importFileRef.current?.click()}>📥 导入角色</button>

        {selectionMode ? (
          <>
            <button onClick={handleExportCharacters}>
              ✅ 确认导出 ({selectedExportIds.size})
            </button>
            <button onClick={exitSelectionMode}>❌ 取消</button>
          </>
        ) : (
          <button onClick={() => setSelectionMode(true)}>📤 选择导出</button>
        )}
        <input
          type="file"
          ref={importFileRef}
          style={{ display: "none" }}
          accept=".zip"
          onChange={handleImportCharacters}
        />

        <button onClick={() => openResourceFolder("characters")}>
          📂 打开角色文件夹
        </button>
      </div>

      <div className="characters-grid">
        {characters.map((character) => (
          <div
            key={character.characterID}
            className={`character-card ${
              selectedCharacter?.characterID === character.characterID
                ? "selected"
                : ""
            }`}
            onClick={() => setSelectedCharacter(character)}
            onDoubleClick={() => {
              log("双击角色", character.characterName);
              setEditingCharacter({ ...character });
              setShowCharacterModal(true);
            }}
          >
            {selectionMode && (
              <div
                className="character-card-checkbox"
                onClick={(e) => e.stopPropagation()}
              >
                <input
                  type="checkbox"
                  checked={selectedExportIds.has(character.characterID)}
                  onChange={() => toggleExportSelect(character.characterID)}
                />
              </div>
            )}
            {/* 悬浮在卡片右上角的操作按钮，与「背景」页面的卡片保持一致 */}
            <div className="card-hover-actions">
              <button
                className="card-action-btn card-delete-btn"
                title="删除角色"
                onClick={(e) => handleDeleteCharacterFromCard(e, character)}
              >
                🗑 删除
              </button>
            </div>
            <CharacterAvatar character={character} />
            <div className="character-info">
              <h3>{character.characterName}</h3>
              <p>阵营: {character.faction}</p>
              <p>立绘数量: {character.portraits.length}</p>
              {/* 卡片上也展示标签：颜色与弹窗里完全一致（同一个哈希取色），
                  顺便让"搜索角色可以按标签命中"有直观反馈 */}
              {character.tags && character.tags.length > 0 && (
                <div className="character-card-tags">
                  {character.tags.slice(0, 4).map((tag) => (
                    <TagChip key={tag} tag={tag} size="small" />
                  ))}
                  {character.tags.length > 4 && (
                    <span
                      className="character-card-tags-more"
                      title={character.tags.slice(4).join("、")}
                    >
                      +{character.tags.length - 4}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* 角色详情弹窗 */}
      {showCharacterModal && editingCharacter && (
        <CharacterDetailModal
          character={editingCharacter}
          portraits={editingCharacter.portraits}
          onDelete={handleDeleteCharacter}
          onClose={() => setShowCharacterModal(false)}
          onSave={(character) => {
            log("保存角色详情", character.characterName);
            // 用完整角色列表做"更新 or 追加"：
            // savedCharacter 是后端落库后读回来的数据（标签已做落库校验），
            // 直接替换本地这一条即可，无需再拉一次整个列表。
            const existsInList = updateBase.some(
              (c) => c.characterID === character.characterID,
            );
            const nextCharacters = existsInList
              ? updateBase.map((c) =>
                  c.characterID === character.characterID ? character : c,
                )
              : [...updateBase, character];
            setCharacters(nextCharacters);
            setSelectedCharacter(character);
            setShowCharacterModal(false);
          }}
          onPortraitsChange={(portraits) => {
            // 拖拽排序已经由弹窗自己保存到后端，这里只同步父组件的角色列表，
            // 保证关掉弹窗再打开时用的是新顺序。
            // 刻意**不**改父组件的 editingCharacter：那是弹窗的 character prop，
            // 用旧的角色字段重建会把用户还没保存的名称 / 标签等编辑冲掉。
            if (!editingCharacter) return;
            setCharacters(
              updateBase.map((c) =>
                c.characterID === editingCharacter.characterID
                  ? { ...c, portraits }
                  : c,
              ),
            );
            if (selectedCharacter?.characterID === editingCharacter.characterID) {
              setSelectedCharacter({ ...selectedCharacter, portraits });
            }
          }}
          existingTags={knownTags}
          isNewCharacter={
            !characters.find(
              (c) => c.characterID === editingCharacter.characterID,
            )
          }
        />
      )}

      {/* 立绘编辑弹窗 */}
      {showPortraitModal && selectedCharacter && (
        <PortraitModal
          characterId={selectedCharacter.characterID}
          portrait={editingPortrait}
          defaultPortrait={getDefaultPortrait(selectedCharacter.portraits)}
          onClose={() => setShowPortraitModal(false)}
          onSave={(portrait) => {
            // 如果是编辑现有立绘
            if (
              editingPortrait?.portraitID &&
              selectedCharacter.portraits.find(
                (p) => p.portraitID === editingPortrait.portraitID,
              )
            ) {
              // 更新现有角色
              const updatedCharacter = {
                ...selectedCharacter,
                portraits: selectedCharacter.portraits.map((p) =>
                  p.portraitID === portrait.portraitID ? portrait : p,
                ),
              };
              setCharacters(
                characters.map((c) =>
                  c.characterID === selectedCharacter.characterID
                    ? updatedCharacter
                    : c,
                ),
              );
              setSelectedCharacter(updatedCharacter);
            } else {
              // 添加新立绘
              const updatedCharacter = {
                ...selectedCharacter,
                portraits: [...selectedCharacter.portraits, portrait],
              };
              setCharacters(
                characters.map((c) =>
                  c.characterID === selectedCharacter.characterID
                    ? updatedCharacter
                    : c,
                ),
              );
              setSelectedCharacter(updatedCharacter);
            }
            setShowPortraitModal(false);
            setEditingPortrait(null);
          }}
          isNewPortrait={
            !editingPortrait?.portraitID ||
            !selectedCharacter.portraits.find(
              (p) => p.portraitID === editingPortrait.portraitID,
            )
          }
        />
      )}
    </div>
  );
};

export default CharactersTab;
