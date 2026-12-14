const assert = require('assert');
const path = require('path');

const poolPath = path.resolve(__dirname, '../backend/config/db.js');
let query;
require.cache[poolPath] = {
  id: poolPath,
  filename: poolPath,
  loaded: true,
  exports: {
    query: async (sql, params) => {
      query = { sql, params };
      return { rows: [{ student_id: 17, current_class_name: 'Primary 2', current_term: 'Term 2' }] };
    },
  },
};

const { getMyChildren } = require('../backend/controllers/parentController');

async function run() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };

  await getMyChildren({ user: { user_id: 8 } }, res);

  assert.strictEqual(res.statusCode, 200);
  assert.deepStrictEqual(query.params, [8]);
  assert.match(query.sql, /COALESCE\(e\.term, 'Term 1'\) AS current_term/);
  assert.strictEqual(res.body[0].current_term, 'Term 2');
  console.log('Parent current-term tests passed.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
