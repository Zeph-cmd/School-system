const assert = require('assert');
const textOnlyMessage = require('../backend/middleware/textOnlyMessage');

function runMiddleware({ contentType = 'application/json', body = {} }, allowedFields = ['body']) {
  const req = {
    body,
    is: (type) => contentType.split(';')[0].trim() === type,
  };
  const res = {
    statusCode: 200,
    response: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(value) {
      this.response = value;
      return this;
    },
  };
  let continued = false;
  textOnlyMessage(allowedFields)(req, res, () => { continued = true; });
  return { res, continued };
}

function testAcceptsTextMessage() {
  const { res, continued } = runMiddleware({
    contentType: 'application/json; charset=utf-8',
    body: { body: 'Please bring your exercise book.' },
  });
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(continued, true);
}

function testRejectsFileUploadContentType() {
  const { res, continued } = runMiddleware({
    contentType: 'multipart/form-data',
    body: {},
  });
  assert.strictEqual(res.statusCode, 415);
  assert.strictEqual(continued, false);
}

function testRejectsAttachmentFields() {
  const { res, continued } = runMiddleware({
    body: { body: 'Message', attachment: 'data:application/pdf;base64,abc' },
  });
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(continued, false);
}

function testRejectsNonTextOrOversizedMessages() {
  const nonText = runMiddleware({ body: { body: { file: 'document.pdf' } } });
  assert.strictEqual(nonText.res.statusCode, 400);
  assert.strictEqual(nonText.continued, false);

  const oversized = runMiddleware({ body: { body: 'x'.repeat(5001) } });
  assert.strictEqual(oversized.res.statusCode, 400);
  assert.strictEqual(oversized.continued, false);
}

testAcceptsTextMessage();
testRejectsFileUploadContentType();
testRejectsAttachmentFields();
testRejectsNonTextOrOversizedMessages();
console.log('Text-only messaging tests passed.');
