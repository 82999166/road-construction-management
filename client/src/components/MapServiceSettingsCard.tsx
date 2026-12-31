import * as React from "react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/trpc";
import { getUserFacingErrorMessage } from "@/lib/userFacingError";
import { toast } from "sonner";

/**
 * 超级管理员后台配置腾讯位置服务 Key 与可选签名密钥（SK）。
 * 密钥仅加密保存于服务端，前端通过 /_TMapService 安全代理使用交互地图选点。
 */
export function MapServiceSettingsCard({ visible = true }: { visible?: boolean }) {
  const utils = trpc.useUtils();
  const query = trpc.admin.settings.getMapServiceConfiguration.useQuery(
    undefined,
    { enabled: visible, retry: false }
  );
  const [enabled, setEnabled] = useState(true);
  const [apiKey, setApiKey] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [clearSecretKey, setClearSecretKey] = useState(false);
  const [validationMessage, setValidationMessage] = useState<string | null>(
    null
  );

  useEffect(() => {
    if (!query.data) return;
    setEnabled(query.data.enabled);
  }, [query.data]);

  const saveMutation =
    trpc.admin.settings.saveMapServiceConfiguration.useMutation({
      onSuccess: async result => {
        setApiKey("");
        setSecretKey("");
        setClearSecretKey(false);
        setValidationMessage(result.message);
        toast.success("腾讯位置服务地图配置已保存");
        await Promise.all([
          utils.admin.settings.getMapServiceConfiguration.invalidate(),
          utils.location.mapPickerStatus.invalidate(),
        ]);
      },
      onError: error =>
        toast.error(
          getUserFacingErrorMessage(error, "地图服务配置保存未完成，请稍后重试")
        ),
    });

  const testMutation =
    trpc.admin.settings.testMapServiceConfiguration.useMutation({
      onSuccess: result => {
        setValidationMessage(result.message);
        toast.success("腾讯位置服务接口连接校验通过");
      },
      onError: error => {
        const message = getUserFacingErrorMessage(
          error,
          "腾讯位置服务连接校验未通过，请核对 Key 权限与签名设置"
        );
        setValidationMessage(message);
        toast.error(message);
      },
    });

  const view = query.data;
  const missingInitialKey = !view?.apiKeyConfigured && !apiKey.trim();

  return (
    <Card
      className={
        visible ? "border-[#c8ddd9] bg-[#f7fcfb]" : "hidden"
      }
    >
      <CardHeader>
        <CardTitle className="text-base">
          地图选点与地址解析（腾讯位置服务）
        </CardTitle>
        <CardDescription>
          用于新增/编辑装土点、卸土点（弃土点）时的交互式地图选点、地名关键词搜索、当前位置反查与围栏地址解析。密钥由服务端加密托管并通过同源代理转发，前端不暴露密钥。
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={event => {
            event.preventDefault();
            setValidationMessage(null);
            saveMutation.mutate({
              enabled,
              apiKey,
              secretKey,
              clearSecretKey,
            });
          }}
        >
          <label className="flex items-center gap-2 text-sm font-medium text-slate-800">
            <input
              type="checkbox"
              checked={enabled}
              onChange={event => setEnabled(event.target.checked)}
            />
            启用腾讯位置服务地图选点与中文地址解析
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>腾讯位置服务 Key</Label>
              <Input
                className="mt-1"
                type="password"
                autoComplete="new-password"
                value={apiKey}
                placeholder={
                  view?.apiKeyConfigured
                    ? `已安全托管（${view.apiKeyPreview ?? "已配置"}）；留空保持不变`
                    : "必填：粘贴腾讯位置服务应用 Key"
                }
                onChange={event => setApiKey(event.target.value)}
              />
            </div>
            <div>
              <Label>签名校验 SecretKey / SK（可选）</Label>
              <Input
                className="mt-1"
                type="password"
                autoComplete="new-password"
                value={secretKey}
                disabled={clearSecretKey}
                placeholder={
                  view?.secretKeyConfigured
                    ? `已安全托管（${view.secretKeyPreview ?? "已配置"}）；留空保持不变`
                    : "未开启签名校验可留空"
                }
                onChange={event => setSecretKey(event.target.value)}
              />
              {view?.secretKeyConfigured ? (
                <label className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={clearSecretKey}
                    onChange={event => setClearSecretKey(event.target.checked)}
                  />
                  清空已保存的 SK（切换为域名白名单/IP 授权模式时勾选）
                </label>
              ) : null}
            </div>
          </div>

          <p className="rounded-lg bg-white/90 px-3 py-2 text-xs leading-5 text-slate-600">
            申请方式：前往腾讯位置服务开放平台（lbs.qq.com）→ 控制台 → 应用管理 → 我的应用 → 创建应用并添加 Key，勾选启用
            <strong> WebServiceAPI </strong>与<strong> JavaScriptAPI</strong>。若启用了签名校验（SK），请将 SK 一并填入上方；若使用域名白名单，请将服务器正式域名加入白名单。
          </p>

          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              type="submit"
              className="min-h-11 flex-1 bg-[#2d6f67] text-white hover:bg-[#245a54]"
              disabled={saveMutation.isPending || missingInitialKey}
            >
              {saveMutation.isPending ? "正在加密保存…" : "保存地图服务配置"}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 sm:w-auto"
              disabled={testMutation.isPending || !view?.apiKeyConfigured}
              onClick={() => {
                setValidationMessage(null);
                testMutation.mutate();
              }}
            >
              {testMutation.isPending ? "正在校验…" : "测试地图服务连接"}
            </Button>
          </div>

          {validationMessage ? (
            <div className="rounded-lg border border-[#c8ddd9] bg-white px-3 py-2 text-xs leading-5 text-[#1f5c54]">
              {validationMessage}
            </div>
          ) : null}
        </form>
      </CardContent>
    </Card>
  );
}
