const assert = require('assert');
const path = require('path');

const poolPath = path.resolve(__dirname, '../backend/config/db.js');
const queries = [];
require.cache[poolPath] = {
  id: poolPath,
  filename: poolPath,
  loaded: true,
  exports: {
    query: async (sql, params) => {
      queries.push({ sql, params });
      return { rows: [{ parent_id: 1, children_names: 'Ward One' }] };
    },
  },
};

const { getParents } = require('../backend/controllers/adminController');

function createResponse() {
  return {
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
}

async function run() {
  let res = createResponse();
  await getParents({ query: { class_id: '17' } }, res);

  assert.deepStrictEqual(queries[0].params, [17]);
  assert.match(queries[0].sql, /e\.status = 'active'/);
  assert.match(queries[0].sql, /WHERE \$1::int IS NULL OR EXISTS/);
  assert.match(queries[0].sql, /AS children_names/);
  assert.strictEqual(res.body[0].children_names, 'Ward One');

  res = createResponse();
  await getParents({ query: {} }, res);
  assert.deepStrictEqual(queries[1].params, [null]);
  assert.strictEqual(res.statusCode, 200);

  res = createResponse();
  await getParents({ query: { class_id: 'invalid' } }, res);
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(queries.length, 2);

  console.log('Parent class filter tests passed.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
