import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  DEFAULT_PROJECT_SETTINGS,
  ProjectSettings,
} from "../../common/types";
import { stepRecordTextSpeeds } from "../../common/utils/projectSettings";
import GlobalProperties from "./GlobalProperties";

/**
 * 全局设置 tab 的"文字显示速度（全局）"：
 * - 滑块档位必须与"文本"tab 的"显示速度"一致（1 ~ 6，步长 1）；
 * - 拖动滑块要通过 onTextSpeedChange 交给上层，由上层把所有记录统一覆盖；
 * - 用户得能从说明文字里知道"滑块是统一设置、±1 是每条记录各自调整"。
 */
describe("全局设置 → 文字显示速度（全局）", () => {
  const settings: ProjectSettings = { ...DEFAULT_PROJECT_SETTINGS };
  const noop = () => {};

  test("滑块取值为 1~6、步长 1，默认显示 3（与后端默认档位一致）", () => {
    render(<GlobalProperties projectSettings={settings} onChange={noop} />);

    const slider = screen.getByLabelText("文字显示速度（全局）") as HTMLInputElement;
    expect(slider.type).toBe("range");
    expect(slider.min).toBe("1");
    expect(slider.max).toBe("6");
    expect(slider.step).toBe("1");
    expect(slider.value).toBe("3");
  });

  test("拖动滑块调用 onTextSpeedChange（由上层统一应用到所有记录）", () => {
    const onTextSpeedChange = jest.fn();
    render(
      <GlobalProperties
        projectSettings={settings}
        onChange={noop}
        onTextSpeedChange={onTextSpeedChange}
      />,
    );

    fireEvent.change(screen.getByLabelText("文字显示速度（全局）"), {
      target: { value: "5" },
    });

    expect(onTextSpeedChange).toHaveBeenCalledTimes(1);
    expect(onTextSpeedChange).toHaveBeenCalledWith(5);
  });

  test("没有 onTextSpeedChange 时退化为只写设置，不会崩", () => {
    const onChange = jest.fn();
    render(<GlobalProperties projectSettings={settings} onChange={onChange} />);

    fireEvent.change(screen.getByLabelText("文字显示速度（全局）"), {
      target: { value: "2" },
    });

    expect(onChange).toHaveBeenCalledWith("textSpeed", 2);
  });

  test("说明文字把两种改法分清：滑块 = 统一设成某一档，±1 = 每条记录各自调", () => {
    render(<GlobalProperties projectSettings={settings} onChange={noop} />);

    expect(screen.getByText(/滑块 = 把所有记录统一设成这一档/)).toBeTruthy();
    // 档位含义也要在说明里（1 最慢、6 最快）
    expect(screen.getByText(/1 最慢、6 最快/)).toBeTruthy();
    expect(screen.getByText(/每条记录各自 ±1（到 1 \/ 6 为止）/)).toBeTruthy();
  });

  test("旧设置里没有 textSpeed 时，滑块回退到默认档位", () => {
    const legacy = { ...settings } as ProjectSettings;
    delete legacy.textSpeed;

    render(<GlobalProperties projectSettings={legacy} onChange={noop} />);

    expect(
      (screen.getByLabelText("文字显示速度（全局）") as HTMLInputElement).value,
    ).toBe("3");
  });
});

/**
 * 「−1 / +1」按钮的"真实链路"：照 RecordEditor 的接线方式模拟 ——
 * 按钮 → onTextSpeedStep → stepRecordTextSpeeds 改动每条记录自己的档位，并把摘要交回去。
 */
const SpeedHarness: React.FC<{
  initialSpeeds: number[];
  globalSpeed?: number;
}> = ({ initialSpeeds, globalSpeed = 3 }) => {
  const [settings, setSettings] = React.useState<ProjectSettings>({
    ...DEFAULT_PROJECT_SETTINGS,
    textSpeed: globalSpeed,
  });
  const [records, setRecords] = React.useState<any[]>(
    initialSpeeds.map((speed, i) => ({
      uuid: `r${i}`,
      dialogue: { text: `第${i + 1}条`, speed },
    })),
  );

  const onTextSpeedStep = (delta: number) => {
    const plan = stepRecordTextSpeeds(records, delta);
    if (plan.changed > 0) {
      setRecords(plan.records);
    }
    return { changed: plan.changed, clamped: plan.clamped, total: plan.total };
  };

  return (
    <>
      <GlobalProperties
        projectSettings={settings}
        onChange={(field, value) =>
          setSettings((prev) => ({ ...prev, [field]: value }))
        }
        onTextSpeedChange={(speed) =>
          setSettings((prev) => ({ ...prev, textSpeed: speed }))
        }
        onTextSpeedStep={onTextSpeedStep}
      />
      <div data-testid="speeds">
        {records.map((r) => r.dialogue.speed).join(",")}
      </div>
      <div data-testid="global-speed">{settings.textSpeed}</div>
    </>
  );
};

/**
 * 全局文字速度 -1 / +1 的语义**与滑块相反**：滑块是"绝对"（所有记录统一设成某一档），
 * 这两个按钮是"相对"（每条记录在自己原有的档位上加 / 减一档，到 1 / 6 的保持不动）。
 *
 * 典型例子（和需求里的例子一致）：
 * - 1 / 3 / 4 → +1 → 2 / 4 / 5
 * - 1 / 3 / 4 → -1 → 1 / 2 / 3（1 已经在下限）
 *
 * 另外每次点击都要有看得见的反馈 —— 尤其是"全部到顶后再按"的时候，
 * 文案一模一样，必须靠"每次换 key 重新挂载"让提示条重新闪，否则看起来像没反应。
 */
describe("全局设置 → 全局文字速度 -1 / +1 按钮（每条记录各自 ±1）", () => {
  const noop = () => {};
  const settings: ProjectSettings = { ...DEFAULT_PROJECT_SETTINGS };

  const clickMinus = () =>
    fireEvent.click(screen.getByRole("button", { name: "所有记录文字速度-1" }));
  const clickPlus = () =>
    fireEvent.click(screen.getByRole("button", { name: "所有记录文字速度+1" }));
  const feedback = () => screen.getByRole("status");
  const speeds = () => screen.getByTestId("speeds").textContent;

  test("滑块下面有 -1 / +1 两个按钮", () => {
    render(<GlobalProperties projectSettings={settings} onChange={noop} />);

    expect(screen.getByRole("button", { name: "所有记录文字速度-1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "所有记录文字速度+1" })).toBeTruthy();
  });

  test("+1：1 / 3 / 4 → 2 / 4 / 5（各自 +1，不是统一设成某个值）", () => {
    render(<SpeedHarness initialSpeeds={[1, 3, 4]} />);

    clickPlus();

    expect(speeds()).toBe("2,4,5");
    expect(feedback().textContent).toContain("已全部 +1：3 条记录各升一档");
  });

  test("-1：1 / 3 / 4 → 1 / 2 / 3（1 已经在下限，保持不动）", () => {
    render(<SpeedHarness initialSpeeds={[1, 3, 4]} />);

    clickMinus();

    expect(speeds()).toBe("1,2,3");
    // 变了几条、几条被边界挡住，都要写出来
    expect(feedback().textContent).toContain("已全部 -1：2 条记录各降一档");
    expect(feedback().textContent).toContain("1 条已经最慢（保持 1）");
  });

  test("部分到顶：升的照升，到顶的保持不动并单独说明", () => {
    render(<SpeedHarness initialSpeeds={[5, 6]} />);

    clickPlus();

    expect(speeds()).toBe("6,6");
    expect(feedback().textContent).toContain("1 条记录各升一档");
    expect(feedback().textContent).toContain("1 条已经最快（保持 6）");
  });

  test("与全局滑块不同：按 ±1 不改全局档位（那是滑块的职责）", () => {
    render(<SpeedHarness initialSpeeds={[1, 3, 4]} globalSpeed={3} />);

    clickPlus();
    expect(speeds()).toBe("2,4,5");
    expect(screen.getByTestId("global-speed").textContent).toBe("3");

    clickPlus();
    expect(speeds()).toBe("3,5,6");
    expect(screen.getByTestId("global-speed").textContent).toBe("3");
  });

  test("滑块仍然是绝对改法：只改全局设置，并清掉上一次 ±1 的提示", () => {
    render(<SpeedHarness initialSpeeds={[1, 3, 4]} />);

    clickPlus();
    expect(screen.getByRole("status")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("文字显示速度（全局）"), {
      target: { value: "5" },
    });

    // 滑块只改全局设置（真实应用里由上层统一覆盖记录），提示条随之清掉
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByTestId("global-speed").textContent).toBe("5");
  });

  test("全部到顶：一条记录都不改，但每次按都给出醒目提示（连按也看得见）", () => {
    render(<SpeedHarness initialSpeeds={[6, 6]} />);

    clickPlus();
    expect(speeds()).toBe("6,6");
    expect(feedback().textContent).toContain("2 条记录都已经是最快档 6");
    expect(feedback().textContent).toContain("没有变化");

    // 同一个按钮连按：每次都要换新节点 + 累计次数，看起来才不会"像没反应"
    const firstId = feedback().getAttribute("data-feedback-id");
    clickPlus();
    expect(feedback().getAttribute("data-feedback-id")).not.toBe(firstId);
    expect(feedback().textContent).toContain("已连按 2 次");

    clickPlus();
    expect(feedback().textContent).toContain("已连按 3 次");
  });

  test("工程里没有记录时给出说明，而不是默默什么都不做", () => {
    render(<SpeedHarness initialSpeeds={[]} />);

    clickPlus();

    expect(speeds()).toBe("");
    expect(feedback().textContent).toContain("工程里还没有记录");
  });

  test("没接入 onTextSpeedStep 时退化为只改全局档位，不会崩", () => {
    const onChange = jest.fn();
    render(<GlobalProperties projectSettings={settings} onChange={onChange} />);

    clickPlus();

    expect(onChange).toHaveBeenCalledWith("textSpeed", 4);
    expect(feedback().textContent).toContain("3 → 4");
  });
});
