/**
 * 启动时自动恢复上次打开的工程。
 *
 * <p>钉住的是验收标准里的四条：
 * 1. 启动时自动打开上次正常退出时打开的工程，且绑定同一个文件路径；
 * 2. 自动打开之后第一次保存直接写原文件（不弹保存对话框 / 不弹覆盖确认）；
 * 3. 手动打开另一个工程后，报告给主进程的路径跟着更新；
 * 4. 记录的文件被删除 / 内容损坏时静默降级：不自动打开、不弹错误提示，走正常初始加载。
 */
import React, { useEffect } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DialogueAlign, Emotion, Record as PlotRecord } from "@types";
import ApiService from "@services/ApiService";
import { ConfirmDialogHost } from "@features/common/components/ConfirmDialog";
import * as projectFile from "./projectFile";
import { useProjectWorkspace } from "./useProjectWorkspace";
import type { ProjectWorkspace } from "./useProjectWorkspace";

const makeRecord = (uuid: string, text: string): PlotRecord => ({
  uuid,
  durationFrames: 30,
  dialogue: {
    text,
    location: "default",
    speakerC: [],
    speakerName: "",
    faction: "",
    align: DialogueAlign.LEFT,
    speed: 3,
    emotion: Emotion.NORMAL,
  },
  bg: [],
  chars: [],
  tempImages: [],
  effects: [],
  audioCommands: [],
  isDirty: true,
});

const projectText = (uuid: string, text: string): string =>
  JSON.stringify([makeRecord(uuid, text)]);

/** 后端 data/records.json 里的初始记录（没有自动恢复时显示它） */
const backendRecords = [makeRecord("backend-1", "后端初始记录")];

const PATH_A = "C:\\projects\\A.json";
const PATH_B = "D:\\projects\\B.json";

let workspace: ProjectWorkspace;
const captureWorkspace = (next: ProjectWorkspace) => {
  workspace = next;
};

const Probe: React.FC = () => {
  const next = useProjectWorkspace("测试工程", { stayFrames: 75 });
  useEffect(() => {
    captureWorkspace(next);
  }, [next]);
  return null;
};

const renderWorkspace = async () => {
  render(
    <>
      <ConfirmDialogHost />
      <Probe />
    </>,
  );
  // 等启动加载落定（要么自动恢复了文件、要么加载完了后端初始记录）
  await waitFor(() => expect(workspace.records).not.toBeUndefined());
};

/** 当前测试环境里的假 electronAPI */
let api: {
  getLastProjectPath: jest.Mock;
  setCurrentProjectPath: jest.Mock;
  writeFile: jest.Mock;
  saveProjectFile: jest.Mock;
  readFile: jest.Mock;
};

const originalUserAgent = window.navigator.userAgent;

/** 把 userAgent 伪装成 Electron（saveProject 用它选择"写原文件"还是"下载"） */
const setElectronUserAgent = () => {
  Object.defineProperty(window.navigator, "userAgent", {
    configurable: true,
    value: `${originalUserAgent} Electron/39.8.10`,
  });
};

beforeEach(() => {
  jest.spyOn(ApiService, "getRecords").mockResolvedValue(backendRecords as any);
  jest.spyOn(ApiService, "importRecords").mockResolvedValue([] as any);
  jest.spyOn(projectFile, "downloadProjectFile").mockImplementation(() => undefined);

  setElectronUserAgent();
  api = {
    getLastProjectPath: jest.fn().mockResolvedValue({ filePath: null, exists: false }),
    setCurrentProjectPath: jest.fn(),
    writeFile: jest.fn().mockResolvedValue({ success: true }),
    saveProjectFile: jest.fn(),
    readFile: jest.fn(),
  };
  (window as any).electronAPI = api;
});

afterEach(() => {
  delete (window as any).electronAPI;
  Object.defineProperty(window.navigator, "userAgent", {
    configurable: true,
    value: originalUserAgent,
  });
  jest.restoreAllMocks();
});

describe("启动时自动恢复上次打开的工程", () => {
  test("自动打开上次的工程并绑定文件路径，首次保存直接写原文件、不弹保存对话框", async () => {
    const readTextFile = jest
      .spyOn(projectFile, "readTextFile")
      .mockResolvedValue(projectText("a-1", "来自工程 A"));
    api.getLastProjectPath.mockResolvedValue({ filePath: PATH_A, exists: true });

    await renderWorkspace();
    await waitFor(() => expect(workspace.filePath).toBe(PATH_A));

    // 与手动打开一致：记录来自工程文件、路径已绑定、主进程也收到了这个路径
    expect(readTextFile).toHaveBeenCalledWith(PATH_A);
    expect(workspace.records).toHaveLength(1);
    expect(workspace.records![0].dialogue.text).toBe("来自工程 A");
    expect(workspace.toast?.kind).toBe("success");
    expect(workspace.toast?.text).toContain("已自动打开上次的工程");
    expect(api.setCurrentProjectPath).toHaveBeenCalledWith(PATH_A);
    // 恢复成功时不再用后端初始记录覆盖
    expect(ApiService.getRecords).not.toHaveBeenCalled();

    api.writeFile.mockResolvedValue({ success: true, filePath: PATH_A });
    let saved = false;
    await act(async () => {
      saved = await workspace.saveProject();
    });

    expect(saved).toBe(true);
    expect(api.saveProjectFile).not.toHaveBeenCalled();
    expect(api.writeFile).toHaveBeenCalledTimes(1);
    const [savedPath, savedText] = api.writeFile.mock.calls[0];
    expect(savedPath).toBe(PATH_A);
    expect(savedText).toContain("来自工程 A");
    expect(workspace.toast?.text).toBe(`保存成功：${PATH_A}`);
  });

  test("手动打开工程 B 后，报告给主进程的路径更新为 B", async () => {
    const readTextFile = jest.spyOn(projectFile, "readTextFile");
    api.getLastProjectPath.mockResolvedValue({ filePath: PATH_A, exists: true });
    readTextFile.mockResolvedValueOnce(projectText("a-1", "来自工程 A"));

    await renderWorkspace();
    await waitFor(() => expect(workspace.filePath).toBe(PATH_A));

    jest
      .spyOn(projectFile, "pickProjectFilePath")
      .mockResolvedValue({ canceled: false, filePath: PATH_B });
    readTextFile.mockResolvedValueOnce(projectText("b-1", "来自工程 B"));

    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = workspace.importProject() as unknown as Promise<void>;
    });
    await act(async () => {
      await pending;
    });

    expect(workspace.filePath).toBe(PATH_B);
    expect(workspace.records![0].dialogue.text).toBe("来自工程 B");
    expect(api.setCurrentProjectPath).toHaveBeenLastCalledWith(PATH_B);
  });

  test("恢复后新建工程（不保存当前内容）：清除记住的旧路径，下次启动不再打开旧工程", async () => {
    jest
      .spyOn(projectFile, "readTextFile")
      .mockResolvedValue(projectText("a-1", "来自工程 A"));
    api.getLastProjectPath.mockResolvedValue({ filePath: PATH_A, exists: true });

    await renderWorkspace();
    await waitFor(() => expect(workspace.filePath).toBe(PATH_A));

    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = workspace.newProject();
    });
    fireEvent.click(await screen.findByRole("button", { name: "不保存" }));
    await act(async () => {
      await pending;
    });

    expect(workspace.records).toEqual([]);
    expect(workspace.filePath).toBeNull();
    expect(api.setCurrentProjectPath).toHaveBeenLastCalledWith(null);
  });

  test("记录的文件已被删除：静默降级，正常加载初始记录，不弹错误提示", async () => {
    const readTextFile = jest.spyOn(projectFile, "readTextFile");
    api.getLastProjectPath.mockResolvedValue({ filePath: PATH_A, exists: false });

    await renderWorkspace();
    await waitFor(() => expect(workspace.isLoadingProject).toBe(false));

    expect(workspace.filePath).toBeNull();
    expect(workspace.records![0].dialogue.text).toBe("后端初始记录");
    expect(readTextFile).not.toHaveBeenCalled();
    expect(ApiService.getRecords).toHaveBeenCalledTimes(1);
    // 没有任何错误 / 提示（toast 仍为空）
    expect(workspace.toast).toBeNull();
    // 失效记录会被清掉：退出时不再写回不存在的路径
    expect(api.setCurrentProjectPath).toHaveBeenCalledWith(null);
  });

  test("记录的文件内容损坏：静默降级，不自动打开、不弹错误提示", async () => {
    jest
      .spyOn(projectFile, "readTextFile")
      .mockResolvedValue("{ 这不是合法的 JSON");
    api.getLastProjectPath.mockResolvedValue({ filePath: PATH_A, exists: true });

    await renderWorkspace();
    await waitFor(() => expect(workspace.isLoadingProject).toBe(false));

    expect(workspace.filePath).toBeNull();
    expect(workspace.records![0].dialogue.text).toBe("后端初始记录");
    expect(ApiService.getRecords).toHaveBeenCalledTimes(1);
    expect(workspace.toast).toBeNull();
    expect(api.setCurrentProjectPath).toHaveBeenCalledWith(null);
  });

  test("没有上次的记录：不读取任何文件，走正常初始加载", async () => {
    const readTextFile = jest.spyOn(projectFile, "readTextFile");
    api.getLastProjectPath.mockResolvedValue({ filePath: null, exists: false });

    await renderWorkspace();
    await waitFor(() => expect(workspace.isLoadingProject).toBe(false));

    expect(workspace.filePath).toBeNull();
    expect(workspace.records![0].dialogue.text).toBe("后端初始记录");
    expect(readTextFile).not.toHaveBeenCalled();
    expect(workspace.toast).toBeNull();
  });
});
