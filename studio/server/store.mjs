import { DatabaseSync } from 'node:sqlite'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

const day = 86400000
export const directory = 'id,name,role,specialty'
export const exerciseIds = ['curl', 'raise', 'knee']

export function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + scryptSync(password, salt, 64).toString('hex')
}

export function checkPassword(password, stored) {
  const [salt] = stored.split(':')
  return timingSafeEqual(Buffer.from(passwordHash(password, salt)), Buffer.from(stored))
}

export function openStore(file) {
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 2000;
    CREATE TABLE IF NOT EXISTS users(
      id INTEGER PRIMARY KEY, role TEXT NOT NULL CHECK(role IN ('patient','therapist')),
      name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, hash TEXT NOT NULL, specialty TEXT,
      goal TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS bookings(
      id INTEGER PRIMARY KEY, patient INTEGER NOT NULL REFERENCES users,
      therapist INTEGER NOT NULL REFERENCES users, start INTEGER NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('video','home','clinic')),
      status TEXT NOT NULL CHECK(status IN ('requested','confirmed','cancelled','completed')),
      reason TEXT NOT NULL, address TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL DEFAULT ''
    );
    CREATE UNIQUE INDEX IF NOT EXISTS therapist_time ON bookings(therapist,start)
      WHERE status IN ('requested','confirmed');
    CREATE UNIQUE INDEX IF NOT EXISTS patient_time ON bookings(patient,start)
      WHERE status IN ('requested','confirmed');
    CREATE TABLE IF NOT EXISTS plans(
      id INTEGER PRIMARY KEY, patient INTEGER NOT NULL REFERENCES users,
      therapist INTEGER NOT NULL REFERENCES users, exercise TEXT NOT NULL, reps INTEGER NOT NULL,
      instructions TEXT NOT NULL, created INTEGER NOT NULL, active INTEGER DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS results(
      id INTEGER PRIMARY KEY, plan INTEGER NOT NULL REFERENCES plans,
      at INTEGER NOT NULL, source TEXT NOT NULL, reps INTEGER NOT NULL, range INTEGER,
      tempo REAL, pain INTEGER, note TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS messages(
      id INTEGER PRIMARY KEY, patient INTEGER NOT NULL REFERENCES users,
      therapist INTEGER NOT NULL REFERENCES users, author INTEGER NOT NULL REFERENCES users,
      body TEXT NOT NULL, at INTEGER NOT NULL
    );
  `)
  if (db.prepare('PRAGMA user_version').get().user_version === 0) {
    db.exec('BEGIN IMMEDIATE')
    try {
      if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
        seed(db)
      } else {
        const rename = db.prepare('UPDATE users SET name=? WHERE id=? AND role=? AND email=? AND name=?')
        rename.run('Nishant', 1, 'patient', 'aarav@example.test', 'Aarav Mehta')
        rename.run('Doctor Ayush', 2, 'therapist', 'meera@example.test', 'Dr Meera Rao')
      }
      db.exec('PRAGMA user_version = 1')
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }
  return db
}

function seed(db) {
  const now = Date.now()
  const addUser = db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,?)')
  addUser.run(
    1,
    'patient',
    'Nishant',
    'aarav@example.test',
    passwordHash('Aarav-demo-27'),
    null,
    'Get back to playing badminton',
  )
  addUser.run(
    2,
    'therapist',
    'Doctor Ayush',
    'meera@example.test',
    passwordHash('Meera-demo-27'),
    'Sports & orthopaedic physiotherapy',
    '',
  )
  addUser.run(
    3,
    'patient',
    'Isha Sen',
    'isha@example.test',
    randomBytes(32).toString('hex') + ':' + '0'.repeat(128),
    null,
    'Return to my daily walks',
  )
  const visit = db.prepare(
    'INSERT INTO bookings(patient,therapist,start,kind,status,reason,summary) VALUES(?,2,?,?,?,?,?)',
  )
  visit.run(
    1,
    now - 7 * day,
    'clinic',
    'completed',
    'Shoulder mobility',
    'We agreed to track movement at home and review it on video.',
  )
  visit.run(1, now + 10 * 60000, 'video', 'confirmed', 'Shoulder follow-up', '')
  visit.run(3, now - 4 * day, 'clinic', 'completed', 'Knee mobility', 'We set a goal for daily walks.')
  visit.run(3, now + day, 'home', 'requested', 'Review home practice', '')
  db.prepare("UPDATE bookings SET address='Block C, Demo Campus' WHERE kind='home'").run()
  const assign = db.prepare(
    'INSERT INTO plans(patient,therapist,exercise,reps,instructions,created) VALUES(?,2,?,?,?,?)',
  )
  assign.run(1, 'raise', 6, 'Use the same side as in our last appointment.', now - 7 * day)
  assign.run(1, 'curl', 8, 'Let me know how this feels at our next review.', now - 6 * day)
  assign.run(3, 'knee', 6, 'Use the seated setup from our appointment.', now - 4 * day)
  const record = db.prepare(
    "INSERT INTO results(plan,at,source,reps,range,tempo,pain,note) VALUES(?,?,'sample',?,?,?,?,?)",
  )
  for (const i of [6, 5, 3, 2, 1]) {
    record.run(1, now - i * day, 6, 80 - i * 3, 3 + i / 10, Math.ceil(i / 2) + 1, '')
    if (i < 5) record.run(2, now - i * day + 60000, 8, 97 - i * 3, 3.5, 2, '')
  }
  record.run(3, now - day, 5, 65, 3.2, 3, '')
  const message = db.prepare('INSERT INTO messages(patient,therapist,author,body,at) VALUES(1,2,?,?,?)')
  message.run(1, 'Can we review the shoulder raise together?', now - 3600000)
  message.run(2, 'Yes, let’s start with that in our video session.', now - 1800000)
}
