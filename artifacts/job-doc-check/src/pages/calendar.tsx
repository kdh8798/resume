import { useEffect, useMemo, useState } from "react"
import { CalendarDays, ChevronLeft, ChevronRight, Plus, Trash2, Pencil } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

type Category = "application" | "test" | "interview" | "study" | "other"
type Status = "planned" | "applied" | "screening" | "interview" | "offer" | "rejected" | "done"
interface Event {
  id: number
  title: string
  date: string
  time: string | null
  category: Category
  companyId: number | null
  applicationStatus: Status
  notes: string
  sourceSkill: string | null
}
interface Company { id: number; name: string }
type Draft = Omit<Event, "id">
const labels: Record<Category, string> = { application: "서류 지원", test: "코딩 테스트", interview: "면접", study: "역량 학습", other: "기타" }
const statusLabels: Record<Status, string> = { planned: "예정", applied: "지원 완료", screening: "서류 심사", interview: "면접 진행", offer: "최종 합격", rejected: "불합격", done: "완료" }
const colors: Record<Category, string> = { application: "bg-blue-100 text-blue-800", test: "bg-amber-100 text-amber-800", interview: "bg-emerald-100 text-emerald-800", study: "bg-violet-100 text-violet-800", other: "bg-slate-100 text-slate-700" }
const today = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-") }
const blank = (date: string, skill?: string): Draft => ({ title: skill ? `${skill} 학습` : "", date, time: null, category: skill ? "study" : "other", companyId: null, applicationStatus: "planned", notes: "", sourceSkill: skill ?? null })
async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "include", ...init, headers: { "Content-Type": "application/json", ...init?.headers } })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(body.error ?? "요청을 처리하지 못했습니다.")
  }
  return response.status === 204 ? undefined as T : response.json()
}
export default function CalendarPage() {
  const params = new URLSearchParams(window.location.search)
  const skill = params.get("skill")?.slice(0, 200) ?? undefined
  const [month, setMonth] = useState(() => new Date(today()+"T12:00:00"))
  const [events, setEvents] = useState<Event[]>([])
  const [companies, setCompanies] = useState<Company[]>([])
  const [selected, setSelected] = useState(today())
  const [editing, setEditing] = useState<number | null>(null)
  const [draft, setDraft] = useState<Draft>(() => blank(today(), skill))
  const [open, setOpen] = useState(Boolean(skill))
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(true)
  const load = async () => {
    const [ev, co] = await Promise.all([api<Event[]>("/api/calendar/events"), api<Company[]>("/api/companies")])
    setEvents(ev); setCompanies(co)
  }
  useEffect(() => {
    void load().catch((e: Error) => toast.error(e.message)).finally(() => setLoading(false))
  }, [])
  const calendar = useMemo(() => {
    const y = month.getFullYear(), m = month.getMonth()
    const start = new Date(y,m,1).getDay()
    const days = new Date(y,m+1,0).getDate()
    return Array.from({length: Math.ceil((start+days)/7)*7},(_,i) => {
      const day = i-start+1
      return day < 1 || day > days ? null : `${y}-${String(m+1).padStart(2,"0")}-${String(day).padStart(2,"0")}`
    })
  }, [month])
  const byDay = (date: string) => events.filter(e => e.date === date)
  const changeMonth = (offset: number) => setMonth(d => new Date(d.getFullYear(), d.getMonth()+offset, 1))
  const startCreate = (date: string) => { setSelected(date); setEditing(null); setDraft(blank(date)); setOpen(true) }
  const startEdit = (event: Event) => { setEditing(event.id); setDraft({title:event.title,date:event.date,time:event.time,category:event.category,companyId:event.companyId,applicationStatus:event.applicationStatus,notes:event.notes,sourceSkill:event.sourceSkill}); setOpen(true) }
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await api(`/api/calendar/events${editing ? "/"+editing : ""}`, { method: editing ? "PUT" : "POST", body: JSON.stringify(draft) })
      await load()
      setOpen(false); setEditing(null); setSelected(draft.date)
      setMonth(new Date(draft.date+"T12:00:00"))
      toast.success(editing ? "일정을 수정했습니다." : "일정을 등록했습니다.")
    } catch (err) { toast.error(err instanceof Error ? err.message : "저장 실패") }
    finally { setSaving(false) }
  }
  const remove = async (event: Event) => {
    if (!window.confirm(`"${event.title}" 일정을 삭제할까요?`)) return
    try { await api<void>(`/api/calendar/events/${event.id}`, {method:"DELETE"}); await load(); toast.success("삭제했습니다.") }
    catch (err) { toast.error(err instanceof Error ? err.message : "삭제 실패") }
  }
  return <div className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-3xl font-bold flex items-center gap-2"><CalendarDays className="w-7 h-7"/>취업 준비 캘린더</h1><p className="text-sm text-muted-foreground mt-2">지원 일정, 면접, 역량 학습을 한곳에서 관리하세요.</p></div>
      <Button onClick={() => startCreate(selected)}><Plus className="w-4 h-4 mr-1"/>일정 추가</Button>
    </div>
    <Card>
      <CardHeader><div className="flex items-center justify-between"><Button variant="outline" size="icon" onClick={()=>changeMonth(-1)} aria-label="이전 달"><ChevronLeft className="w-4 h-4"/></Button><CardTitle>{month.getFullYear()}년 {month.getMonth()+1}월</CardTitle><Button variant="outline" size="icon" onClick={()=>changeMonth(1)} aria-label="다음 달"><ChevronRight className="w-4 h-4"/></Button></div></CardHeader>
      <CardContent>
        <div className="grid grid-cols-7 text-center text-xs font-semibold text-slate-500 mb-2">{["일","월","화","수","목","금","토"].map(x=><div key={x}>{x}</div>)}</div>
        <div className="grid grid-cols-7 border-t border-l">{calendar.map((date,i)=><button key={i} type="button" disabled={!date} onClick={()=>{if(date){setSelected(date);setOpen(false)}}} className={`min-h-20 md:min-h-28 border-r border-b p-1 md:p-2 text-left overflow-hidden ${date===selected?"bg-indigo-50 ring-1 ring-inset ring-indigo-300":""} ${!date?"bg-slate-50": "hover:bg-slate-50"}`}>
          {date && <><span className={`text-xs font-semibold ${date===today()?"rounded-full bg-indigo-600 text-white px-1.5 py-0.5":""}`}>{Number(date.slice(-2))}</span><div className="mt-1 space-y-1">{byDay(date).slice(0,3).map(ev=><div key={ev.id} className={`rounded px-1 py-0.5 text-[10px] md:text-xs truncate ${colors[ev.category]}`}>{ev.title}</div>)}{byDay(date).length>3&&<div className="text-[10px] text-slate-500">+{byDay(date).length-3}개</div>}</div></>}
        </button>)}</div>
      </CardContent>
    </Card>
    <Card><CardHeader><div className="flex items-center justify-between"><CardTitle>{selected} 일정</CardTitle><Button variant="outline" size="sm" onClick={()=>startCreate(selected)}><Plus className="w-4 h-4 mr-1"/>추가</Button></div></CardHeader>
      <CardContent className="space-y-3">{loading?<p>불러오는 중...</p>:byDay(selected).length===0?<p className="text-sm text-muted-foreground">등록된 일정이 없습니다.</p>:byDay(selected).map(ev=><div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
        <div className="space-y-1"><div className="flex flex-wrap items-center gap-2"><span className={`text-xs px-2 py-0.5 rounded ${colors[ev.category]}`}>{labels[ev.category]}</span><strong>{ev.title}</strong><span className="text-xs text-muted-foreground">{ev.time??""}</span></div>
          <p className="text-xs text-muted-foreground">{ev.companyId ? companies.find(c=>c.id===ev.companyId)?.name??"삭제된 회사" : ""}{ev.category==="application" ? ` · ${statusLabels[ev.applicationStatus]}` : ""}</p>{ev.notes&&<p className="text-sm whitespace-pre-wrap">{ev.notes}</p>}{ev.sourceSkill&&<p className="text-xs text-violet-700">AI 분석 연동: {ev.sourceSkill}</p>}</div>
        <div className="flex gap-1"><Button size="icon" variant="outline" aria-label="수정" onClick={()=>startEdit(ev)}><Pencil className="w-4 h-4"/></Button><Button size="icon" variant="outline" aria-label="삭제" onClick={()=>void remove(ev)}><Trash2 className="w-4 h-4"/></Button></div>
      </div>)}</CardContent></Card>
    {open&&<Card><CardHeader><CardTitle>{editing?"일정 수정":"새 일정 등록"}</CardTitle></CardHeader><CardContent>
      <form onSubmit={e=>void save(e)} className="grid gap-4 md:grid-cols-2">
        <label className="text-sm font-medium md:col-span-2">일정 제목<input required maxLength={200} value={draft.title} onChange={e=>setDraft(d=>({...d,title:e.target.value}))} className="block mt-1 w-full rounded-md border p-2"/></label>
        <label className="text-sm font-medium">날짜<input required type="date" value={draft.date} onChange={e=>setDraft(d=>({...d,date:e.target.value}))} className="block mt-1 w-full rounded-md border p-2"/></label>
        <label className="text-sm font-medium">시간 (선택)<input type="time" value={draft.time??""} onChange={e=>setDraft(d=>({...d,time:e.target.value||null}))} className="block mt-1 w-full rounded-md border p-2"/></label>
        <label className="text-sm font-medium">일정 유형<select value={draft.category} onChange={e=>setDraft(d=>({...d,category:e.target.value as Category}))} className="block mt-1 w-full rounded-md border p-2">{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        <label className="text-sm font-medium">지원 회사 (선택)<select value={draft.companyId??""} onChange={e=>setDraft(d=>({...d,companyId:e.target.value?Number(e.target.value):null}))} className="block mt-1 w-full rounded-md border p-2"><option value="">선택 안 함</option>{companies.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        {draft.category==="application"&&<label className="text-sm font-medium">지원 상태<select value={draft.applicationStatus} onChange={e=>setDraft(d=>({...d,applicationStatus:e.target.value as Status}))} className="block mt-1 w-full rounded-md border p-2">{Object.entries(statusLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
        {draft.sourceSkill&&<p className="md:col-span-2 text-sm text-violet-700">AI 분석에서 가져온 학습 항목: {draft.sourceSkill}</p>}
        <label className="text-sm font-medium md:col-span-2">메모<textarea maxLength={5000} rows={3} value={draft.notes} onChange={e=>setDraft(d=>({...d,notes:e.target.value}))} className="block mt-1 w-full rounded-md border p-2"/></label>
        <div className="flex gap-2 md:col-span-2"><Button type="submit" disabled={saving}>{saving?"저장 중...":"저장"}</Button><Button type="button" variant="outline" onClick={()=>setOpen(false)}>취소</Button></div>
      </form>
    </CardContent></Card>}
  </div>
}
