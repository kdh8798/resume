import { Router, type IRouter } from "express";
import { pool } from "@workspace/db";
import { requireAuth } from "../middlewares/auth";

const router: IRouter = Router();
const categories = ["application", "test", "interview", "study", "other"] as const;
const statuses = ["planned", "applied", "screening", "interview", "offer", "rejected", "done"] as const;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
let initialized: Promise<void> | null = null;

function ensureTable(): Promise<void> {
  if (!initialized) {
    initialized = pool.query(`
      CREATE TABLE IF NOT EXISTS career_calendar_events (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        title VARCHAR(200) NOT NULL,
        event_date DATE NOT NULL,
        event_time VARCHAR(5),
        category VARCHAR(20) NOT NULL DEFAULT 'other',
        company_id INTEGER,
        application_status VARCHAR(20) NOT NULL DEFAULT 'planned',
        notes TEXT NOT NULL DEFAULT '',
        source_skill VARCHAR(200),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `).then(() => undefined).catch((error: unknown) => {
      initialized = null;
      throw error;
    });
  }
  return initialized;
}
function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !datePattern.test(value)) return false;
  const d = new Date(value + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
function parseInput(body: Record<string, unknown>) {
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const date = body.date;
  const time = body.time === "" || body.time == null ? null : body.time;
  const category = body.category ?? "other";
  const status = body.applicationStatus ?? "planned";
  const notes = typeof body.notes === "string" ? body.notes.trim() : "";
  const skill = typeof body.sourceSkill === "string" ? body.sourceSkill.trim() : "";
  const companyId = body.companyId === "" || body.companyId == null ? null : Number(body.companyId);
  if (!title || title.length > 200 || !validDate(date) ||
      (time !== null && (typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) ||
      !categories.includes(category as typeof categories[number]) ||
      !statuses.includes(status as typeof statuses[number]) ||
      notes.length > 5000 || skill.length > 200 ||
      (companyId !== null && (!Number.isSafeInteger(companyId) || companyId <= 0))) return null;
  return { title, date, time, category, status, notes, skill: skill || null, companyId };
}
async function companyOwned(userId: number, companyId: number | null): Promise<boolean> {
  if (companyId === null) return true;
  const result = await pool.query("SELECT id FROM companies WHERE id = $1 AND user_id = $2", [companyId, userId]);
  return result.rowCount !== null && result.rowCount > 0;
}
const projection = `id, title, to_char(event_date, 'YYYY-MM-DD') AS date,
 event_time AS time, category, company_id AS "companyId",
 application_status AS "applicationStatus", notes, source_skill AS "sourceSkill"`;

router.get("/calendar/events", requireAuth, async (req, res): Promise<void> => {
  try {
    await ensureTable();
    const rows = await pool.query(
      `SELECT ${projection} FROM career_calendar_events WHERE user_id = $1 ORDER BY event_date, event_time NULLS LAST, id`,
      [req.session.userId!]);
    res.json(rows.rows);
  } catch { res.status(500).json({ error: "일정을 불러오지 못했습니다." }); }
});

router.post("/calendar/events", requireAuth, async (req, res): Promise<void> => {
  const data = parseInput(req.body ?? {});
  if (!data) { res.status(400).json({ error: "일정 입력값을 확인해주세요." }); return; }
  try {
    await ensureTable();
    if (!(await companyOwned(req.session.userId!, data.companyId))) {
      res.status(400).json({ error: "등록되지 않은 회사입니다." }); return;
    }
    const saved = await pool.query(
      `INSERT INTO career_calendar_events
       (user_id, title, event_date, event_time, category, company_id, application_status, notes, source_skill)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${projection}`,
      [req.session.userId!, data.title, data.date, data.time, data.category, data.companyId, data.status, data.notes, data.skill]);
    res.status(201).json(saved.rows[0]);
  } catch { res.status(500).json({ error: "일정 저장에 실패했습니다." }); }
});

router.put("/calendar/events/:id", requireAuth, async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  const data = parseInput(req.body ?? {});
  if (!Number.isSafeInteger(id) || id <= 0 || !data) {
    res.status(400).json({ error: "일정 입력값을 확인해주세요." }); return;
  }
  try {
    await ensureTable();
    if (!(await companyOwned(req.session.userId!, data.companyId))) {
      res.status(400).json({ error: "등록되지 않은 회사입니다." }); return;
    }
    const saved = await pool.query(
      `UPDATE career_calendar_events SET title=$3, event_date=$4, event_time=$5,
       category=$6, company_id=$7, application_status=$8, notes=$9, source_skill=$10
       WHERE id=$1 AND user_id=$2 RETURNING ${projection}`,
      [id, req.session.userId!, data.title, data.date, data.time, data.category, data.companyId, data.status, data.notes, data.skill]);
    if (!saved.rowCount) { res.status(404).json({ error: "일정을 찾을 수 없습니다." }); return; }
    res.json(saved.rows[0]);
  } catch { res.status(500).json({ error: "일정 수정에 실패했습니다." }); }
});

router.delete("/calendar/events/:id", requireAuth, async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) { res.status(400).json({ error: "잘못된 일정 ID입니다." }); return; }
  try {
    await ensureTable();
    const deleted = await pool.query("DELETE FROM career_calendar_events WHERE id=$1 AND user_id=$2 RETURNING id", [id, req.session.userId!]);
    if (!deleted.rowCount) { res.status(404).json({ error: "일정을 찾을 수 없습니다." }); return; }
    res.sendStatus(204);
  } catch { res.status(500).json({ error: "일정 삭제에 실패했습니다." }); }
});

export default router;
