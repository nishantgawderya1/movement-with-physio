import { randomBytes } from 'node:crypto'
import { checkPassword, passwordHash, directory, exerciseIds } from './store.mjs'
import { makeRooms } from './rooms.mjs'

export function requireThat(value, message = 'This action is unavailable.', status = 400) {
  if (!value) throw Object.assign(new Error(message), { status })
}

function field(value, max = 500, optional = false) {
  requireThat(
    typeof value === 'string' && value.trim().length <= max && (optional || value.trim()),
    'Check the required fields and their length.',
  )
  return value.trim()
}
const number = (value, min, max) => Number.isInteger(value) && value >= min && value <= max
const within = (value, min, max) => Number.isFinite(value) && value >= min && value <= max

export function createApi(db) {
  const sessions = new Map()
  const rooms = makeRooms()
  const attempts = new Map()
  const one = (sql, ...args) => db.prepare(sql).get(...args)
  const all = (sql, ...args) => db.prepare(sql).all(...args)
  const run = (sql, ...args) => db.prepare(sql).run(...args)
  const filler = passwordHash(randomBytes(32).toString('hex'))

  function signIn(body, register) {
    const email = field(body.email, 150).toLowerCase()
    requireThat(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Enter a valid email address.')
    requireThat(
      typeof body.password === 'string' && body.password.length >= 10 && body.password.length <= 128,
      'Use a password with 10 to 128 characters.',
    )
    const recent = (attempts.get(email) || []).filter((at) => Date.now() - at < 60000)
    requireThat(recent.length < 8, 'Try again in a minute.', 429)
    attempts.set(email, [...recent, Date.now()])
    if (register) {
      requireThat(body.role === 'patient', 'Only patients can register here.', 403)
      requireThat(
        !one('SELECT 1 FROM users WHERE email=?', email),
        'An account already exists with that email.',
        409,
      )
      run(
        "INSERT INTO users(role,name,email,hash,goal) VALUES('patient',?,?,?,?)",
        field(body.name, 60),
        email,
        passwordHash(body.password),
        field(body.goal, 180, true),
      )
    }
    const user = one('SELECT * FROM users WHERE email=?', email)
    requireThat(
      checkPassword(body.password, user?.hash || filler) && user,
      'Check your email and password.',
      401,
    )
    requireThat(
      user.role === body.role,
      'This account belongs to the other portal. Choose the matching role to continue.',
      403,
    )
    attempts.delete(email)
    const token = randomBytes(32).toString('base64url')
    sessions.set(token, { id: user.id, expires: Date.now() + 12 * 3600000 })
    return { token, role: user.role }
  }

  function snapshot(user) {
    const patient = user.role === 'patient'
    const owner = patient ? 'patient' : 'therapist'
    const contacts = patient
      ? all(`SELECT ${directory} FROM users WHERE role='therapist'`)
      : all(
          `SELECT ${directory},goal FROM users WHERE id IN (
        SELECT patient FROM bookings WHERE therapist=? AND status IN ('confirmed','completed')
      )`,
          user.id,
        )
    const bookings = all(
      `SELECT b.*, u.name AS partner FROM bookings b
      JOIN users u ON u.id=b.${patient ? 'therapist' : 'patient'}
      WHERE b.${owner}=? ORDER BY b.start`,
      user.id,
    )
    const plans = all(`SELECT * FROM plans WHERE ${owner}=? ORDER BY created DESC,id`, user.id)
    const results = all(
      `SELECT r.*,p.patient,p.therapist,p.exercise,p.reps AS target
      FROM results r JOIN plans p ON p.id=r.plan WHERE p.${owner}=? ORDER BY r.at DESC`,
      user.id,
    )
    const messages = all(`SELECT * FROM messages WHERE ${owner}=? ORDER BY id`, user.id)
    const busy = patient
      ? all(
          `SELECT therapist,start FROM bookings
      WHERE status IN ('requested','confirmed') AND start>?`,
          Date.now() - 1800000,
        )
      : []
    return { user, contacts, bookings, plans, results, messages, busy }
  }

  return function route(action, token, b) {
    if (action === 'login' || action === 'register') return signIn(b, action === 'register')
    const session = sessions.get(token)
    requireThat(session && session.expires > Date.now(), 'Please sign in again.', 401)
    const u = one(`SELECT ${directory},email,goal FROM users WHERE id=?`, session.id)
    const patient = u.role === 'patient'
    const only = (role) => requireThat(u.role === role, 'This action belongs to the other portal.', 403)
    const related = (p, t) =>
      requireThat(
        number(p, 1, 1e9) &&
          number(t, 1, 1e9) &&
          one(
            "SELECT 1 FROM bookings WHERE patient=? AND therapist=? AND status IN ('confirmed','completed')",
            p,
            t,
          ),
        'A confirmed appointment is required.',
        403,
      )
    const booking = () => {
      const item =
        number(b.id, 1, 1e9) &&
        one('SELECT * FROM bookings WHERE id=? AND (patient=? OR therapist=?)', b.id, u.id, u.id)
      requireThat(item, 'Appointment unavailable.', 404)
      return item
    }
    switch (action) {
      case 'state':
        return snapshot(u)
      case 'logout':
        sessions.delete(token)
        rooms.leave(token)
        return {}
      case 'profile':
        run(
          'UPDATE users SET name=?,goal=? WHERE id=?',
          field(b.name, 60),
          patient ? field(b.goal, 180, true) : '',
          u.id,
        )
        break
      case 'book': {
        only('patient')
        requireThat(
          number(b.therapist, 1, 1e9) &&
            one("SELECT 1 FROM users WHERE id=? AND role='therapist'", b.therapist),
          'Select a therapist.',
        )
        requireThat(['home', 'clinic', 'video'].includes(b.kind), 'Select a session type.')
        const visit = b.instant ? Date.now() : b.start
        if (b.instant) requireThat(b.kind === 'video')
        else {
          requireThat(
            number(visit, Date.now(), Date.now() + 15 * 86400000),
            'Choose a future slot in the next two weeks.',
          )
          const ist = new Date(visit + 19800000)
          requireThat(
            ist.getUTCHours() >= 9 && ist.getUTCHours() < 18 && visit % 1800000 === 0,
            'Choose an available 30-minute slot.',
          )
        }
        requireThat(
          !one(
            `SELECT 1 FROM bookings WHERE (patient=? OR therapist=?) AND abs(start-?)<1800000
          AND status IN ('confirmed','requested')`,
            u.id,
            b.therapist,
            visit,
          ),
          'This time is already booked. Please choose another slot.',
          409,
        )
        run(
          `INSERT INTO bookings(patient,therapist,start,kind,status,reason,address)
          VALUES(?,?,?,?,'requested',?,?)`,
          u.id,
          b.therapist,
          visit,
          b.kind,
          field(b.reason, 180),
          b.kind === 'home' ? field(b.address, 180) : '',
        )
        break
      }
      case 'status': {
        const item = booking()
        if (b.status !== 'cancelled') only('therapist')
        const allowed = { requested: ['confirmed', 'cancelled'], confirmed: ['cancelled', 'completed'] }
        requireThat(
          allowed[item.status]?.includes(b.status),
          'This appointment has already changed.',
          409,
        )
        run(
          'UPDATE bookings SET status=?,summary=? WHERE id=?',
          b.status,
          b.status === 'completed' ? field(b.summary, 800) : '',
          item.id,
        )
        rooms.close(item.id)
        break
      }
      case 'assign':
        only('therapist')
        related(b.patient, u.id)
        requireThat(
          exerciseIds.includes(b.exercise) && number(b.reps, 1, 30),
          'Choose an exercise and 1 to 30 repetitions.',
        )
        db.exec('BEGIN')
        try {
          run(
            'UPDATE plans SET active=0 WHERE patient=? AND therapist=? AND exercise=?',
            b.patient,
            u.id,
            b.exercise,
          )
          run(
            'INSERT INTO plans(patient,therapist,exercise,reps,instructions,created) VALUES(?,?,?,?,?,?)',
            b.patient,
            u.id,
            b.exercise,
            b.reps,
            field(b.instructions, 300, true),
            Date.now(),
          )
          db.exec('COMMIT')
        } catch (err) {
          db.exec('ROLLBACK')
          throw err
        }
        break
      case 'retire':
        only('therapist')
        requireThat(
          number(b.id, 1, 1e9) &&
            run('UPDATE plans SET active=0 WHERE id=? AND therapist=? AND active=1', b.id, u.id).changes,
          'Exercise unavailable.',
          404,
        )
        break
      case 'record': {
        only('patient')
        const plan =
          number(b.plan, 1, 1e9) &&
          one('SELECT * FROM plans WHERE id=? AND active=1 AND patient=?', b.plan, u.id)
        requireThat(plan, 'This assignment is no longer active.', 409)
        requireThat(
          ['manual', 'camera', 'replay'].includes(b.source) && number(b.reps, 1, plan.reps),
          'Check your repetition count.',
        )
        requireThat(
          (b.tempo == null || within(b.tempo, 0, 3600)) && (b.range == null || number(b.range, 0, 180)),
        )
        requireThat(b.pain == null || number(b.pain, 0, 10))
        const manual = b.source === 'manual'
        run(
          'INSERT INTO results(plan,at,source,reps,range,tempo,pain,note) VALUES(?,?,?,?,?,?,?,?)',
          plan.id,
          Date.now(),
          b.source,
          b.reps,
          manual ? null : (b.range ?? null),
          manual ? null : (b.tempo ?? null),
          b.source === 'replay' ? null : (b.pain ?? null),
          field(b.note, 300, true),
        )
        break
      }
      case 'message': {
        const p = patient ? u.id : b.peer,
          t = patient ? b.peer : u.id
        related(p, t)
        run(
          'INSERT INTO messages(patient,therapist,author,body,at) VALUES(?,?,?,?,?)',
          p,
          t,
          u.id,
          field(b.body, 1000),
          Date.now(),
        )
        break
      }
      case 'room': {
        const item = booking()
        requireThat(
          item.kind === 'video' && item.status === 'confirmed',
          'Only confirmed video visits can be joined.',
          403,
        )
        return rooms.handle(item.id, token, u.role, b)
      }
      default:
        requireThat(false, 'No such action.', 404)
    }
    return snapshot(one(`SELECT ${directory},email,goal FROM users WHERE id=?`, u.id))
  }
}
