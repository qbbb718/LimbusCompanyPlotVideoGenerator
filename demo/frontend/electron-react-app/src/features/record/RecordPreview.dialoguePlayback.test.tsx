/**
 * 播放预览里的「台词动画」与「本记录持续时长」。
 *
 * 锁三件事（本次改动的验收点）：
 * 1. 只有台词、没有立绘/镜头动画的记录**也能播**——播放里能看到打字机；
 * 2. 播放 / 跳帧时台词按帧露字，播完保持整段（与后端 `buildFrameTexts` 同一套规则）；
 * 3. 预览下方显示这条记录的持续时长（总帧数 / 秒数 / 时长构成）并能拖到任意一帧。
 */
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";

import RecordPreview from "./RecordPreview";
import ApiService from "@services/ApiService";
import { useCameraEditor } from "./preview/useCameraEditor";

/** 只有台词（6 个字，标准速度 1 字/帧）的记录：没有任何立绘 / 镜头动画 */
const textOnlyRecord = (patch: Record<string, any> = {}): any => ({
  uuid: "r1",
  durationFrames: 30,
  dialogue: { text: "一二三四五六", speakerName: "旁白", speed: 3 },
  bg: [],
  chars: [],
  tempImages: [],
  effects: [],
  audioCommands: [],
  ...patch,
});

/** 后端 `POST /records/duration` 的出参：60 帧 = 文字 6 + 停留 54 */
const BREAKDOWN = {
  frames: 60,
  audioFrames: 0,
  textFrames: 6,
  animationFrames: 0,
  stayFrames: 54,
  frameRate: 30,
};

beforeEach(() => {
  jest.spyOn(ApiService, "getRecordPreview").mockResolvedValue("blob:preview");
  (URL as unknown as { revokeObjectURL: (url: string) => void }).revokeObjectURL =
    jest.fn();
  // jsdom 不做布局：容器量出来永远是 0×0，舞台就不会渲染（台词层/场景层都挂在舞台里）。
  // 这里给所有元素一个 960×540 的矩形，让"舞台按 16:9 等比居中"这套计算真的跑一遍。
  jest.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    width: 960,
    height: 540,
    top: 0,
    left: 0,
    right: 960,
    bottom: 540,
    toJSON: () => ({}),
  } as DOMRect);
});

afterEach(() => {
  jest.restoreAllMocks();
});

const previewElement = (record: any, extra: Record<string, any> = {}) => (
  <RecordPreview
    selectedRecord={record}
    videoWidth={1920}
    videoHeight={1080}
    plot
    records={[record]}
    selectedRecordIndex={0}
    setSelectedRecordIndex={() => undefined}
    durationFrames={60}
    durationBreakdown={BREAKDOWN}
    {...extra}
  />
);

/** 播放时由 DOM 画的台词 */
const textNode = (): HTMLElement | null =>
  // 台词层不是交互元素（没有 role），只能按类名取；与 RecordPreview 的其它用例同一做法
  // eslint-disable-next-line testing-library/no-node-access
  document.querySelector(".preview-dialogue-text");

describe("只有台词也能播：播放预览会渲台词动画", () => {
  test("播放按钮可用，点下去进入播放态并露出第一个字", () => {
    render(previewElement(textOnlyRecord()));

    const play = screen.getByRole("button", { name: /▶ 播放/ });
    expect(play.getAttribute("aria-disabled")).toBe("false");

    fireEvent.click(play);

    expect(screen.getByRole("button", { name: /停止/ })).toBeTruthy();
    // 第 0 帧：标准速度下只露 1 个字
    expect(textNode()?.textContent).toBe("一");
    expect(textNode()?.dataset.frame).toBe("0");
  });

  test("拖动时长条 = 停在那一帧，台词露到对应字数", () => {
    render(previewElement(textOnlyRecord()));

    fireEvent.change(screen.getByRole("slider"), { target: { value: "3" } });

    expect(textNode()?.textContent).toBe("一二三四");
    // 停在某一帧也算"离开静止图"，按钮变成停止
    expect(screen.getByRole("button", { name: /停止/ })).toBeTruthy();
  });

  test("还在打字时台词只露出一部分；播到结尾保持整段", () => {
    render(previewElement(textOnlyRecord()));

    fireEvent.change(screen.getByRole("slider"), { target: { value: "2" } });
    expect(textNode()?.textContent).toBe("一二三");

    // 44 帧（文字 6 帧之后都是停留）→ 整段
    fireEvent.change(screen.getByRole("slider"), { target: { value: "44" } });
    expect(textNode()?.textContent).toBe("一二三四五六");
  });

  test("没有台词也没有动画：点播放仍然只给说明（不会空播）", () => {
    const silent = textOnlyRecord({
      dialogue: { text: "", speakerName: "旁白", speed: 3 },
    });
    render(previewElement(silent));

    fireEvent.click(screen.getByRole("button", { name: /▶ 播放/ }));

    expect(screen.getByRole("status").textContent).toContain("没有镜头动画");
    expect(screen.queryByRole("button", { name: /停止/ })).toBeNull();
  });
});

describe("预览里的「本记录持续时长」", () => {
  test("时长条显示总时长 / 总帧数，并带时长构成说明", () => {
    render(previewElement(textOnlyRecord()));

    expect(screen.getByText("2.00 秒")).toBeTruthy();
    expect(screen.getByText("60 帧")).toBeTruthy();
    expect(screen.getByTitle(/时长构成/).getAttribute("title")).toContain(
      "文字 6 帧",
    );
    expect(screen.getByRole("slider").getAttribute("max")).toBe("59");
  });

  test("进度条上标出「台词打完」的那一帧", () => {
    render(previewElement(textOnlyRecord()));
    expect(screen.getByTitle(/台词打完：第 6 帧/)).toBeTruthy();
  });

  test("后端时长还没拿到：台词帧数参与本地近似，时长标签标 ≈", () => {
    // 30 个字 @ 标准速度 = 30 帧，比"运镜默认 24 帧"长，近似必须由台词撑起来
    const longLine = "一二三四五六七八九十".repeat(3);
    render(
      previewElement(
        textOnlyRecord({
          dialogue: { text: longLine, speakerName: "旁白", speed: 3 },
        }),
        { durationFrames: null, durationBreakdown: null },
      ),
    );

    expect(screen.getByText("30 帧")).toBeTruthy();
    expect(screen.getByText("≈")).toBeTruthy();

    // 近似也够把打字播完：拖到第 29 帧就是整段
    fireEvent.change(screen.getByRole("slider"), { target: { value: "29" } });
    expect(textNode()?.textContent).toBe(longLine);
  });

  test("播放中时长条跟着走：当前时间随帧更新", () => {
    render(previewElement(textOnlyRecord()));

    fireEvent.change(screen.getByRole("slider"), { target: { value: "30" } });

    // 30 / 30fps = 1.00 秒，总时长 2.00 秒
    expect(screen.getByText("0:01.0")).toBeTruthy();
    expect(screen.getByTitle("当前时间").textContent).toBe("0:01.0");
  });
});

describe("世界视图里拖时长条：临时切到成片预览", () => {
  const PreviewInCamera: React.FC = () => {
    const record = textOnlyRecord();
    const editor = useCameraEditor(
      record.camera,
      record.durationFrames ?? 30,
      () => undefined,
      record.uuid,
    );
    return previewElement(record, { viewMode: "camera", cameraEditor: editor });
  };

  test("拖动进度条后能看到台词（而不是停在世界视图）", () => {
    render(<PreviewInCamera />);

    // 先在世界视图
    expect(screen.getByText(/世界视图/)).toBeTruthy();

    fireEvent.change(screen.getByRole("slider"), { target: { value: "1" } });

    expect(screen.getByText(/成片预览中/)).toBeTruthy();
    expect(textNode()?.textContent).toBe("一二");

    // 停止后回到世界视图
    fireEvent.click(screen.getByRole("button", { name: /停止/ }));
    expect(screen.getByText(/世界视图/)).toBeTruthy();
  });
});
