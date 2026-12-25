import {
	IHookFunctions,
	IWebhookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookResponseData,
} from 'n8n-workflow';

// Notification types sent by the API for each event that can be selected.
const EVENT_TYPES: Record<string, string[]> = {
	completed: ['job_completed'],
	failed: ['job_failed', 'job_warning'],
	batch_completed: ['batch_completed'],
	progress: ['progress'],
};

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
				options: [
					{
						name: 'Any Event',
						value: 'all',
						description: 'Triggers on any webhook event',
					},
					{
						name: 'Batch Completed',
						value: 'batch_completed',
						description: 'Triggers when all episodes in a batch are done',
					},
					{
						name: 'Job Completed',
						value: 'completed',
						description: 'Triggers when a job finishes successfully',
					},
					{
						name: 'Job Failed',
						value: 'failed',
						description: 'Triggers when a job fails or its content is refused (private, geo-blocked, etc.)',
					},
					{
						name: 'Progress Update',
						value: 'progress',
						description: 'Triggers on progress updates (downloading, muxing, uploading stages)',
					},
				],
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
						description: 'Only trigger for this batch. Only Batch Completed notifications carry a batch ID.',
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
		const bodyData = this.getBodyData();
		const event = this.getNodeParameter('event') as string;
		const options = this.getNodeParameter('options') as { jobId?: string; batchId?: string };

		// An empty result still answers 200: without an answer, Tornado sends the
		// notification again.
		const types = EVENT_TYPES[event];
		if (types && !types.includes(bodyData.type as string)) return {};
		if (options.jobId && bodyData.job_id !== options.jobId) return {};
		if (options.batchId && bodyData.batch_id !== options.batchId) return {};

		// Return the webhook data
		return {
			workflowData: [
				[
					{
						json: bodyData,
					},
				],
			],
		};
	}
}
