// Small adapter for the node:sqlite methods used by Studio. sql.js invalidates
// prepared statements on export, so each individual query owns its statement.
export class DatabaseSync {
  constructor({ SQL, snapshot }) {
    this.db = new SQL.Database(snapshot)
    this.dirty = !snapshot
  }

  exec(sql) {
    this.db.exec(sql)
    if (sql.startsWith('PRAGMA user_version = ')) this.dirty = true
    if (sql === 'ROLLBACK') this.dirty = false
  }

  prepare(sql) {
    const read = (params, first) => {
      const rows = []
      const statement = this.db.prepare(sql)
      try {
        statement.bind(params)
        while (statement.step()) {
          if (first) return statement.getAsObject()
          rows.push(statement.getAsObject())
        }
        if (!first) return rows
      } finally {
        statement.free()
      }
    }
    return {
      get: (...params) => read(params, true),
      all: (...params) => read(params, false),
      run: (...params) => {
        this.db.run(sql, params)
        const changes = this.db.getRowsModified()
        if (changes) this.dirty = true
        return { changes }
      },
    }
  }

  snapshot() {
    const bytes = this.db.export()
    // The underlying handle was reopened. Connection PRAGMAs need restoring.
    this.db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 2000;')
    this.dirty = false
    return bytes
  }
}
