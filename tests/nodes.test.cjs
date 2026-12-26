const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const { TornadoApi } = require('../dist/nodes/TornadoApi/TornadoApi.node.js');
const { TornadoApiTrigger } = require('../dist/nodes/TornadoApi/TornadoApiTrigger.node.js');

const read = (name) => readFileSync(join(__dirname, '..', name), 'utf8');
const { properties } = new TornadoApi().description;
const findProperty = (name, resource) =>
	properties.find((p) => p.name === name && (!resource || p.displayOptions.show.resource.includes(resource)));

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
	const answer = {};
	const result = await new TornadoApiTrigger().webhook.call({
		getBodyData: () => body,
		getNodeParameter: (name) => values[name],
		getResponseObject: () => ({
			status(code) {
				answer.status = code;
				return this;
			},
			json(content) {
				answer.content = content;
			},
		}),
	});
	return { ...result, ...answer };
}

const TYPES = [
	'job_processing', 'progress', 'alert_retry_failure', 'job_completed', 'job_failed', 'job_warning', 'job_skipped',
	'batch_completed', 'type_added_later',
];
const TYPES_BY_EVENT = {
	all: TYPES,
	batch_completed: ['batch_completed'],
	completed: ['job_completed'],
	failed: ['job_failed', 'job_warning'],
	skipped: ['job_skipped'],
	progress: ['progress'],
};

for (const { value: event } of new TornadoApiTrigger().description.properties.find((p) => p.name === 'event').options) {
	test(`trigger "${event}" starts on its own notifications only`, async () => {
		for (const type of TYPES) {
			const body = { type, job_id: 'j1' };
			// `{}` answers 200 without starting the workflow; noWebhookResponse would
			// leave the API without an answer.
			assert.deepEqual(
				await receive(body, event),
				TYPES_BY_EVENT[event].includes(type) ? { workflowData: [[{ json: body }]] } : {},
				type,
			);
		}
	});
}

for (const [name, type, data, events] of [
	['job.completed', 'job_completed', { job_id: 'j1', status: 'completed', s3_url: 'https://x' }, ['all', 'completed']],
	['job.failed', 'job_failed', { job_id: 'j1', status: 'warning', error: 'Private video' }, ['all', 'failed']],
	['job.warning', 'job_warning', { job_id: 'j1', status: 'warning' }, ['all', 'failed']],
	['batch.completed', 'batch_completed', { batch_id: 'b1', status: 'completed' }, ['all', 'batch_completed']],
	// Refusing a budget event would make the dashboard send it again at every budget check.
	['budget.cap_reached', 'budget_cap_reached', { org_id: 'o1', paused: true }, ['all']],
]) {
	test(`the dashboard event ${name} is read like ${type}`, async () => {
		const body = { event: name, at: '2026-12-25T00:00:00+00:00', delivery_id: 'whd_1', data };
		for (const event of Object.keys(TYPES_BY_EVENT)) {
			assert.deepEqual(
				await receive(body, event),
				events.includes(event) ? { workflowData: [[{ json: { ...data, ...body, type } }]] } : {},
				event,
			);
		}
	});
}

test('a body that is not a Tornado notification is refused, not acknowledged', async () => {
	for (const body of [{}, { job_id: 'j1' }, { event: 'job.completed' }, { event: 'job.completed', data: null }]) {
		for (const event of Object.keys(TYPES_BY_EVENT)) {
			const { status, noWebhookResponse, workflowData } = await receive(body, event);
			assert.deepEqual([status, noWebhookResponse, workflowData], [400, true, undefined], event);
		}
	}
});

test('trigger filters answer without starting the workflow', async () => {
	for (const job of [
		{ type: 'job_completed', job_id: 'j1', batch_id: 'b1' },
		{ type: 'batch_completed', job_id: 'j1', batch_id: 'b1' },
		{ event: 'job.completed', data: { job_id: 'j1', batch_id: 'b1' } },
	]) {
		assert.deepEqual(await receive(job, 'all', { jobId: 'j2' }), {});
		assert.deepEqual(await receive(job, 'all', { batchId: 'b2' }), {});
		assert.ok((await receive(job, 'all', { jobId: 'j1', batchId: 'b1' })).workflowData);
	}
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

const takesId = (name) => findProperty(name).displayOptions.show.operation;
for (const [resource, idName, path] of [['job', 'jobId', '/jobs/'], ['batch', 'batchId', '/batch/']]) {
	for (const operation of takesId(idName)) {
		test(`${resource} ${operation} survives a trailing slash and an unusual ID`, async () => {
			const { url } = await execute(
				{ resource, operation, [idName]: 'a/b?c', renames: {} },
				{ baseUrl: 'https://api.example.invalid/' },
			);
			assert.ok(`${url}/`.startsWith(`https://api.example.invalid${path}a%2Fb%3Fc/`), url);
		});
	}
}

test('every status filter reaches the API', async () => {
	const { options } = findProperty('listOptions').options.find((option) => option.name === 'status');
	const documented = ['', 'cancelled', 'completed', 'failed', 'pending', 'processing', 'skipped', 'warning'];
	assert.deepEqual(options.map(({ value }) => value).sort(), documented);
	for (const { value: status } of options) {
		const { qs } = await execute({ resource: 'job', operation: 'list', listOptions: { status } });
		assert.deepEqual(qs, status ? { status } : {});
	}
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

const URL_ITEMS = { url: 'x', bulkUrls: { urlItems: [{ url: 'x' }] } };
const send = async (operation, collection, options) => {
	const { body } = await execute({ resource: 'job', operation, ...URL_ITEMS, [collection]: options });
	const { url, jobs, ...sent } = JSON.parse(JSON.stringify(body));
	return sent;
};

for (const [operation, collection] of [['create', 'additionalOptions'], ['createBulk', 'bulkOptions']]) {
	test(`${operation} sends every option of its list, from the interface or from an expression`, async () => {
		for (const { name, type } of findProperty(collection).options) {
			const apiName = name === 'wait_for_live' ? 'wait_for_video' : name;
			const [value, written] = { boolean: [true, 'true'], number: [40, ' 40 '] }[type] ?? ['720', 720];
			assert.deepEqual(await send(operation, collection, { [name]: value }), { [apiName]: value });
			assert.deepEqual(await send(operation, collection, { [name]: written }), { [apiName]: value });
		}
	});

	test(`${operation} never drops a value it cannot read`, async () => {
		for (const [given, sent] of [
			[{ live_recording: true, max_duration: '2h' }],
			[{ live_recording: true, max_duration: '01:00:00' }],
			[{ max_duration: -5 }],
			[{ max_duration: 'Infinity' }],
			// JSON has no NaN: it would become null, which means "no limit" for the API.
			[{ max_duration: NaN }, { max_duration: 'NaN' }],
			[{ audio_only: 'yes' }],
		]) {
			assert.deepEqual(await send(operation, collection, given), sent ?? given);
		}
	});

	test(`${operation} reads "false" as an unchecked box and sends no blank option`, async () => {
		assert.deepEqual(await send(operation, collection, { audio_only: 'false', live_recording: 'False' }), {});
		const blank = { audio_only: '', folder: '', max_duration: 0, max_resolution: 'best', video_quality: null };
		assert.deepEqual(await send(operation, collection, blank), {});
	});
}

test('dashboard operations explain why they fail instead of calling the dashboard', async () => {
	const operations = findProperty('operation', 'dashboard').options.map(({ value }) => value);
	assert.deepEqual(operations.sort(), ['getBatches', 'getBilling', 'getCluster', 'getDaily', 'getJobs', 'getStats']);
	for (const operation of operations) {
		const reply = async () => assert.fail('no request expected');
		await assert.rejects(run({ resource: 'dashboard', operation }, { reply }), (error) => {
			assert.equal(error.name, 'NodeOperationError');
			assert.match(error.message, /API key.*Get Usage/);
			assert.equal(error.context.itemIndex, 0);
			return true;
		});
	}
});

test('the README only names operations that the node has and still recommends', () => {
	const resources = findProperty('resource').options;
	const names = resources.map(({ name }) => name).join('|');
	const cited = [
		...read('README.md').replaceAll('*', '').matchAll(new RegExp(`(${names}) → ([A-Z]\\w*(?: [A-Z]\\w*)*)`, 'g')),
		...read('README.md').replaceAll('*', '').matchAll(/Resource: (.+)\n- Operation: (.+)/g),
	];
	assert.ok(cited.length > 5);
	for (const [text, resource, operation] of cited) {
		const { value } = resources.find(({ name }) => name === resource);
		const found = findProperty('operation', value).options.find(({ name }) => name === operation);
		assert.ok(found, `${text} does not exist`);
		assert.doesNotMatch(found.description, /^\[/, text);
	}
});

test('the package, its lock file and the changelog give the same version', () => {
	const { version } = JSON.parse(read('package.json'));
	const lock = JSON.parse(read('package-lock.json'));
	assert.deepEqual([lock.version, lock.packages[''].version], [version, version]);
	assert.equal(read('CHANGELOG.md').match(/^## (\S+)/m)[1], version);
});
