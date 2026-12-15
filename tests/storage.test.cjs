const assert = require('node:assert/strict');
const test = require('node:test');
const { TornadoApi } = require('../dist/nodes/TornadoApi/TornadoApi.node.js');

const baseUrl = 'https://storage.example.invalid';
const expected = {
  endpoint: 'https://s3.example.invalid', bucket: 'media', region: 'auto',
  access_key: 'access', secret_key: 'secret',
};

async function execute(operation, fields = {}) {
  const values = { resource: 'storage', operation, ...fields };
  const requests = [];
  const node = new TornadoApi();
  await node.execute.call({
    getInputData: () => [{ json: {} }],
    getCredentials: async () => ({ baseUrl, apiKey: 'fixture' }),
    getNodeParameter(name) {
      assert.ok(Object.hasOwn(values, name), name);
      return values[name];
    },
    helpers: { httpRequest: async request => { requests.push(request); return {}; } },
    continueOnFail: () => false,
    getNode: () => ({ name: 'TornadoApi' }),
  });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, baseUrl + '/user/s3');
  assert.equal(requests[0].headers['x-api-key'], 'fixture');
  return requests[0];
}

test('saved bucket workflows send the S3 payload using their original fields', async () => {
  const legacy = await execute('configureBucket', {
    endpoint: expected.endpoint, bucket: expected.bucket, region: expected.region,
    accessKey: expected.access_key, secretKey: expected.secret_key,
  });
  const current = await execute('configureS3', {
    s3Endpoint: expected.endpoint, s3Bucket: expected.bucket, s3Region: expected.region,
    s3AccessKey: expected.access_key, s3SecretKey: expected.secret_key, s3Options: {},
  });
  assert.equal(legacy.method, 'POST');
  assert.deepEqual(legacy.body, expected);
  assert.deepEqual(legacy, current);
});

test('both delete operations send a single DELETE without a body', async () => {
  const reset = await execute('resetBucket');
  assert.equal(reset.method, 'DELETE');
  assert.equal(reset.body, undefined);
  assert.deepEqual(reset, await execute('deleteS3'));
});

test('S3 folder options keep the workflow fields and use API field names', async () => {
  const request = await execute('configureS3', {
    s3Endpoint: expected.endpoint, s3Bucket: expected.bucket, s3Region: expected.region,
    s3AccessKey: expected.access_key, s3SecretKey: expected.secret_key,
    s3Options: { folder_name: 'uploads', folder_prefix: '2026' },
  });
  assert.deepEqual(request.body, { ...expected, base_folder: 'uploads', folder_prefix: '2026' });
});
