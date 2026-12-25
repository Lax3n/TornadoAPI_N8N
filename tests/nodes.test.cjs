const assert = require('node:assert/strict');
const test = require('node:test');
const { TornadoApi } = require('../dist/nodes/TornadoApi/TornadoApi.node.js');
const { TornadoApiTrigger } = require('../dist/nodes/TornadoApi/TornadoApiTrigger.node.js');

const NODE = { name: 'Tornado API', type: 'tornadoApi', typeVersion: 1, parameters: {} };

async function run(values, { baseUrl = 'https://api.example.invalid', reply = async () => ({}), continueOnFail = false } = {}) {
	const requests = [];
	const [output] = await new TornadoApi().execute.call({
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
		continueOnFail: () => continueOnFail,
		getNode: () => NODE,
	});
	return { requests, output };
}

async function execute(values, options) {
	const { requests } = await run(values, options);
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

const OPTIONS_FROM_EXPRESSIONS = {
	clip_start: 0, clip_end: 90, folder: 2026, max_resolution: 1080, video_quality: '23', max_duration: ' 60 ',
};
const OPTIONS_FOR_THE_API = {
	clip_start: '0', clip_end: '90', folder: '2026', max_resolution: '1080', video_quality: 23, max_duration: 60,
};

test('expression results reach POST /jobs with the types it accepts', async () => {
	const url = 'https://example.com/video';
	const { body } = await execute({
		resource: 'job', operation: 'create', url, additionalOptions: { ...OPTIONS_FROM_EXPRESSIONS, filename: 0 },
	});
	assert.deepEqual(body, { url, ...OPTIONS_FOR_THE_API, filename: '0' });
});

test('expression results reach POST /jobs/bulk with the types it accepts', async () => {
	const { body } = await execute({
		resource: 'job', operation: 'createBulk', bulkOptions: OPTIONS_FROM_EXPRESSIONS,
		bulkUrls: { urlItems: [{ url: 'a', filename: 0 }, { url: 'b', filename: '' }] },
	});
	assert.deepEqual(body, {
		jobs: [{ url: 'a', filename: '0' }, { url: 'b', filename: undefined }],
		...OPTIONS_FOR_THE_API,
	});
});

test('a number given as a batch filename or a folder prefix is sent as text', async () => {
	const rename = await execute({
		resource: 'batch', operation: 'renameJobs', batchId: 'b1',
		renames: { renameItems: [{ job_id: 'j1', filename: 7 }] },
	});
	assert.deepEqual(rename.body, { renames: [{ job_id: 'j1', filename: '7' }] });
	const storage = await execute({
		resource: 'storage', operation: 'configureBlob', blobAccountName: 'x', blobContainer: 'x',
		blobOptions: { folder_prefix: 2026 },
	});
	assert.equal(storage.body.folder_prefix, '2026');
});

test('an unusable number is left for the API to refuse, a blank one is not sent', async () => {
	const values = { resource: 'job', operation: 'create', url: 'x' };
	const wrong = await execute({ ...values, additionalOptions: { video_quality: 'high' } });
	assert.equal(wrong.body.video_quality, 'high');
	const blank = await execute({ ...values, additionalOptions: { video_quality: '', max_duration: ' ' } });
	assert.deepEqual(blank.body, { url: 'x' });
});

// The API answers in plain text when a field has the wrong type, in JSON otherwise.
for (const [status, data, explanation] of [
	[400, { error: 'URL cannot be empty' }, 'URL cannot be empty'],
	[403, { error: 'budget_paused', message: 'Monthly budget reached.' }, 'Monthly budget reached.'],
	[422, 'Failed to deserialize the JSON body', 'Failed to deserialize the JSON body'],
	[502, '<html>Bad Gateway</html>', undefined],
]) {
	const text = `Request failed with status code ${status}`;
	const reply = async () => {
		throw Object.assign(new Error(text), { response: { status, data } });
	};
	const values = { resource: 'account', operation: 'getUsage' };

	test(`a ${status} answer is explained when the node stops`, async () => {
		await assert.rejects(run(values, { reply }), (error) => {
			assert.equal(error.description, explanation ?? text);
			return true;
		});
	});

	test(`a ${status} answer is explained when the workflow continues`, async () => {
		const { output } = await run(values, { reply, continueOnFail: true });
		// n8n sends an item to the error output only if it holds `error` alone or with `message`.
		const json = explanation ? { error: text, message: explanation } : { error: text };
		assert.deepEqual(output, [{ json, pairedItem: { item: 0 } }]);
	});
}

test('the original error no longer holds the request and its secrets', async () => {
	const failure = Object.assign(new Error('Request failed with status code 400'), {
		config: { headers: { 'x-api-key': 'sk_private' }, data: '{"secret_key":"private"}' },
		response: { status: 400, data: { error: 'Invalid bucket' } },
	});
	await assert.rejects(
		run({ resource: 'account', operation: 'getUsage' }, { reply: async () => { throw failure; } }),
		{ description: 'Invalid bucket' },
	);
	assert.doesNotMatch(JSON.stringify(failure), /private/);
});
