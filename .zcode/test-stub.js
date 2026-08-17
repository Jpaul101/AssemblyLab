// Supabase mock for local UI testing (injected by .zcode/test-server.js).
// Fakes auth + a tiny in-memory table store persisted in sessionStorage so
// saved quizzes survive page navigation during the test session.
(function () {
  var TEST_USER = {
    id: "11111111-1111-1111-1111-111111111111",
    email: "teacher@test.local",
    user_metadata: { full_name: "Test Teacher" }
  };

  function loadDB() {
    try {
      return JSON.parse(sessionStorage.getItem("__testDB") || "") || {};
    } catch (e) {
      return {};
    }
  }
  function saveDB(db) {
    try { sessionStorage.setItem("__testDB", JSON.stringify(db)); } catch (e) { /* ignore */ }
  }
  function table(db, name) {
    if (!Array.isArray(db[name])) db[name] = [];
    return db[name];
  }

  function seed(db) {
    if (db.__seeded) return;
    db.__seeded = true;
    table(db, "user_profiles").push({
      id: TEST_USER.id,
      email: TEST_USER.email,
      firstname: "Test",
      lastname: "Teacher",
      role: "professor"
    });
    saveDB(db);
  }

  function makeBuilder(tableName) {
    var filters = [];
    var order = null;
    var limit = null;
    var pendingInsert = null;
    var pendingUpdate = null;
    var single = false;
    var maybeSingle = false;

    var builder = {
      select: function () { return builder; },
      insert: function (payload) { pendingInsert = payload; return builder; },
      update: function (payload) { pendingUpdate = payload; return builder; },
      upsert: function (payload) { pendingInsert = payload; return builder; },
      eq: function (col, val) { filters.push({ col: col, val: val }); return builder; },
      order: function (col, opts) { order = { col: col, asc: !(opts && opts.ascending === false) }; return builder; },
      limit: function (n) { limit = n; return builder; },
      single: function () { single = true; return builder; },
      maybeSingle: function () { maybeSingle = true; return builder; },
      then: function (onFulfilled, onRejected) {
        return Promise.resolve().then(function () {
          return { data: run(), error: null };
        }).then(onFulfilled, onRejected);
      }
    };

    function matches(row) {
      return filters.every(function (f) {
        return String(row[f.col]) === String(f.val);
      });
    }

    function run() {
      var db = loadDB();
      seed(db);
      var rows = table(db, tableName);

      if (pendingInsert !== null) {
        var items = Array.isArray(pendingInsert) ? pendingInsert : [pendingInsert];
        var inserted = items.map(function (item) {
          var row = Object.assign({}, item);
          if (!row.id) row.id = "quiz-" + Math.random().toString(36).slice(2, 8);
          rows.push(row);
          return row;
        });
        saveDB(db);
        return single ? inserted[0] : inserted;
      }

      var result = rows.filter(matches);

      if (pendingUpdate !== null) {
        var updated = [];
        result.forEach(function (row) {
          Object.assign(row, pendingUpdate);
          updated.push(row);
        });
        saveDB(db);
        return updated;
      }

      if (order) {
        result = result.slice().sort(function (a, b) {
          var av = String(a[order.col] || "");
          var bv = String(b[order.col] || "");
          var cmp = av < bv ? -1 : av > bv ? 1 : 0;
          return order.asc ? cmp : -cmp;
        });
      }
      if (limit !== null) result = result.slice(0, limit);

      if (single) {
        if (!result.length && maybeSingle) return null;
        return result[0] || null;
      }
      return result;
    }

    return builder;
  }

  window.supabase = {
    auth: {
      getSession: function () {
        return Promise.resolve({
          data: { session: { user: TEST_USER, access_token: "fake-token" } },
          error: null
        });
      },
      getUser: function () {
        return Promise.resolve({ data: { user: TEST_USER }, error: null });
      },
      onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
      signOut: function () { return Promise.resolve({ error: null }); }
    },
    from: function (tableName) {
      return makeBuilder(tableName);
    }
  };

  console.log("[test-stub] Supabase mocked for local UI testing");
})();
