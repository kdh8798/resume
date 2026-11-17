import { useState } from "react";
import { useListResumes, useListCompanies } from "@workspace/api-client-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertCircle, ArrowUpRight, CheckCircle2, Loader2, ShieldAlert, Sparkles, Target } from "lucide-react";

interface FitResult {
  companyName: string;
  resumeTitle: string;
  overallFitScore: number;
  fitSummary: string;
  matchedRequirements: Array<{ requirement: string; evidence: string; reason: string }>;
  gaps: Array<{ requirement: string; whyItMatters: string; existingEvidence: string }>;
  rejectionRisks: Array<{ reason: string; evidence: string; confidence: "high" | "medium" | "low" }>;
  recommendations: Array<{ priority: "high" | "medium" | "low"; action: string; reason: string }>;
  disclaimer: string;
}

const priorityLabel = { high: "우선 보완", medium: "보완 권장", low: "참고" };
const confidenceLabel = { high: "근거 높음", medium: "근거 보통", low: "근거 낮음" };

export default function CompanyFitPage() {
  const { data: resumes } = useListResumes();
  const { data: companies } = useListCompanies();
  const [resumeId, setResumeId] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<FitResult | null>(null);

  const analyze = async () => {
    if (!resumeId || !companyId) {
      toast.error("이력서와 지원 회사를 선택해주세요.");
      return;
    }
    setLoading(true);
    setResult(null);
    try {
      const response = await fetch(`/api/resumes/${resumeId}/company-fit`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId: Number(companyId) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "분석에 실패했습니다.");
      setResult(data as FitResult);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "분석에 실패했습니다.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8 animate-in fade-in duration-500">
      <div>
        <div className="flex items-center gap-2 text-primary text-sm font-semibold mb-2"><Target className="w-4 h-4" /> 기업 맞춤 분석</div>
        <h1 className="text-3xl font-bold tracking-tight">지원 회사와 내 이력서 비교</h1>
        <p className="text-muted-foreground mt-2">채용 요건과 이력서의 근거를 연결해 강점, 보완점, 예상 위험을 확인합니다.</p>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-lg">분석 대상 선택</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] items-end">
          <div className="space-y-2">
            <label className="text-sm font-medium">이력서</label>
            <Select value={resumeId} onValueChange={setResumeId}>
              <SelectTrigger><SelectValue placeholder="이력서를 선택하세요" /></SelectTrigger>
              <SelectContent>{resumes?.map((resume) => <SelectItem key={resume.id} value={String(resume.id)}>{resume.title}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium">지원 회사</label>
            <Select value={companyId} onValueChange={setCompanyId}>
              <SelectTrigger><SelectValue placeholder="회사를 선택하세요" /></SelectTrigger>
              <SelectContent>{companies?.map((company) => <SelectItem key={company.id} value={String(company.id)}>{company.name}</SelectItem>)}</SelectContent>
          </Select>
          </div>
          <Button onClick={analyze} disabled={loading || !resumeId || !companyId} className="gap-2">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {loading ? "분석 중..." : "적합도 분석"}
          </Button>
        </CardContent>
      </Card>

      {result && (
        <div className="space-y-6">
          <Card className="border-primary/30">
            <CardContent className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><div className="text-sm text-muted-foreground">{result.companyName} · {result.resumeTitle}</div><h2 className="text-xl font-bold mt-1">기업 적합도 분석 결과</h2></div>
                <div className="text-right"><div className="text-xs text-muted-foreground">AI 추정 적합도</div><div className="text-4xl font-bold text-primary tabular-nums">{result.overallFitScore}<span className="text-base text-muted-foreground">/100</span></div></div>
              </div>
              <p className="text-sm leading-7">{result.fitSummary}</p>
              <p className="text-xs text-muted-foreground border-t pt-3">{result.disclaimer}</p>
            </CardContent>
          </Card>

          <div className="grid gap-5 md:grid-cols-2">
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2 text-base"><CheckCircle2 className="w-4 h-4 text-emerald-600" />요건과 일치하는 강점</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                {result.matchedRequirements.map((item, index) => <div key={index} className="border-b last:border-0 pb-3 last:pb-0 space-y-1"><div className="font-semibold text-sm">{item.requirement}</div>{item.evidence && <blockquote className="border-l-2 pl-3 text-xs text-muted-foreground">“{item.evidence}”</blockquote>}<p className="text-sm">{item.reason}</p></div>)}
                {result.matchedRequirements.length === 0 && <p className="text-sm text-muted-foreground">확인된 항목이 없습니다.</p>}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2 text-base"><AlertCircle className="w-4 h-4 text-amber-600" />보완이 필요한 요건</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                {result.gaps.map((item, index) => <div key={index} className="border-b last:border-0 pb-3 last:pb-0 space-y-1"><div className="font-semibold text-sm">{item.requirement}</div><p className="text-sm text-muted-foreground">{item.whyItMatters}</p>{item.existingEvidence && <p className="text-xs">관련 이력: {item.existingEvidence}</p>}</div>)}
                {result.gaps.length === 0 && <p className="text-sm text-muted-foreground">추가 보완 요건이 없습니다.</p>}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-base"><ShieldAlert className="w-4 h-4 text-amber-600" />예상 불합격 위험 요인</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {result.rejectionRisks.map((item, index) => <div key={index} className="rounded-lg border p-4 space-y-2"><div className="flex items-center justify-between gap-2"><p className="font-medium text-sm">{item.reason}</p><Badge variant="outline">{confidenceLabel[item.confidence]}</Badge></div>{item.evidence && <p className="text-xs text-muted-foreground">관련 근거: {item.evidence}</p>}</div>)}
              {result.rejectionRisks.length === 0 && <p className="text-sm text-muted-foreground">뚜렷한 위험 요인이 확인되지 않았습니다.</p>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-base"><ArrowUpRight className="w-4 h-4" />개선 제안</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {result.recommendations.map((item, index) => <div key={index} className="flex gap-3 border-b last:border-0 pb-3 last:pb-0"><Badge variant={item.priority === "high" ? "destructive" : "outline"}>{priorityLabel[item.priority]}</Badge><div className="space-y-1"><p className="text-sm font-medium">{item.action}</p><p className="text-xs text-muted-foreground">{item.reason}</p></div></div>)}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
