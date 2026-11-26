import { useState } from "react";
import { Copy, FileText, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { MAX_CONTRACT_BODY_LENGTH } from "@shared/contractDocument";
import { buildContractPrintHtml, printContractText } from "@/lib/contractPresentation";

export type FullContractTemplate = {
  id: "auxiliary" | "transport" | "machinery";
  title: string;
  description: string;
  contractType: "transport" | "labor_subcontract" | "machinery_lease";
  pricingMethod: "trip" | "m3" | "month";
  unit: string;
  summary: string;
  body: string;
};

export const fullContractTemplates: FullContractTemplate[] = [
  {
    id: "auxiliary", title: "附属工程外包合同", description: "适用于涵洞、边沟、排水、防护、挡墙等按图纸与收方计量的工程。", contractType: "labor_subcontract", pricingMethod: "m3", unit: "方 / 项", summary: "附属工程外包：按设计图纸、变更、清单及经确认收方计量；明确里程、构件、双价、质量安全、结算和保修责任。",
    body: `附属工程外包合同（业务草案）

甲方（发包方）：【填写单位名称】
乙方（承包方）：【填写施工队/公司名称】
项目名称：【填写项目名称】
合同编号：【填写合同编号】
签订地点及日期：【填写】

第一条  工程范围
1. 乙方承包的工程范围为【填写起讫里程、构件名称及工程内容】，包括涵洞、边沟、排水、防护、挡墙及双方书面确认的附属工程。
2. 工程内容以施工图、经批准的设计变更、工程量清单、技术交底和甲方书面通知为准；未经书面确认的新增工程不得作为结算依据。

第二条  计价与计量
1. 计价方式：□固定总价  □综合单价  □按方/按米/按项计量。合同单价及清单详见附件一。
2. 工程量以甲方、监理（如有）及乙方共同确认的收方、隐蔽验收、测量记录为结算依据；构件须注明里程、图纸参数、数量和质量验收状态。
3. 单价口径应明确是否含人工、材料、机械、辅材、运输、税费、安全文明施工、临建、试验检测及其他费用。

第三条  工期与进度
1. 开工日期：【填写】；计划完工日期：【填写】。
2. 乙方应服从甲方总体施工组织、工序衔接和现场调度。因乙方原因影响节点的，按双方确认的处理规则承担责任。

第四条  质量、安全与文明施工
1. 乙方应按设计文件、现行规范、施工方案和技术交底施工，自行完成班组安全教育、劳动保护和作业面管理。
2. 乙方应对材料、工序、隐蔽工程和成品保护负责；不合格工程应按甲方要求无偿返工。
3. 乙方须遵守现场安全、环保、消防、交通和文明施工管理规定；事故责任按法律法规及双方最终签署约定执行。

第五条  结算与付款
1. 乙方按【月/节点】报送经确认的工程量；甲方按合同约定审核、扣除预付款、质量保证金、代扣代缴款项及已确认的违约扣款后支付。
2. 付款条件、付款比例、发票类型、税率、质保金比例和付款期限： 【填写】。
3. 未经确认的工程量、未经验收的工程或无有效资料的项目不纳入当期支付。

第六条  变更、索赔与资料
1. 图纸变更、现场签证、工程量增减和价格调整须经甲方书面确认后执行。
2. 乙方应及时提交收方、验收、试验、影像、人员与机械等资料；逾期或资料不全导致的结算延后由乙方承担相应责任。

第七条  违约、争议与其他
1. 任何一方违约应先书面通知整改；逾期未改的，守约方可按最终签署合同和适用法律处理。
2. 争议先协商；协商不成，按双方约定的管辖法院或仲裁机构解决。
3. 本草案须由项目法务/律师结合项目所在地法律、招标文件、税务和双方真实意思表示审阅后签署生效。

甲方（盖章）：____________  授权代表：____________
乙方（盖章/签字）：________  授权代表：____________
附件一：工程量清单及单价表；附件二：质量安全要求；附件三：结算资料清单。`,
  },
  {
    id: "transport", title: "渣土车运输合同", description: "运输路线、期间运价、确认趟量、油料结算和双方安全责任。", contractType: "transport", pricingMethod: "trip", unit: "趟", summary: "运输工作与路线、期间及计价按双方确认执行；设备详见系统档案清单。按有效票据确认趟量，约定油料费用、结算、双方安全责任、违约终止与争议处理。",
    body: `渣土车运输合同（业务草案）

甲方（委托方）：【填写单位名称】
乙方（承运方）：【填写运输公司/车主名称】
项目名称：【填写项目名称】
合同编号：【填写合同编号】

第一条  工作、路线与期间计价
运输【土石方/材料】，装土点【填写】，卸土点【填写】，路线及里程【填写】。运输期间【填写】至【填写】，按【趟/方/吨】计价，单价【填写】元/【单位】，合同金额【填写】元；含税口径及运价、路线调整确认方式【填写】。设备详见系统档案清单。

第二条  趟量确认、油料费用与结算
双方指定人员依据装卸票据、系统记录及异常复核结果确认有效趟次和运输量；有争议的记录共同核查，不直接计入已确认量。油料由【甲方/乙方】承担，甲方供油时按双方确认的领用记录、升数和油价核对扣减。司机、维修、保险、通行及其他费用分配【填写】。
按【日/周/月】对账，双方确认运费、油料及其他费用后，按【付款期限、发票及税费约定】支付。本合同不自动改变系统财务结算。

第三条  双方责任与安全
甲方负责作业安排、装卸场地协调和安全交底，合理调度并及时确认记录。乙方负责车辆维护、驾驶人员管理、所需证照保险和安全运输；禁止超载、超速、疲劳驾驶、违规倾倒，做好覆盖、冲洗及扬尘控制。事故立即报告并采取减损措施，责任根据原因、适用法律和双方约定划分，不免除任何一方依法应承担的责任。

第四条  违约、终止与争议
违约方收到通知后应在【期限】内整改，并按双方约定及实际责任处理损失；重大安全隐患可暂停作业。整改未成、履行条件变化或其他终止情形【填写】，双方确认已完成趟量、应付费用及退场安排。争议先协商，协商不成按双方确认的【管辖法院/仲裁机构】处理；未尽事项另行书面确认。

甲方（盖章/签字）：____________  授权代表：____________
乙方（盖章/签字）：____________  授权代表：____________
签订日期：____________`,
  },
  {
    id: "machinery", title: "工程机械租赁合同", description: "设备交付验收、租期计价、油料司机维修分配、月度代付、操作证与刷边坡技术确认。", contractType: "machinery_lease", pricingMethod: "month", unit: "台·月", summary: "设备详见系统档案清单，交付验收后按租期和确认单价计费；约定油料、司机、维修及进退场费用分配、项目部月度代付租赁费的抵扣、操作证核验、刷边坡技术确认、结算及安全责任。",
    body: `工程机械租赁合同（业务草案）

甲方（承租方）：【填写单位名称】
乙方（出租方）：【填写设备出租方名称】
项目名称：【填写项目名称】
合同编号：【填写合同编号】

第一条  设备交付验收与租期计价
设备详见系统档案清单。双方在交付、退场时共同确认设备状况、配件和验收记录，乙方提供权属、证照及保险资料，设备应满足约定作业要求。租期【填写】至【填写】，按【月/日/台班/小时】计费，单价【填写】元/【单位】，合同金额【填写】元；含税口径、不足整期及进退场日期确认方式【填写】。

第二条  油料、司机、维修与费用分配
油料由【填写】承担，按双方确认领用记录核对；司机/操作员由【填写】提供，工资及管理费用由【填写】承担。保养、维修、配件、保险、进退场及运输费用分配【填写】；设备故障停机、甲方安排待工的计费与维修期限【填写】。甲方合理使用设备，乙方及时维护；设备损坏按原因和双方责任处理。

第三条  操作资格与专项作业
乙方应在设备进场前提交与设备和作业相匹配、在有效期内的合格设备操作证，供甲方核验；证件编号、有效期及核验结果由双方在附件或交接记录中填写。操作员应具备刷边坡（边坡修整）所需的实际操作技术，并按现场交底和安全要求作业；未完成资料或技术核验的人员，不安排对应专项作业。

第四条  结算、月度代付及加班确认
双方指定人员确认台班、工时、停机和待工记录；加班须事先确认安排并留存双方认可的记录，加班单价及跨月规则【填写】。经双方确认，项目部可以每月通过工资发放渠道代付设备租赁费；每月代付金额以确认清单和付款凭证为准，作为已付租赁费逐笔从本合同租赁总额/应付租赁款中扣除，结算只支付余额，不重复计费或付款。设备租赁费与操作员工资分项列明，操作员工资责任按【填写】约定。本合同不自动创建工资或付款记录，实际付款须在对应业务模块办理。

第五条  双方安全责任
甲方负责现场作业条件、交叉施工协调和安全交底，按设备性能合理使用。乙方负责设备安全性能、所需证照保险及其提供的操作人员资格。双方遵守现场安全要求，事故及时报告、减损，事故责任根据原因、适用法律和双方约定划分，不免除依法应承担的责任。

第六条  违约、终止与争议
违约方收到通知后应在【期限】内整改；重大安全隐患可暂停作业。终止条件、提前通知期限及违约处理【填写】，退场时双方验收并结清已确认费用；履行受阻时及时通知并协商调整。争议先协商，协商不成按双方确认的【管辖法院/仲裁机构】处理；未尽事项另行书面确认。

甲方（盖章/签字）：____________  授权代表：____________
乙方（盖章/签字）：____________  授权代表：____________
签订日期：____________`,
  },
];

export function buildFullContractTemplatePrintHtml(editableBody: string) {
  return buildContractPrintHtml(editableBody, "合同模板预览");
}

export default function FullContractTemplates({ onApply }: { onApply: (template: FullContractTemplate) => void }) {
  const [selected, setSelected] = useState<FullContractTemplate | null>(null);
  const [preview, setPreview] = useState<FullContractTemplate | null>(null);
  const [editableBody, setEditableBody] = useState("");
  const open = (template: FullContractTemplate) => { setSelected(template); setEditableBody(template.body); };
  const print = (body: string) => {
    if (!body.trim()) { toast.error("合同正文为空，无法生成打印文档"); return; }
    try { printContractText(body, "合同模板预览"); } catch { toast.error("打印未完成，请重试"); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(editableBody); toast.success("合同正文已复制"); }
    catch { toast.error("当前浏览器无法自动复制，请手动选中文本复制"); }
  };
  return <>
    <Card className="min-w-0 border-[#d8e3e0]">
      <CardHeader><CardTitle className="flex items-center gap-2 text-base"><FileText className="h-4 w-4 text-[#1f5956]" />完整合同模板库</CardTitle><CardDescription>可预览、编辑、复制和打印；套用会将当前正文带入合同草稿保存。运输和机械设备从本项目系统档案选择，正文不重复抄录档案。模板仅为业务草案，签署前请由项目法务或律师审阅并确认占位条款。</CardDescription></CardHeader>
      <CardContent className="grid gap-3 lg:grid-cols-3">{fullContractTemplates.map(template => <Card key={template.id} className="min-w-0 border-[#e1e8e4]"><CardContent className="p-4"><p className="font-semibold text-[#203c48]">{template.title}</p><p className="mt-2 text-xs leading-5 text-slate-500">{template.description}</p><div className="mt-4 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => setPreview(template)}>完整合同预览</Button><Button size="sm" variant="outline" onClick={() => open(template)}>编辑正文</Button><Button size="sm" onClick={() => onApply(template)}>套用至合同草稿</Button></div></CardContent></Card>)}</CardContent>
    </Card>
    <Dialog open={Boolean(preview)} onOpenChange={value => { if (!value) setPreview(null); }}>
      <DialogContent className="flex h-[90dvh] max-h-[900px] min-w-0 flex-col overflow-hidden sm:max-w-5xl">
        <DialogHeader><DialogTitle>完整合同预览 · {preview?.title}</DialogTitle><DialogDescription>业务草案，非已签署版本；请核对主体、价款、期限及占位条款。</DialogDescription></DialogHeader>
        <article className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap break-words rounded border bg-white p-3 text-sm leading-7 text-slate-800 sm:p-6 [overflow-wrap:anywhere]">{preview?.body}</article>
        <DialogFooter className="shrink-0 gap-2"><Button type="button" variant="outline" onClick={() => { if (preview) { open(preview); setPreview(null); } }}>编辑正文</Button><Button type="button" onClick={() => { if (preview) print(preview.body); }}><Printer className="mr-1.5 h-4 w-4" />打印合同</Button></DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={Boolean(selected)} onOpenChange={value => { if (!value) setSelected(null); }}>
      <DialogContent className="flex h-[90dvh] max-h-[900px] min-w-0 flex-col overflow-hidden sm:max-w-5xl">
        <DialogHeader><DialogTitle>{selected?.title}</DialogTitle><DialogDescription>编辑后的正文可随合同草稿保存；占位条款和设备关联仍需确认。不是正式法律意见。</DialogDescription></DialogHeader>
        <Textarea aria-label="模板合同正文" value={editableBody} maxLength={MAX_CONTRACT_BODY_LENGTH} onChange={event => setEditableBody(event.target.value)} className="min-h-0 flex-1 resize-none text-sm leading-6" />
        <DialogFooter className="shrink-0 gap-2"><Button type="button" variant="outline" onClick={copy}><Copy className="mr-1.5 h-4 w-4" />复制正文</Button><Button type="button" variant="outline" onClick={() => print(editableBody)}><Printer className="mr-1.5 h-4 w-4" />打印</Button>{selected ? <Button type="button" onClick={() => { onApply({ ...selected, body: editableBody }); setSelected(null); }}>套用至合同草稿</Button> : null}</DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
