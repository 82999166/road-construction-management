import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/trpc";
import { CheckCircle2, Loader2, Truck, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation } from "wouter";

function getTokenFromSearch() {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("token") ?? "";
}

export default function DriverWechatBindPage() {
  const [token] = useState(() => getTokenFromSearch());
  const [plateNo, setPlateNo] = useState("");
  const [driverPhone, setDriverPhone] = useState("");
  const [initialPassword, setInitialPassword] = useState("");
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const status = trpc.officialAccount.driverBindingStatus.useQuery({ token }, { enabled: token.length >= 16, retry: false });
  const bind = trpc.officialAccount.completeDriverBinding.useMutation({
    onSuccess: async () => {
      await utils.officialAccount.driverBindingStatus.invalidate({ token });
    },
  });
  const state = useMemo(() => {
    if (bind.data?.success) return "success";
    if (!token) return "missing-token";
    if (status.isLoading) return "loading";
    if (status.error) return "unavailable";
    return status.data?.status ?? "invalid";
  }, [bind.data, status.data, status.error, status.isLoading, token]);
  const message = bind.data && !bind.data.success ? bind.data.message : null;

  return (
    <main className="min-h-screen bg-[#f6f2ea] px-4 py-6 text-[#203c48]">
      <Card className="mx-auto max-w-md border-[#d8e3e0] shadow-sm">
        <CardHeader>
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#203c48] text-white"><Truck className="h-6 w-6" /></div>
          <CardTitle>渣土车司机微信绑定</CardTitle>
          <CardDescription>填写车牌、车辆台账登记的司机手机号并设置登录密码后，开通本人移动端账号并完成微信绑定。</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {state === "loading" ? <div className="flex items-center gap-2 rounded-xl bg-white p-3 text-sm text-slate-600"><Loader2 className="h-4 w-4 animate-spin" />正在核验绑定链接…</div> : null}
          {state === "missing-token" ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900"><XCircle className="mb-2 h-5 w-5" />绑定入口缺少安全参数。请在微信内从服务号点击“绑定”入口，不要复制不完整的地址或从旧页面返回。</div> : null}
          {["invalid", "expired", "used"].includes(state) ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900"><XCircle className="mb-2 h-5 w-5" />绑定链接无效、已过期或已使用。请在微信内重新获取绑定链接；链接有效期为 2 小时且只能使用一次。</div> : null}
          {state === "unavailable" ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900"><XCircle className="mb-2 h-5 w-5" />绑定服务暂时不可用，请稍后重新打开；如果持续出现，请联系管理员检查公众号配置和服务状态。</div> : null}
          {["missing-token", "invalid", "expired", "used"].includes(state) ? <a className="block rounded-xl bg-[#203c48] px-3 py-2.5 text-center text-sm font-medium text-white hover:bg-[#17313b]" href="/api/official-account/driver-bind/start">在微信内重新获取绑定链接</a> : null}
          {state === "ready" && !bind.data?.success ? <form className="space-y-3" onSubmit={event => { event.preventDefault(); bind.mutate({ token, plateNo, driverPhone, initialPassword }); }}>
            <div className="space-y-2"><Label>车牌号</Label><Input value={plateNo} placeholder="例如 湘A12345" autoFocus onChange={event => setPlateNo(event.target.value.toUpperCase())} /></div>
            <div className="space-y-2"><Label>司机手机号（校验）</Label><Input type="tel" inputMode="numeric" autoComplete="tel" value={driverPhone} placeholder="填写车辆台账登记的手机号" onChange={event => setDriverPhone(event.target.value.replace(/[^\d+\s-]/g, ""))} /><p className="text-xs leading-5 text-slate-500">手机号仅用于本次匹配校验，不会在页面、通知或账单中明文展示。</p></div>
            <div className="space-y-2"><Label>设置司机登录密码</Label><Input type="password" autoComplete="new-password" value={initialPassword} placeholder="至少 6 位，用于手机号登录移动端" onChange={event => setInitialPassword(event.target.value)} /><p className="text-xs leading-5 text-slate-500">登录账号就是本页填写的司机手机号。密码仅在服务器端生成不可逆摘要，绑定完成后可在移动端修改。</p></div>
            {message ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{message}</p> : null}
            <Button className="h-11 w-full bg-[#203c48] text-white hover:bg-[#17313b]" disabled={bind.isPending || plateNo.trim().length < 2 || driverPhone.replace(/[^\d]/g, "").length < 11 || initialPassword.length < 6}>{bind.isPending ? "正在开通并绑定…" : "开通账号并绑定车辆"}</Button>
          </form> : null}
          {bind.data?.success ? <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm leading-6 text-emerald-900"><CheckCircle2 className="h-6 w-6" /><p className="font-semibold">账号开通并绑定成功</p><p>已绑定车辆：{bind.data.plateNo}{bind.data.driverName ? `，司机 ${bind.data.driverName}` : ""}。手机号就是您的移动端登录账号，只能查看本人绑定车辆的消息和运输台账。</p>{bind.data.mobileLoginUrl ? <Button className="w-full bg-[#203c48] text-white hover:bg-[#17313b]" onClick={() => { window.location.href = bind.data!.mobileLoginUrl!; }}>用手机号登录司机工作台</Button> : null}{bind.data.portalUrl ? <Button variant="outline" className="w-full border-emerald-200 bg-white" onClick={() => { window.location.href = bind.data!.portalUrl!; }}>查看我的运费账单</Button> : null}<Button variant="outline" className="w-full border-emerald-200 bg-white" onClick={() => navigate("/")}>返回系统首页</Button></div> : null}
          <p className="text-xs leading-5 text-slate-500">如车牌无法匹配，请联系管理员先在“车辆统一台账”中录入该车牌，并确认车辆状态为可调度。</p>
        </CardContent>
      </Card>
    </main>
  );
}
