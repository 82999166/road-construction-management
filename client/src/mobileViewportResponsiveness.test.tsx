import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");

function source(relativePath: string) {
  return readFileSync(resolve(root, relativePath), "utf8");
}

describe("移动端主流手机宽度自适应", () => {
  it("声明移动视口和安全区，并针对微信错误宽视口的触摸设备全宽显示", () => {
    const html = source("index.html");
    const css = source("src/index.css");

    expect(html).toContain('lang="zh-CN"');
    expect(html).toContain("viewport-fit=cover");
    expect(html).toContain("interactive-widget=resizes-content");
    expect(css).toContain("(pointer: coarse) and (max-width: 1024px)");
    expect(css).toContain(".mobile-viewport-shell");
    expect(css).toContain(".mobile-bottom-navigation");
    expect(css).toContain("max-width: none");
  });

  it("所有使用手机宽度壳层的业务页均带统一自适应标记", () => {
    const pages = [
      "MobileAttendancePage.tsx", "MobileConstructionPage.tsx", "MobileDieselPage.tsx", "MobileEvidencePage.tsx",
      "MobileFinancePage.tsx", "MobileLaborPage.tsx", "MobileMachineryPage.tsx", "MobileMeasurementPage.tsx",
      "MobileMessagesPage.tsx", "MobileProfilePage.tsx", "MobilePurchasingPage.tsx", "MobileSubcontractPage.tsx",
      "MobileTransportPage.tsx", "MobileWorkbench.tsx",
    ];
    for (const page of pages) {
      expect(source(`src/pages/${page}`), page).toContain("mobile-viewport-shell");
    }
  });

  it("全局固定底部导航不再继承桌面居中预览宽度", () => {
    const navigation = source("src/components/MobileBottomNavigation.tsx");

    expect(navigation).toContain("mobile-bottom-navigation fixed right-0 bottom-0 left-0");
    expect(navigation).toContain("w-full max-w-none");
    expect(navigation).not.toContain("left-1/2");
  });

  it("粗体与放大版面通过根显示偏好令牌生效，不使用破坏触控定位的缩放变换", () => {
    const css = source("src/index.css");

    expect(css).toContain('html[data-text-weight="bold"]');
    expect(css).toContain('html[data-layout-scale="large"]');
    expect(css).toContain("--ui-control-min-height");
    expect(css).toContain("font-size: 112.5%");
    expect(css).not.toContain("html[data-layout-scale=\"large\"] {\n  zoom:");
  });

  it("Portal 弹窗不依赖业务页面壳层，并在手机端将录入网格安全收为单列", () => {
    const css = source("src/index.css");

    expect(css).toContain('[data-slot="dialog-content"]');
    expect(css).toContain('[data-slot="alert-dialog-content"]');
    expect(css).toContain('[data-slot="select-trigger"]');
    expect(css).toContain('grid-template-columns: minmax(0, 1fr)');
    expect(css).not.toContain('.mobile-viewport-shell [data-slot="dialog-content"]');
  });

  it("移动业务页筛选控件与页签在放大字号时自适应宽度并允许换行", () => {
    const css = source("src/index.css");

    expect(css).toContain('.mobile-viewport-shell [data-slot="select-trigger"]');
    expect(css).toContain('.mobile-viewport-shell input[type="date"]');
    expect(css).toContain('.mobile-viewport-shell input[type="month"]');
    expect(css).toContain('.mobile-viewport-shell [data-slot="tabs-list"]');
    expect(css).toContain('.mobile-viewport-shell [data-slot="tabs-trigger"]');
    expect(css).toContain("white-space: normal");
  });

  it("移动业务页不再用固定像素字号与固定列宽挤压筛选区", () => {
    const pages = [
      "MobileAttendancePage.tsx", "MobileConstructionPage.tsx", "MobileDieselPage.tsx", "MobileEvidencePage.tsx",
      "MobileFinancePage.tsx", "MobileLaborPage.tsx", "MobileMachineryPage.tsx", "MobileMeasurementPage.tsx",
      "MobileMessagesPage.tsx", "MobileProfilePage.tsx", "MobilePurchasingPage.tsx", "MobileSubcontractPage.tsx",
      "MobileTransportPage.tsx", "MobileWorkbench.tsx",
    ];
    for (const page of pages) {
      const content = source(`src/pages/${page}`);
      expect(content, page).not.toMatch(/text-\[\d+(?:\.\d+)?px\]/);
      expect(content, page).not.toMatch(/grid-cols-\[[^\]"]*\d+px[^\]"]*\]/);
      expect(content, page).not.toContain("grid-cols-[1fr_auto]");
    }
  });

  it("财务与计量顶部操作栏在窄屏或大字号下允许按钮换行并保留标题完整宽度", () => {
    for (const page of ["MobileFinancePage.tsx", "MobileMeasurementPage.tsx"]) {
      const content = source(`src/pages/${page}`);
      expect(content, page).toContain("flex-wrap items-center justify-between gap-2");
      expect(content, page).toContain("min-w-[11rem] flex-1");
    }
  });

  it("带固定底部导航的移动页预留安全区底部空间，正常字号下也不被导航遮挡", () => {
    const bottomNavPages = ["MobileWorkbench.tsx", "MobilePurchasingPage.tsx", "MobileMeasurementPage.tsx", "MobileFinancePage.tsx", "MobileProfilePage.tsx"];
    for (const page of bottomNavPages) {
      expect(source(`src/pages/${page}`), page).toContain("pb-[calc(6rem+env(safe-area-inset-bottom))]");
    }
  });

  it("窄屏下计量录入按钮与机械租金状态按钮允许换行，租金卡片始终占满整行", () => {
    const measurement = source("src/pages/MobileMeasurementPage.tsx");
    expect(measurement).toContain("min-w-[9rem] flex-1");
    expect(measurement).not.toContain('mt-3 grid grid-cols-2 gap-2"><Button size="sm" variant="outline" className="h-auto border-[#d1ad77]');

    const machinery = source("src/pages/MobileMachineryPage.tsx");
    expect(machinery).toContain("col-span-2");
    expect(machinery).not.toContain("sm:col-span-2");
    expect(machinery).toContain("flex flex-wrap gap-2");
  });

  it("长项目名、原生日期控件与禁用下拉不再撑出视口或出现高度不一致", () => {
    const css = source("src/index.css");
    const construction = source("src/components/ConstructionWorkspace.tsx");
    const select = source("src/components/ui/select.tsx");

    expect(css).toContain("text-size-adjust: 100%");
    expect(css).toContain("overflow-wrap: anywhere");
    expect(css).toContain('[data-slot="select-trigger"] > [data-slot="select-value"]');
    expect(css).toContain("text-overflow: ellipsis");
    expect(css).toContain("select:disabled");
    expect(css).toContain("height: 2.75rem");
    expect(css).toContain('input[type="datetime-local"]');
    expect(select).toContain("max-w-full");
    expect(select).toContain("*:data-[slot=select-value]:truncate");
    expect(construction).not.toContain('text-[0.8125rem]');
    expect(construction).toContain(
      "h-11 w-full min-w-0 max-w-full px-2 text-center text-base"
    );
    expect(construction).toContain(
      'className="flex min-w-0 flex-col items-center justify-center text-center"'
    );
  });

  it("弹窗内文本输入与日期、下拉保持同一触控高度，收方表单标签不换行错位", () => {
    const css = source("src/index.css");
    const fields = source("src/components/TakeoffFields.tsx");
    const editor = source("src/components/TakeoffEditor.tsx");

    expect(css).toContain('[data-slot="dialog-content"] [data-slot="input"]');
    expect(css).toContain('[data-slot="alert-dialog-content"] [data-slot="input"]');
    expect(fields).toContain('className="whitespace-nowrap">业主单价（元）</Label>');
    expect(fields).toContain('id="takeoff-amount" readOnly');
    expect(fields).toContain('收方申报金额（服务端复算）</Label>');
    expect(fields).not.toContain("rounded-lg bg-muted p-2 text-xs");
    expect(fields).not.toContain("h-10 rounded-md border bg-background");
    expect(editor).toContain("flex min-w-0 shrink-0 flex-col gap-2 border-t pt-3 sm:flex-row sm:justify-end");
    expect(editor).toContain('<div className="flex min-w-0 gap-2">');
  });

  it("弹窗折叠为单列后不再被 col-span 子项撑出第二列，日报行日期与天气等高", () => {
    const css = source("src/index.css");
    const mobileConstruction = source("src/pages/MobileConstructionPage.tsx");

    expect(css).toContain(
      '[data-slot="dialog-content"] .grid[class*="grid-cols-"] > *'
    );
    expect(css).toContain("grid-column: auto");
    expect(css).toContain('[data-slot="dialog-content"] [data-slot="select-trigger"]');
    expect(mobileConstruction).toContain('htmlFor="report-date">日期</Label>');
    expect(mobileConstruction).not.toContain("日期 + 时间");
    expect(mobileConstruction).not.toContain("formatReportDateTime");
    expect(mobileConstruction).toContain("min-w-0 flex-[3]");
    expect(mobileConstruction).toContain("min-w-0 flex-[2]");
    expect(mobileConstruction).toContain(
      'className="mt-1 w-full min-w-0"\n                    >\n                      <SelectValue />'
    );
  });

  it("移动端关键操作保持足够的触控高度", () => {
    expect(source("src/pages/MobileProfilePage.tsx")).toContain("inline-flex min-h-10 items-center gap-1 text-xs text-[#e8cfb2]");
    expect(source("src/pages/MobileEvidencePage.tsx")).toContain("inline-flex min-h-10 shrink-0 items-center gap-1");
    expect(source("src/pages/MobileWorkbench.tsx")).toContain("min-h-10 w-full bg-transparent py-1 text-sm");
    expect(source("src/components/MobileTransportSiteManager.tsx")).toContain("h-10 w-10 shrink-0 place-items-center");
  });
});
