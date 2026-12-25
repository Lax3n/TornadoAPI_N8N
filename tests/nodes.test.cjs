const assert = require('node:assert/strict');
const test = require('node:test');
const { TornadoApi } = require('../dist/nodes/TornadoApi/TornadoApi.node.js');
const { TornadoApiTrigger } = require('../dist/nodes/TornadoApi/TornadoApiTrigger.node.js');

const NODE = { name: 'Tornado API', type: 'tornadoApi', typeVersion: 1, parameters: {} };

async function execute(values, { baseUrl = 'https://api.example.invalid', reply = async () => ({}) } = {}) {
	const requests = [];
	await new TornadoApi().execute.call({
		getInputData: () => [{ json: {} }],
		getCredentials: async () => ({ baseUrl, apiKey: 'fixture' }),
		getNodeParameter(name) {
			assert.ok(Object.hasOwn(values, name), name);
			return values[name];
		},
		helpers: {
			httpRequest: async (request) => {
				requests.push(request);
				return await reply(request);
			},
		},
		continueOnFail: () => false,
		getNode: () => NODE,
	});
	assert.equal(requests.length, 1);
	return requests[0];
}

async function receive(body, event, options = {}) {
	const values = { event, options };
	return await new TornadoApiTrigger().webhook.call({
		getBodyData: () => body,
		getNodeParameter: (name) => values[name],
	});
}

for (const [event, types] of Object.entries({
	all: ['job_completed', 'job_failed', 'job_warning', 'job_skipped', 'batch_completed', 'progress'],
	completed: ['job_completed'],
	failed: ['job_failed', 'job_warning'],
	batch_completed: ['batch_completed'],
	progress: ['progress'],
})) {
	test(`trigger "${event}" starts on ${types.join(', ')} only`, async () => {
		for (const type of ['job_completed', 'job_failed', 'job_warning', 'job_skipped', 'batch_completed', 'progress']) {
			const body = { type, job_id: 'j1' };
			// `{}` answers 200 without starting the workflow; noWebhookResponse would
			// leave the API without an answer.
			assert.deepEqual(
				await receive(body, event),
				types.includes(type) ? { workflowData: [[{ json: body }]] } : {},
				type,
			);
		}
	});
}

test('trigger filters answer without starting the workflow', async () => {
	const job = { type: 'job_completed', job_id: 'j1' };
	assert.deepEqual(await receive(job, 'all', { jobId: 'j2' }), {});
	assert.ok((await receive(job, 'all', { jobId: 'j1' })).workflowData);
	const batch = { type: 'batch_completed', batch_id: 'b1' };
	assert.deepEqual(await receive(batch, 'all', { batchId: 'b2' }), {});
	assert.ok((await receive(batch, 'all', { batchId: 'b1' })).workflowData);
});

test('the scheduled stream option reaches the API', async () => {
	const url = 'https://example.com/live';
	const single = await execute({
		resource: 'job', operation: 'create', url, additionalOptions: { wait_for_live: true },
	});
	assert.deepEqual(single.body, { url, wait_for_video: true });
	const bulk = await execute({
		resource: 'job', operation: 'createBulk',
		bulkUrls: { urlItems: [{ url }] }, bulkOptions: { wait_for_live: true },
	});
	assert.equal(bulk.body.wait_for_video, true);
});

for (const [operation, options, fields] of [
	['configureS3', 's3Options', ['s3Endpoint', 's3Bucket', 's3Region', 's3AccessKey', 's3SecretKey']],
	['configureBlob', 'blobOptions', ['blobAccountName', 'blobContainer']],
	['configureGcs', 'gcsOptions', ['gcsProjectId', 'gcsBucket', 'gcsServiceAccountJson']],
	['configureOss', 'ossOptions', ['ossEndpoint', 'ossBucket', 'ossAccessKeyId', 'ossAccessKeySecret']],
]) {
	test(`${operation} sends the base folder`, async () => {
		const values = Object.fromEntries(fields.map((field) => [field, 'x']));
		const { body } = await execute({
			resource: 'storage', operation, ...values, [options]: { folder_name: 'uploads' },
		});
		assert.equal(body.base_folder, 'uploads');
		assert.equal('folder_name' in body, false);
	});
}

test('URLs survive a trailing slash and an unusual ID', async () => {
	const { url } = await execute(
		{ resource: 'job', operation: 'getStatus', jobId: 'a/b?c' },
		{ baseUrl: 'https://api.example.invalid/' },
	);
	assert.equal(url, 'https://api.example.invalid/jobs/a%2Fb%3Fc');
});

test('an API error keeps its status, its explanation and the failing item', async () => {
	const failure = Object.assign(new Error('Request failed with status code 403'), {
		response: { status: 403, data: { error: 'Storage quota exceeded' } },
	});
	await assert.rejects(
		execute({ resource: 'account', operation: 'getUsage' }, { reply: async () => { throw failure; } }),
		(error) => {
			assert.equal(error.httpCode, '403');
			assert.equal(error.description, 'Storage quota exceeded');
			assert.equal(error.context.itemIndex, 0);
			return true;
		},
	);
});
