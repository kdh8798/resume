import { useState, useMemo } from "react"
import {
  useListCompanies,
  useDeleteCompany,
  useRecommendCompanies,
  useCreateCompany,
  useFetchPostings,
  useListResumes,
  getListCompaniesQueryKey,
} from "@workspace/api-client-react"
import type { JobPosting } from "@workspace/api-client-react"
import { Link } from "wouter"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import {
  Building2, Globe, Trash2, Plus, FileText, Star, RefreshCw,
  ChevronDown, Filter, X, CloudDownload, Check, ExternalLink,
  Loader2, Sparkles, CalendarPlus,
} from "lucide-react"
import { Skeleton } from "@/components/ui/skeleton"
import { useQueryClient } from "@tanstack/react-query"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"
import { useToast } from "@/hooks/use-toast"

// ── 필터 옵션 ────────────────────────────────────────────────────────────────
const CAREER_LEVELS      = ["신입", "1년이내", "3년이내"] as const
const EDUCATION_LEVELS   = ["전문대", "대학교", "석사"] as const
const RECRUITMENT_FIELDS = ["개발", "기획", "디자인", "영업", "품질관리", "테스터", "기타"] as const

// 필드별 색상
const FIELD_COLORS: Record<string, string> = {
  개발: "bg-blue-100 text-blue-700",
  기획: "bg-violet-100 text-violet-700",
  디자인: "bg-pink-100 text-pink-700",
  영업: "bg-orange-100 text-orange-700",
  품질관리: "bg-teal-100 text-teal-700",
  테스터: "bg-cyan-100 text-cyan-700",
  기타: "bg-slate-100 text-slate-600",
}
const CAREER_COLORS: Record<string, string> = {
  신입: "bg-emerald-100 text-emerald-700",
  "1년이내": "bg-lime-100 text-lime-700",
  "3년이내": "bg-amber-100 text-amber-700",
}

// ── 토글 필터 칩 ──────────────────────────────────────────────────────────────
function FilterChip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "px-3 py-1 rounded-full text-xs font-medium border transition-colors whitespace-nowrap",
        active
          ? "bg-primary text-primary-foreground border-primary"
          : "bg-background text-muted-foreground border-input hover:border-primary/60"
      )}
    >
      {label}
    </button>
  )
}

// ── 분류 배지 묶음 ────────────────────────────────────────────────────────────
function ClassificationBadges({
  careerLevel, educationLevel, recruitmentField,
}: { careerLevel?: string[] | null; educationLevel?: string | null; recruitmentField?: string[] | null }) {
  const hasBadges =
    (careerLevel?.length ?? 0) > 0 || educationLevel || (recruitmentField?.length ?? 0) > 0
  if (!hasBadges) return null
  return (
    <div className="flex flex-wrap gap-1.5">
      {(careerLevel ?? []).map(cl => (
        <span key={cl} className={cn("text-[10px] font-semibold px-2 py-0.5 rounded-full", CAREER_COLORS[cl] ?? "bg-slate-100 text-slate-600")}>{cl}</span>
      ))}
      {educationLevel && (
        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">{educationLevel} 이상</span>
      )}
      {(recruitmentField ?? []).map(rf => (
        <span key={rf} className={cn("text-[10px] font-semibold px-2 py-0.5 rounded-full", FIELD_COLORS[rf] ?? "bg-slate-100 text-slate-600")}>{rf}</span>
      ))}
    </div>
  )
}

// ── 채용공고 결과 다이얼로그 ──────────────────────────────────────────────────
function FetchedPostingsDialog({
  open,
  onClose,
  postings,
  onAdd,
  addingIds,
  addedIds,
}: {
  open: boolean
  onClose: () => void
  postings: JobPosting[]
  onAdd: (posting: JobPosting, index: number) => void
  addingIds: Set<number>
  addedIds: Set<number>
}) {
  return (
    <Dialog open={open} onOpenChange={v => { if (!v) onClose() }}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-primary" />
            AI 채용공고 검색 결과
          </DialogTitle>
          <DialogDescription>
            선택한 필터 조건에 맞는 채용공고입니다. 추가할 공고를 선택하세요.
          </DialogDescription>
        </DialogHeader>

        {postings.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-8">검색 결과가 없습니다.</p>
        ) : (
          <div className="space-y-3 mt-2">
            {postings.map((p, i) => (
              <div
                key={i}
                className={cn(
                  "rounded-lg border p-4 space-y-2 transition-colors",
                  addedIds.has(i) ? "bg-green-50 border-green-200" : "bg-background"
                )}
              >
                {/* 헤더 */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-sm leading-snug">{p.name}</p>
                    {p.siteUrl && (
                      <a
                        href={p.siteUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-primary hover:underline flex items-center gap-1 mt-0.5"
                      >
                        <Globe className="w-3 h-3" />{p.siteUrl}
                      </a>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant={addedIds.has(i) ? "outline" : "default"}
                    disabled={addingIds.has(i) || addedIds.has(i)}
                    onClick={() => onAdd(p, i)}
                    className={cn(
                      "shrink-0 gap-1.5 text-xs h-8",
                      addedIds.has(i) && "border-green-400 text-green-700 bg-green-50 hover:bg-green-50"
                    )}
                  >
                    {addingIds.has(i) ? (
                      <><Loader2 className="w-3 h-3 animate-spin" />추가 중</>
                    ) : addedIds.has(i) ? (
                      <><Check className="w-3 h-3" />추가됨</>
                    ) : (
                      <><Plus className="w-3 h-3" />추가</>
                    )}
                  </Button>
                </div>

                {/* 분류 배지 */}
                <ClassificationBadges
                  careerLevel={p.careerLevel}
                  educationLevel={p.educationLevel}
                  recruitmentField={p.recruitmentField}
                />

                {/* 인재상 */}
                {p.talentProfile && (
                  <p className="text-xs text-muted-foreground italic line-clamp-2">{p.talentProfile}</p>
                )}

                {/* 직무설명 */}
                {p.jobDescription && (
                  <p className="text-xs text-slate-600 line-clamp-3 whitespace-pre-line">{p.jobDescription}</p>
                )}

                {/* 채용공고 링크 */}
                {p.jobPostingUrl && (
                  <a
                    href={p.jobPostingUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                  >
                    <ExternalLink className="w-3 h-3" />채용공고 바로가기
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}


type DeadlineCandidate = { date: string; time: string; evidence: string }
function extractDeadline(text: string): DeadlineCandidate | null {
  const lines = text.replace(/\u00a0/g, " ").split(/\n|(?=접수기간)|(?=마감일)|(?=지원기간)|(?=접수마감)/).map(x => x.trim()).filter(Boolean)
  const datePattern = /(?:(20\d{2})\s*(?:[.\/-]|년)\s*)?(\d{1,2})\s*(?:[.\/-]|월)\s*(\d{1,2})\s*(?:일)?/g
  const now = new Date()
  const found: Array<DeadlineCandidate & {score:number}> = []
  for (const line of lines) {
    if (!/마감|접수기간|지원기간|지원마감|D-\d+/i.test(line)) continue
    const matches = [...line.matchAll(datePattern)]
    for (const [index, match] of matches.entries()) {
      let year = match[1] ? Number(match[1]) : now.getFullYear()
      const month = Number(match[2]), day = Number(match[3])
      if (!match[1] && month < now.getMonth()+1 && now.getMonth()+1-month > 6) year++
      const valid = new Date(Date.UTC(year,month-1,day))
      if (valid.getUTCFullYear() !== year || valid.getUTCMonth()+1 !== month || valid.getUTCDate() !== day) continue
      const date = [year,String(month).padStart(2,"0"),String(day).padStart(2,"0")].join("-")
      const after = line.slice((match.index??0)+match[0].length)
      const timeMatch = after.match(/^(?:\s*\([월화수목금토일]\))?\s*(?:(오전|오후)\s*)?(\d{1,2})\s*(?::|시)\s*(\d{2})?/)
      let time = ""
      if (timeMatch) {
        let hour = Number(timeMatch[2])
        const minute = Number(timeMatch[3]??0)
        if (timeMatch[1]==="오후" && hour<12) hour+=12
        if (timeMatch[1]==="오전" && hour===12) hour=0
        if (hour<24 && minute<60) time=String(hour).padStart(2,"0")+":"+String(minute).padStart(2,"0")
      }
      const score = (/마감|종료|까지/.test(line)?10:0) + (index===matches.length-1?3:0) + (match[1]?2:0)
      found.push({date,time,evidence:line.slice(0,250),score})
    }
    // 상대 날짜는 절대 날짜가 없을 때만 사용. 화면에 표시된 D-day는 캐시로 오래됐을 수 있음.
    const relative = line.match(/D-(\d{1,3})\b/i)
    if (relative) {
      const d = new Date(now.getFullYear(),now.getMonth(),now.getDate()+Number(relative[1]))
      found.push({date:[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-"),time:"",evidence:line.slice(0,250)+" (D-day 추정, 원본 확인 필요)",score:-10})
    }
  }
  found.sort((a,b)=>b.score-a.score)
  return found[0]??null
}

// ── 메인 컴포넌트 ─────────────────────────────────────────────────────────────
export default function CompaniesPage() {
  const { data: companies, isLoading } = useListCompanies()
  const { data: resumes } = useListResumes()
  const deleteCompany  = useDeleteCompany()
  const recommend      = useRecommendCompanies()
  const createCompany  = useCreateCompany()
  const fetchPostings  = useFetchPostings()
  const queryClient    = useQueryClient()
  const { toast }      = useToast()

  const [selectedResumeId, setSelectedResumeId] = useState<number | null>(null)

  const [deadlineCompany, setDeadlineCompany] = useState<{id:number;name:string;url:string|null;description:string|null}|null>(null)
  const [deadlineDate, setDeadlineDate] = useState("")
  const [deadlineTime, setDeadlineTime] = useState("")
  const [deadlineEvidence, setDeadlineEvidence] = useState("")
  const [deadlineLoading, setDeadlineLoading] = useState(false)
  const [deadlineSaving, setDeadlineSaving] = useState(false)
  const openDeadline = async (company: {id:number;name:string;jobPostingUrl?:string|null;jobDescription?:string|null}) => {
    setDeadlineCompany({id:company.id,name:company.name,url:company.jobPostingUrl??null,description:company.jobDescription??null})
    setDeadlineDate(""); setDeadlineTime(""); setDeadlineEvidence("")
    const fallback = extractDeadline(company.jobDescription??"")
    if (fallback) {setDeadlineDate(fallback.date);setDeadlineTime(fallback.time);setDeadlineEvidence(fallback.evidence)}
    if (!company.jobPostingUrl) return
    setDeadlineLoading(true)
    try {
      const response = await fetch("/api/companies/fetch-posting", {method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({url:company.jobPostingUrl})})
      const data = await response.json().catch(()=>({}))
      if (!response.ok) throw new Error(data.error??"공고를 읽지 못했습니다.")
      const found = extractDeadline([data.listingText??"",data.text??""].join("\n"))
      if (found) {setDeadlineDate(found.date);setDeadlineTime(found.time);setDeadlineEvidence(found.evidence)}
      else if (!fallback) toast({title:"마감일을 찾지 못했습니다",description:"공고를 확인하고 날짜를 직접 입력해 주세요."})
    } catch (error) {toast({title:"공고 조회 실패",description:error instanceof Error?error.message:"날짜를 직접 입력해 주세요.",variant:"destructive"})}
    finally {setDeadlineLoading(false)}
  }
  const saveDeadline = async () => {
    if (!deadlineCompany || !/^\d{4}-\d{2}-\d{2}$/.test(deadlineDate)) return
    setDeadlineSaving(true)
    try {
      const existingResponse = await fetch("/api/calendar/events",{credentials:"include"})
      if (!existingResponse.ok) throw new Error("기존 일정을 확인하지 못했습니다.")
      const existing: Array<{id:number;companyId:number|null;title:string;category:string}> = await existingResponse.json()
      const duplicate = existing.find(e=>e.companyId===deadlineCompany.id && e.category==="application" && e.title.endsWith("서류 접수 마감"))
      if (duplicate) {toast({title:"이미 등록된 마감 일정이 있습니다",description:"캘린더에서 기존 일정을 수정해 주세요."});return}
      const response = await fetch("/api/calendar/events",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({title:deadlineCompany.name+" 서류 접수 마감",date:deadlineDate,time:deadlineTime||null,category:"application",companyId:deadlineCompany.id,applicationStatus:"planned",notes:deadlineCompany.url?"채용 공고: "+deadlineCompany.url:"",sourceSkill:null})})
      if (!response.ok) {const data=await response.json().catch(()=>({}));throw new Error(data.error??"마감일 등록에 실패했습니다.")}
      toast({title:"마감일 등록 완료",description:"취업 캘린더에서 확인할 수 있습니다."})
      setDeadlineCompany(null)
    } catch(error) {toast({title:"등록 실패",description:error instanceof Error?error.message:"오류가 발생했습니다.",variant:"destructive"})}
    finally {setDeadlineSaving(false)}
  }


  // ── 활성 필터 상태 ──────────────────────────────────────────────────────────
  const [filterCareer,    setFilterCareer]    = useState<string[]>([])
  const [filterEducation, setFilterEducation] = useState<string[]>([])
  const [filterField,     setFilterField]     = useState<string[]>([])

  const toggleFilter = (set: React.Dispatch<React.SetStateAction<string[]>>, val: string) =>
    set(prev => prev.includes(val) ? prev.filter(v => v !== val) : [...prev, val])

  const hasActiveFilter = filterCareer.length > 0 || filterEducation.length > 0 || filterField.length > 0
  const clearFilters = () => { setFilterCareer([]); setFilterEducation([]); setFilterField([]) }

  // ── 채용공고 다이얼로그 상태 ────────────────────────────────────────────────
  const [dialogOpen,  setDialogOpen]  = useState(false)
  const [postings,    setPostings]    = useState<JobPosting[]>([])
  const [addingIds,   setAddingIds]   = useState<Set<number>>(new Set())
  const [addedIds,    setAddedIds]    = useState<Set<number>>(new Set())

  // ── 채용공고 가져오기 ───────────────────────────────────────────────────────
  const handleFetchPostings = () => {
    setAddingIds(new Set())
    setAddedIds(new Set())
    fetchPostings.mutate(
      {
        data: {
          careerLevel:     filterCareer.length     ? filterCareer     : undefined,
          educationLevel:  filterEducation.length  ? filterEducation[0] : undefined,
          recruitmentField: filterField.length     ? filterField      : undefined,
        },
      },
      {
        onSuccess: (data) => {
          setPostings(data)
          setDialogOpen(true)
        },
        onError: () => {
          toast({ title: "오류", description: "채용공고를 가져오지 못했습니다.", variant: "destructive" })
        },
      }
    )
  }

  // ── 공고 → 회사 추가 ────────────────────────────────────────────────────────
  const handleAddPosting = (posting: JobPosting, index: number) => {
    setAddingIds(prev => new Set(prev).add(index))
    createCompany.mutate(
      {
        data: {
          name:             posting.name,
          siteUrl:          posting.siteUrl ?? undefined,
          jobPostingUrl:    posting.jobPostingUrl ?? undefined,
          talentProfile:    posting.talentProfile ?? undefined,
          jobDescription:   posting.jobDescription ?? undefined,
          careerLevel:      posting.careerLevel ?? undefined,
          educationLevel:   posting.educationLevel ?? undefined,
          recruitmentField: posting.recruitmentField ?? undefined,
        },
      },
      {
        onSuccess: () => {
          setAddingIds(prev => { const s = new Set(prev); s.delete(index); return s })
          setAddedIds(prev => new Set(prev).add(index))
          queryClient.invalidateQueries({ queryKey: getListCompaniesQueryKey() })
          toast({ title: "추가 완료", description: `${posting.name}이(가) 회사 목록에 추가됐습니다.` })
        },
        onError: () => {
          setAddingIds(prev => { const s = new Set(prev); s.delete(index); return s })
          toast({ title: "오류", description: "회사 추가에 실패했습니다.", variant: "destructive" })
        },
      }
    )
  }

  // ── 필터 적용 ──────────────────────────────────────────────────────────────
  const filteredCompanies = useMemo(() => {
    if (!companies) return []
    return companies.filter(c => {
      if (filterCareer.length    > 0 && !filterCareer.some(f => (c.careerLevel ?? []).includes(f))) return false
      if (filterEducation.length > 0 && !filterEducation.includes(c.educationLevel ?? ""))         return false
      if (filterField.length     > 0 && !filterField.some(f => (c.recruitmentField ?? []).includes(f))) return false
      return true
    })
  }, [companies, filterCareer, filterEducation, filterField])

  const handleDelete = (id: number) => {
    deleteCompany.mutate({ id }, {
      onSuccess: () => queryClient.invalidateQueries({ queryKey: getListCompaniesQueryKey() }),
    })
  }

  const handleRecommend = () => {
    const rid = selectedResumeId ?? resumes?.[0]?.id
    if (!rid) return
    recommend.mutate(
      { data: { resumeId: rid } },
      { onSuccess: () => queryClient.invalidateQueries({ queryKey: getListCompaniesQueryKey() }) }
    )
  }

  const latestSyncedAt = companies?.[0]?.syncedAt
  const syncedLabel = latestSyncedAt
    ? new Date(latestSyncedAt).toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric" })
    : null

  const nextMonday = (() => {
    const d = new Date(); const day = d.getDay()
    const diff = day === 1 ? 7 : (8 - day) % 7
    d.setDate(d.getDate() + diff)
    return d.toLocaleDateString("ko-KR", { month: "long", day: "numeric" })
  })()

  const recommendedCount = companies?.filter(c => c.isRecommended).length ?? 0
  const selectedResume   = resumes?.find(r => r.id === selectedResumeId) ?? resumes?.[0]

  const sortedFiltered = [
    ...filteredCompanies.filter(c => c.isRecommended),
    ...filteredCompanies.filter(c => !c.isRecommended),
  ]

  return (
    <div className="space-y-6 animate-in fade-in duration-500">


      <Dialog open={!!deadlineCompany} onOpenChange={v=>{if(!v&&!deadlineSaving)setDeadlineCompany(null)}}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>채용 마감일 등록</DialogTitle>
            <DialogDescription>{deadlineCompany?.name}의 공고에서 확인한 마감일을 검토한 뒤 캘린더에 등록하세요.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {deadlineLoading && <p className="text-sm text-muted-foreground flex gap-2 items-center"><Loader2 className="w-4 h-4 animate-spin"/>채용 공고 확인 중...</p>}
            {deadlineEvidence && <p className="text-xs rounded-md bg-slate-50 p-3 break-words">추출 근거: {deadlineEvidence}</p>}
            {!deadlineLoading&&!deadlineDate&&<p className="text-sm text-amber-700">마감일을 자동으로 찾지 못했습니다. 공고를 확인하고 직접 입력해 주세요.</p>}
            <label className="block text-sm font-medium">마감 날짜<input type="date" required value={deadlineDate} onChange={e=>setDeadlineDate(e.target.value)} className="block w-full rounded-md border p-2 mt-1"/></label>
            <label className="block text-sm font-medium">마감 시간 (공고에 없으면 비워두세요)<input type="time" value={deadlineTime} onChange={e=>setDeadlineTime(e.target.value)} className="block w-full rounded-md border p-2 mt-1"/></label>
            {deadlineCompany?.url && <a className="text-sm text-primary underline" href={deadlineCompany.url} target="_blank" rel="noreferrer">원본 채용 공고 확인</a>}
            <Button className="w-full" disabled={deadlineLoading||deadlineSaving||!deadlineDate} onClick={()=>void saveDeadline()}>{deadlineSaving?"등록 중...":"캘린더에 등록하기"}</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── 헤더 ── */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">지원 회사 목록</h1>
          <p className="text-muted-foreground mt-1">지원하려는 회사 정보를 관리하세요.</p>
        </div>
        <Link
          href="/companies/new"
          className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow hover:bg-primary/90"
        >
          <Plus className="w-4 h-4 mr-2" /> 회사 추가
        </Link>
      </div>

      {/* ── 추천 + 동기화 패널 ── */}
      {!isLoading && (companies?.length ?? 0) > 0 && (
        <Card className="border-blue-100 bg-gradient-to-r from-blue-50/60 to-indigo-50/40">
          <CardContent className="py-4 px-5">
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 justify-between">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <RefreshCw className="w-4 h-4 text-blue-500 shrink-0" />
                <span>
                  {syncedLabel ? (
                    <>마지막 업데이트 <strong className="text-foreground">{syncedLabel}</strong> · 다음 업데이트 <strong className="text-foreground">{nextMonday}</strong></>
                  ) : "매주 월요일 오전 9시 자동 업데이트"}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {(resumes?.length ?? 0) > 1 ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" size="sm" className="gap-1.5 max-w-[200px]">
                        <FileText className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{selectedResume?.title ?? "이력서 선택"}</span>
                        <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-60" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {resumes?.map(r => (
                        <DropdownMenuItem
                          key={r.id}
                          onClick={() => setSelectedResumeId(r.id)}
                          className={r.id === (selectedResumeId ?? resumes[0]?.id) ? "bg-accent" : ""}
                        >
                          {r.title}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : selectedResume ? (
                  <span className="text-xs text-muted-foreground border rounded-md px-2.5 py-1.5 bg-background">
                    <FileText className="w-3 h-3 inline mr-1" />{selectedResume.title}
                  </span>
                ) : null}
                <Button
                  size="sm"
                  onClick={handleRecommend}
                  disabled={recommend.isPending || !selectedResume}
                  className="gap-1.5 bg-blue-600 hover:bg-blue-700 text-white"
                >
                  <Star className="w-3.5 h-3.5" />
                  {recommend.isPending ? "분석 중…" : "이력서로 추천 받기"}
                </Button>
                {recommendedCount > 0 && (
                  <Badge variant="secondary" className="shrink-0">추천 {recommendedCount}개</Badge>
                )}
              </div>
            </div>
            {recommend.isPending && (
              <p className="text-xs text-blue-600 mt-2 animate-pulse">
                AI가 이력서와 각 회사 채용 공고를 비교 분석 중입니다…
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── 필터 패널 ── */}
      {!isLoading && (companies?.length ?? 0) > 0 && (
        <div className="rounded-xl border bg-slate-50/60 px-4 py-3 space-y-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-700">
              <Filter className="w-3.5 h-3.5" /> 필터
            </span>
            <div className="flex items-center gap-2">
              {/* ── 채용공고 가져오기 아이콘 버튼 ── */}
              <button
                type="button"
                onClick={handleFetchPostings}
                disabled={!hasActiveFilter || fetchPostings.isPending}
                title={hasActiveFilter ? "필터 조건으로 채용공고 가져오기" : "필터를 먼저 선택하세요"}
                className={cn(
                  "flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border transition-all",
                  hasActiveFilter
                    ? "bg-primary text-primary-foreground border-primary hover:bg-primary/90 shadow-sm"
                    : "bg-background text-muted-foreground/50 border-input cursor-not-allowed"
                )}
              >
                {fetchPostings.isPending ? (
                  <><Loader2 className="w-3.5 h-3.5 animate-spin" />검색 중…</>
                ) : (
                  <><CloudDownload className="w-3.5 h-3.5" />채용공고 가져오기</>
                )}
              </button>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
                >
                  <X className="w-3 h-3" /> 초기화
                </button>
              )}
            </div>
          </div>

          {/* 경력구분 */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 w-14 shrink-0">경력구분</span>
            {CAREER_LEVELS.map(opt => (
              <FilterChip key={opt} label={opt} active={filterCareer.includes(opt)} onClick={() => toggleFilter(setFilterCareer, opt)} />
            ))}
          </div>

          {/* 학력 */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 w-14 shrink-0">학력</span>
            {EDUCATION_LEVELS.map(opt => (
              <FilterChip key={opt} label={opt} active={filterEducation.includes(opt)} onClick={() => toggleFilter(setFilterEducation, opt)} />
            ))}
          </div>

          {/* 모집분야 */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 w-14 shrink-0">모집분야</span>
            {RECRUITMENT_FIELDS.map(opt => (
              <FilterChip key={opt} label={opt} active={filterField.includes(opt)} onClick={() => toggleFilter(setFilterField, opt)} />
            ))}
          </div>

          {/* 안내 문구 */}
          <p className="text-[11px] text-muted-foreground pt-0.5">
            {hasActiveFilter
              ? <>전체 {companies?.length ?? 0}개 중 <strong className="text-foreground">{filteredCompanies.length}개</strong> 표시 · 필터 조건으로 채용공고를 가져와 목록에 추가할 수 있습니다.</>
              : "필터를 선택하면 해당 조건의 채용공고를 AI로 검색할 수 있습니다."}
          </p>
        </div>
      )}

      {/* 필터가 활성이지만 회사가 없을 때도 필터 패널 표시 */}
      {!isLoading && (companies?.length ?? 0) === 0 && (
        <div className="rounded-xl border bg-slate-50/60 px-4 py-3 space-y-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-700">
              <Filter className="w-3.5 h-3.5" /> 필터로 채용공고 찾기
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 w-14 shrink-0">경력구분</span>
            {CAREER_LEVELS.map(opt => (
              <FilterChip key={opt} label={opt} active={filterCareer.includes(opt)} onClick={() => toggleFilter(setFilterCareer, opt)} />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 w-14 shrink-0">학력</span>
            {EDUCATION_LEVELS.map(opt => (
              <FilterChip key={opt} label={opt} active={filterEducation.includes(opt)} onClick={() => toggleFilter(setFilterEducation, opt)} />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 w-14 shrink-0">모집분야</span>
            {RECRUITMENT_FIELDS.map(opt => (
              <FilterChip key={opt} label={opt} active={filterField.includes(opt)} onClick={() => toggleFilter(setFilterField, opt)} />
            ))}
          </div>
          <Button
            size="sm"
            onClick={handleFetchPostings}
            disabled={!hasActiveFilter || fetchPostings.isPending}
            className="gap-1.5 mt-1"
          >
            {fetchPostings.isPending ? (
              <><Loader2 className="w-4 h-4 animate-spin" />검색 중…</>
            ) : (
              <><CloudDownload className="w-4 h-4" />채용공고 가져오기</>
            )}
          </Button>
        </div>
      )}

      {/* ── 회사 카드 목록 ── */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map(i => <Skeleton key={i} className="h-48 rounded-xl" />)}
        </div>
      ) : companies?.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <Building2 className="w-12 h-12 text-muted-foreground/50 mb-4" />
            <h3 className="text-lg font-semibold">등록된 회사가 없습니다</h3>
            <p className="text-sm text-muted-foreground max-w-sm mt-2 mb-6">
              직접 추가하거나, 위 필터로 AI 채용공고를 검색해 가져올 수 있습니다.
            </p>
            <Link
              href="/companies/new"
              className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow hover:bg-primary/90"
            >
              직접 회사 등록
            </Link>
          </CardContent>
        </Card>
      ) : sortedFiltered.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Filter className="w-10 h-10 text-muted-foreground/40 mb-3" />
            <h3 className="text-base font-semibold">조건에 맞는 회사가 없습니다</h3>
            <p className="text-sm text-muted-foreground mt-1">
              위 <strong>채용공고 가져오기</strong> 버튼으로 AI가 조건에 맞는 공고를 찾아드립니다.
            </p>
            <Button variant="outline" size="sm" className="mt-4" onClick={clearFilters}>
              필터 초기화
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {sortedFiltered.map(company => (
            <Card
              key={company.id}
              className={cn(
                "flex flex-col transition-shadow",
                company.isRecommended ? "ring-2 ring-blue-400/60 shadow-md shadow-blue-100" : ""
              )}
            >
              <CardHeader className="pb-2">
                <CardTitle className="text-lg flex items-start gap-2">
                  <Building2 className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                  <span className="flex-1 leading-snug">{company.name}</span>
                  {company.isRecommended && (
                    <Badge className="shrink-0 gap-1 bg-blue-600 hover:bg-blue-600 text-white text-[11px] px-2 py-0.5">
                      <Star className="w-3 h-3 fill-white" />추천
                    </Badge>
                  )}
                </CardTitle>
                <CardDescription className="line-clamp-1">
                  {company.siteUrl || "웹사이트 미등록"}
                </CardDescription>
              </CardHeader>

              <CardContent className="flex-1 pt-0 space-y-2.5">
                <ClassificationBadges
                  careerLevel={company.careerLevel}
                  educationLevel={company.educationLevel}
                  recruitmentField={company.recruitmentField}
                />
                <div className="space-y-2 text-sm">
                  {company.jobPostingUrl && (
                    <div className="flex items-start gap-2 text-muted-foreground">
                      <Globe className="w-4 h-4 shrink-0 mt-0.5" />
                      <a href={company.jobPostingUrl} target="_blank" rel="noreferrer"
                        className="hover:underline text-primary line-clamp-1">
                        채용공고 바로가기
                      </a>
                    </div>
                  )}
                  {company.talentProfile && (
                    <div className="flex items-start gap-2 text-muted-foreground">
                      <FileText className="w-4 h-4 shrink-0 mt-0.5" />
                      <span className="line-clamp-2 text-xs">{company.talentProfile.split("/")[0]?.trim()}</span>
                    </div>
                  )}
                  {company.notes && (
                    <p className="text-[11px] text-muted-foreground/70 line-clamp-1 pt-0.5">{company.notes}</p>
                  )}
                </div>
              </CardContent>

              <CardFooter className="flex justify-between items-center bg-slate-50/50 py-3 border-t">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/companies/${company.id}`} className="text-sm font-medium text-primary hover:underline">상세보기</Link>
                  <Button size="sm" variant="outline" className="gap-1 text-xs" onClick={() => void openDeadline(company)}><CalendarPlus className="w-3.5 h-3.5"/>마감일 등록하기</Button>
                </div>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="ghost" size="icon" className="text-destructive hover:text-destructive hover:bg-destructive/10">
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>회사를 삭제하시겠습니까?</AlertDialogTitle>
                      <AlertDialogDescription>
                        이 작업은 되돌릴 수 없습니다. 회사 프로필이 영구적으로 삭제됩니다.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>취소</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => handleDelete(company.id)}
                        className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                      >
                        삭제
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}

      {/* ── 채용공고 결과 다이얼로그 ── */}
      <FetchedPostingsDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        postings={postings}
        onAdd={handleAddPosting}
        addingIds={addingIds}
        addedIds={addedIds}
      />
    </div>
  )
}
