// api/judge.js — serverless endpoint (POST /api/judge) that grades code-quiz
// answers authoritatively on submit. Auto-served by Vercel at /api/judge and
// mounted at the same path by backend/server.js.
const { gradeIO, gradeCompletion, DEFAULT_MAX_STEPS } = require('./_judge-engine.js');
// Point maths is shared with the browser so both award identical marks.
const { scoreFromCases, scoreFromCompletion } = require('../public/js/grading-rules.js');
const { supabase: envSupabase } = require('./_supabase.js');

const RATE_WINDOW_MS = 10 * 60 * 1000;
// Per student. One code question costs one call, and the client retries a few
// times on a transport blip, so a submission costs a handful. This has to stay
// well clear of that: the client refuses to record an attempt it could not grade
// (grading is automatic, so an ungraded attempt is never a valid result), which
// means hitting this limit would block a legitimate student's submit rather than
// merely degrade it. 30 was low enough for a long quiz on a flaky connection to
// reach it on retries alone.
const RATE_MAX = 200;
const buckets = new Map();

function rateHit(key) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || now >= b.reset) {
    b = { count: 0, reset: now + RATE_WINDOW_MS };
    buckets.set(key, b);
  }
  b.count += 1;
  if (buckets.size > 2000) {
    for (const [k, v] of buckets) {
      if (now >= v.reset) buckets.delete(k);
      if (buckets.size <= 1500) break;
    }
  }
  return b.count > RATE_MAX ? Math.ceil((b.reset - now) / 1000) : 0;
}

async function jwtUserId(req, supabase) {
  try {
    if (!supabase) return null;
    const h = req.headers.authorization || '';
    if (!h.startsWith('Bearer ')) return null;
    const token = h.slice(7);
    if (!token) return null;
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data || !data.user) return null;
    return data.user.id;
  } catch (e) { return null; }
}


module.exports = async function judgeHandler(req, res, ctx) {
  const supabase = (ctx && ctx.supabase) || envSupabase || null;
  try {
    const userId = await jwtUserId(req, supabase);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const wait = rateHit('judge:' + userId);
    if (wait) return res.status(429).json({ error: 'Too many submissions. Wait ' + wait + 's.', code: 'rate_limited' });

    const body = req.body || {};
    const { quizId, questionId, sourceCode } = body;
    if (!quizId || !questionId || typeof sourceCode !== 'string' || sourceCode.length > 5000) {
      return res.status(400).json({ error: 'Missing quizId/questionId/sourceCode, or source too long.' });
    }
    if (!supabase) return res.status(500).json({ error: 'Judge unavailable (Supabase not configured).' });

    const { data: quizRow, error } = await supabase
      .from('quizzes').select('questions').eq('id', String(quizId)).maybeSingle();
    if (error || !quizRow) return res.status(404).json({ error: 'Quiz not found.' });

    const questions = Array.isArray(quizRow.questions) ? quizRow.questions : [];
    const q = questions.find((x) => String(x.id) === String(questionId));
    if (!q || !q.gradingKind) return res.status(404).json({ error: 'Question is not auto-gradable.' });

    let result;
    if (q.gradingKind === 'io') {
      result = await gradeIO({ source: sourceCode, cases: Array.isArray(q.cases) ? q.cases : [], maxSteps: DEFAULT_MAX_STEPS });
    } else if (q.gradingKind === 'completion') {
      result = await gradeCompletion({
        source: sourceCode, expectedCode: q.expectedCode, expectedOutput: q.expectedOutput,
        input: q.sampleInput, maxSteps: DEFAULT_MAX_STEPS
      });
    } else {
      return res.status(404).json({ error: 'Unknown gradingKind.' });
    }

    return res.json({
      questionId: String(q.id),
      gradingKind: q.gradingKind,
      passed: result.passed,
      total: result.total,
      earnedPoints: q.gradingKind === 'completion'
        ? scoreFromCompletion(q.points, result.passed)
        : scoreFromCases(q.points, result.passed, result.total),
      perCase: result.perCase
    });
  } catch (e) {
    return res.status(500).json({ error: 'Judge failed: ' + String((e && e.message) || e).slice(0, 300) });
  }
};
