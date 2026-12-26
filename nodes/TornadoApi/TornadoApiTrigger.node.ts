import {
	IDataObject,
	IHookFunctions,
	IWebhookFunctions,
	INodeType,
	INodeTypeDescription,
	INodePropertyOptions,
	IWebhookResponseData,
} from 'n8n-workflow';

// `types` are the notifications that start the workflow; without it, all of them do.
const EVENTS: Array<INodePropertyOptions & { types?: string[] }> = [
	{
		name: 'Any Event',
		value: 'all',
		description: 'Triggers on any webhook event',
	},
	{
		name: 'Batch Completed',
		value: 'batch_completed',
		description: 'Triggers when all episodes in a batch are done',
		types: ['batch_completed'],
	},
	{
		name: 'Job Completed',
		value: 'completed',
		description: 'Triggers when a job finishes successfully',
		types: ['job_completed'],
	},
	{
		name: 'Job Failed',
		value: 'failed',
		description: 'Triggers when a job fails or its content is refused (private, geo-blocked, etc.)',
		types: ['job_failed', 'job_warning'],
	},
	{
		name: 'Job Skipped',
		value: 'skipped',
		description: 'Triggers when a job is skipped because its content cannot be processed (protected Spotify episode)',
		types: ['job_skipped'],
	},
	{
		name: 'Progress Update',
		value: 'progress',
		description: 'Triggers on progress updates (downloading, muxing, uploading stages)',
		types: ['progress'],
	},
];

// The webhook URL of a job receives `{ type: 'job_completed', job_id, … }`. An endpoint created
// in the dashboard receives `{ event: 'job.completed', data: { job_id, … } }`.
function readNotification(body: IDataObject): IDataObject | undefined {
	if (typeof body.type === 'string') return body;
	if (typeof body.event !== 'string' || typeof body.data !== 'object' || body.data === null) return undefined;
	return { ...(body.data as IDataObject), ...body, type: body.event.replace('.', '_') };
}

export class TornadoApiTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Tornado API Trigger',
		name: 'tornadoApiTrigger',
		icon: 'file:tornado.svg',
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["event"]}}',
		description: 'Triggers when a Tornado job completes, fails, or changes status',
		defaults: {
			name: 'Tornado API Trigger',
		},
		inputs: [],
		outputs: ['main'],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName: 'Event',
				name: 'event',
				type: 'options',
				options: EVENTS.map(({ name, value, description }) => ({ name, value, description })),
				default: 'completed',
				description: 'The event to listen for',
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				options: [
					{
						displayName: 'Filter by Job ID',
						name: 'jobId',
						type: 'string',
						default: '',
						description: 'Only trigger for this specific job ID',
					},
					{
						displayName: 'Filter by Batch ID',
						name: 'batchId',
						type: 'string',
						default: '',
						description: 'Only trigger for this batch. Notifications sent to the webhook URL of a job carry a batch ID only for Batch Completed.',
					},
				],
			},
		],
		usableAsTool: true,
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				// Webhook is always available as Tornado will POST to it
				return true;
			},
			async create(this: IHookFunctions): Promise<boolean> {
				// No registration needed - user provides the webhook URL to Tornado
				return true;
			},
			async delete(this: IHookFunctions): Promise<boolean> {
				// No cleanup needed
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const event = this.getNodeParameter('event') as string;
		const options = this.getNodeParameter('options') as { jobId?: string; batchId?: string };

		const notification = readNotification(this.getBodyData());
		if (!notification) {
			// Answering 200 would report as delivered a notification that nothing reads.
			this.getResponseObject().status(400).json({ error: 'This is not a Tornado API notification' });
			return { noWebhookResponse: true };
		}

		// An empty result still answers 200: without an answer, Tornado sends the
		// notification again.
		const types = EVENTS.find(({ value }) => value === event)?.types;
		if (types && !types.includes(notification.type as string)) return {};
		if (options.jobId && notification.job_id !== options.jobId) return {};
		if (options.batchId && notification.batch_id !== options.batchId) return {};

		return {
			workflowData: [
				[
					{
						json: notification,
					},
				],
			],
		};
	}
}
