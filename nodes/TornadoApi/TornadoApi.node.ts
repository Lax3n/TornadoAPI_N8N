import {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	JsonObject,
	NodeApiError,
	NodeOperationError,
} from 'n8n-workflow';

interface ApiField {
	type: 'string' | 'number' | 'boolean';
	/** Name of the field in the API, when it differs from the name of the option. */
	apiName?: string;
	/** Value that means "no preference" in the interface. */
	unset?: string | number;
}

const JOB_OPTIONS: Record<string, ApiField> = {
	format: { type: 'string' },
	video_codec: { type: 'string' },
	audio_codec: { type: 'string' },
	audio_bitrate: { type: 'string' },
	video_quality: { type: 'number' },
	filename: { type: 'string' },
	folder: { type: 'string' },
	webhook_url: { type: 'string' },
	audio_only: { type: 'boolean' },
	download_subtitles: { type: 'boolean' },
	download_thumbnail: { type: 'boolean' },
	quality_preset: { type: 'string' },
	max_resolution: { type: 'string', unset: 'best' },
	clip_start: { type: 'string' },
	clip_end: { type: 'string' },
	live_recording: { type: 'boolean' },
	live_from_start: { type: 'boolean' },
	max_duration: { type: 'number', unset: 0 },
	wait_for_live: { type: 'boolean', apiName: 'wait_for_video' },
	paused: { type: 'boolean' },
	enable_progress_webhook: { type: 'boolean' },
};

const STORAGE_OPTIONS: Record<string, ApiField> = {
	account_key: { type: 'string' },
	sas_token: { type: 'string' },
	folder_prefix: { type: 'string' },
	folder_name: { type: 'string', apiName: 'base_folder' },
};

// An expression can give a number for a text field, or text for a number or a checkbox:
// the API refuses both. What cannot be converted is left for the API to refuse.
function toApiValue(type: ApiField['type'], value: unknown): unknown {
	if (typeof value === 'number') {
		// JSON turns NaN into null, which the API reads as "not set".
		return type === 'string' || (type === 'number' && !Number.isFinite(value)) ? String(value) : value;
	}
	if (typeof value !== 'string' || type === 'string') return value;
	const text = value.trim().toLowerCase();
	if (text === '') return undefined;
	if (type === 'number') return Number.isFinite(Number(text)) ? Number(text) : value;
	return text === 'true' || text === 'false' ? text === 'true' : value;
}

function toApiFields(fields: Record<string, ApiField>, options: IDataObject): Record<string, unknown> {
	const body: Record<string, unknown> = {};
	for (const [name, { type, apiName = name, unset }] of Object.entries(fields)) {
		const value = toApiValue(type, options[name]);
		// For a number, 0 and false are not blank: they are sent, or refused by the API.
		const isBlank = type === 'number' ? value === undefined || value === null : !value;
		if (!isBlank && value !== unset) body[apiName] = value;
	}
	return body;
}

// The API explains a refusal in JSON, or in plain text when a field has the wrong type.
function getExplanation(error: unknown): string | undefined {
	const reply = (error as { response?: { data?: unknown } }).response?.data;
	if (typeof reply === 'string') return reply && !reply.trimStart().startsWith('<') ? reply : undefined;
	const { message, error: reason } = (reply ?? {}) as { message?: unknown; error?: unknown };
	return [message, reason].find((text): text is string => typeof text === 'string' && text !== '');
}

export class TornadoApi implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Tornado API',
		name: 'tornadoApi',
		icon: 'file:tornado.svg',
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Download videos and podcasts from YouTube, Spotify and more with Tornado API',
		defaults: {
			name: 'Tornado API',
		},
		inputs: ['main'],
		outputs: ['main'],
		credentials: [
			{
				name: 'tornadoApi',
				required: true,
			},
		],
		properties: [
			// Resource
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Account',
						value: 'account',
					},
					{
						name: 'Batch',
						value: 'batch',
					},
					{
						name: 'Dashboard',
						value: 'dashboard',
					},
					{
						name: 'Job',
						value: 'job',
					},
					{
						name: 'Notification',
						value: 'notification',
					},
					{
						name: 'Storage',
						value: 'storage',
					},
				],
				default: 'job',
			},

			// ==================== JOB OPERATIONS ====================
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: {
					show: {
						resource: ['job'],
					},
				},
				options: [
					{
						name: 'Cancel',
						value: 'cancel',
						description: 'Cancel a pending job',
						action: 'Cancel a job',
					},
					{
						name: 'Create',
						value: 'create',
						description: 'Create a new download job',
						action: 'Create a download job',
					},
					{
						name: 'Create Bulk',
						value: 'createBulk',
						description: 'Create multiple download jobs at once',
						action: 'Create bulk jobs',
					},
					{
						name: 'Delete File',
						value: 'deleteFile',
						description: 'Delete a job file from storage',
						action: 'Delete a job file',
					},
					{
						name: 'Get Metadata',
						value: 'getMetadata',
						description: 'Get video metadata without downloading',
						action: 'Get video metadata',
					},
					{
						name: 'Get Status',
						value: 'getStatus',
						description: 'Get the status of a job',
						action: 'Get job status',
					},
					{
						name: 'List',
						value: 'list',
						description: 'List all jobs',
						action: 'List jobs',
					},
					{
						name: 'Retry',
						value: 'retry',
						description: 'Retry a failed job',
						action: 'Retry a job',
					},
				],
				default: 'create',
			},

			// Job Create Fields
			{
				displayName: 'URL',
				name: 'url',
				type: 'string',
				required: true,
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['create'],
					},
				},
				default: '',
				placeholder: 'https://www.youtube.com/watch?v=...',
				description: 'The video or Spotify show URL to download',
			},
			{
				displayName: 'Additional Options',
				name: 'additionalOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['create'],
					},
				},
				options: [
					{
						displayName: 'Audio Bitrate',
						name: 'audio_bitrate',
						type: 'options',
						options: [
							{ name: '128 Kbps', value: '128k' },
							{ name: '192 Kbps', value: '192k' },
							{ name: '256 Kbps', value: '256k' },
							{ name: '320 Kbps', value: '320k' },
							{ name: '64 Kbps', value: '64k' },
						],
						default: '192k',
						description: 'Audio bitrate when transcoding',
					},
					{
						displayName: 'Audio Codec',
						name: 'audio_codec',
						type: 'options',
						options: [
							{ name: 'AAC', value: 'aac' },
							{ name: 'Copy (No Re-Encode)', value: 'copy' },
							{ name: 'MP3', value: 'mp3' },
							{ name: 'Opus', value: 'opus' },
						],
						default: 'copy',
						description: 'Audio codec to use',
					},
					{
						displayName: 'Audio Only',
						name: 'audio_only',
						type: 'boolean',
						default: false,
						description: 'Whether to extract audio track only (outputs mp3/aac)',
					},
					{
						displayName: 'Clip End',
						name: 'clip_end',
						type: 'string',
						default: '',
						placeholder: '00:05:00 or 300',
						description: 'End timestamp for video clipping (HH:MM:SS or seconds)',
					},
					{
						displayName: 'Clip Start',
						name: 'clip_start',
						type: 'string',
						default: '',
						placeholder: '00:01:30 or 90',
						description: 'Start timestamp for video clipping (HH:MM:SS or seconds)',
					},
					{
						displayName: 'Custom Filename',
						name: 'filename',
						type: 'string',
						default: '',
						description: 'Custom filename (without extension)',
					},
					{
						displayName: 'Download Subtitles',
						name: 'download_subtitles',
						type: 'boolean',
						default: false,
						description: 'Whether to download subtitles if available',
					},
					{
						displayName: 'Download Thumbnail',
						name: 'download_thumbnail',
						type: 'boolean',
						default: false,
						description: 'Whether to download video thumbnail',
					},
					{
						displayName: 'Enable Progress Webhook',
						name: 'enable_progress_webhook',
						type: 'boolean',
						default: false,
						description: 'Whether to receive progress webhooks during processing (downloading, muxing, uploading stages)',
					},
					{
						displayName: 'Folder',
						name: 'folder',
						type: 'string',
						default: '',
						description: 'S3 folder prefix for organizing files',
					},
					{
						displayName: 'Format',
						name: 'format',
						type: 'options',
						options: [
							{ name: 'MKV', value: 'mkv' },
							{ name: 'MOV', value: 'mov' },
							{ name: 'MP4', value: 'mp4' },
							{ name: 'WebM', value: 'webm' },
						],
						default: 'mp4',
						description: 'Output container format',
					},
					{
						displayName: 'Live From Start',
						name: 'live_from_start',
						type: 'boolean',
						default: false,
						description: 'Whether to record from the beginning of the live stream (VOD mode)',
					},
					{
						displayName: 'Live Recording',
						name: 'live_recording',
						type: 'boolean',
						default: false,
						description: 'Whether to enable live stream recording mode',
					},
					{
						displayName: 'Max Duration (Seconds)',
						name: 'max_duration',
						type: 'number',
						typeOptions: {
							minValue: 1,
						},
						default: 0,
						description: 'Maximum recording duration in seconds (recommended for live streams)',
					},
					{
						displayName: 'Max Resolution',
						name: 'max_resolution',
						type: 'options',
						options: [
							{ name: '2K (1440p)', value: '1440' },
							{ name: '4K (2160p)', value: '2160' },
							{ name: 'Best Available', value: 'best' },
							{ name: 'Full HD (1080p)', value: '1080' },
							{ name: 'HD (720p)', value: '720' },
							{ name: 'Low (360p)', value: '360' },
							{ name: 'SD (480p)', value: '480' },
						],
						default: 'best',
						description: 'Maximum video resolution to download',
					},
					{
						displayName: 'Paused',
						name: 'paused',
						type: 'boolean',
						default: false,
						description: 'Whether to create Spotify show batch in paused mode (allows renaming before starting)',
					},
					{
						displayName: 'Quality Preset',
						name: 'quality_preset',
						type: 'options',
						options: [
							{ name: 'Default', value: '' },
							{ name: 'High', value: 'high' },
							{ name: 'Highest', value: 'highest' },
							{ name: 'Low', value: 'low' },
							{ name: 'Lowest', value: 'lowest' },
							{ name: 'Medium', value: 'medium' },
						],
						default: '',
						description: 'Quality preset (overrides video_quality)',
					},
					{
						displayName: 'Video Codec',
						name: 'video_codec',
						type: 'options',
						options: [
							{ name: 'Copy (No Re-Encode)', value: 'copy' },
							{ name: 'H.264', value: 'h264' },
							{ name: 'H.265 (HEVC)', value: 'h265' },
							{ name: 'VP9', value: 'vp9' },
						],
						default: 'copy',
						description: 'Video codec to use',
					},
					{
						displayName: 'Video Quality (CRF)',
						name: 'video_quality',
						type: 'number',
						typeOptions: {
							minValue: 0,
							maxValue: 51,
						},
						default: 23,
						description: 'Video quality CRF (0-51, lower = better). Only used when video codec is not "copy".',
					},
					{
						displayName: 'Wait for Live',
						name: 'wait_for_live',
						type: 'boolean',
						default: false,
						description: 'Whether to wait for scheduled/upcoming streams to start',
					},
					{
						displayName: 'Webhook URL',
						name: 'webhook_url',
						type: 'string',
						default: '',
						description: 'URL to receive completion notification',
					},
				],
			},

			// Job Get Status Fields
			{
				displayName: 'Job ID',
				name: 'jobId',
				type: 'string',
				required: true,
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['getStatus', 'cancel', 'retry', 'deleteFile'],
					},
				},
				default: '',
				description: 'The UUID of the job',
			},

			// Job List Options
			{
				displayName: 'List Options',
				name: 'listOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['list'],
					},
				},
				options: [
					{
						displayName: 'Limit',
						name: 'limit',
						type: 'number',
						typeOptions: { minValue: 1, maxValue: 100 },
						default: 50,
						description: 'Max number of results to return',
					},
					{
						displayName: 'Offset',
						name: 'offset',
						type: 'number',
						typeOptions: { minValue: 0 },
						default: 0,
						description: 'Number of jobs to skip',
					},
					{
						displayName: 'Status Filter',
						name: 'status',
						type: 'options',
						options: [
							{ name: 'All', value: '' },
							{ name: 'Cancelled', value: 'cancelled' },
							{ name: 'Completed', value: 'completed' },
							{ name: 'Failed', value: 'failed' },
							{ name: 'Pending', value: 'pending' },
							{ name: 'Processing', value: 'processing' },
							{ name: 'Skipped', value: 'skipped' },
							{ name: 'Warning', value: 'warning' },
						],
						default: '',
						description: 'Filter by job status',
					},
				],
			},

			// Get Metadata URL
			{
				displayName: 'URL',
				name: 'metadataUrl',
				type: 'string',
				required: true,
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['getMetadata'],
					},
				},
				default: '',
				placeholder: 'https://www.youtube.com/watch?v=...',
				description: 'The video URL to get metadata from',
			},

			// Bulk Create URLs
			{
				displayName: 'URLs',
				name: 'bulkUrls',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				required: true,
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['createBulk'],
					},
				},
				default: {},
				options: [
					{
						name: 'urlItems',
						displayName: 'URLs',
						values: [
							{
								displayName: 'URL',
								name: 'url',
								type: 'string',
								default: '',
								description: 'Video URL to download',
							},
							{
								displayName: 'Filename',
								name: 'filename',
								type: 'string',
								default: '',
								description: 'Optional custom filename',
							},
						],
					},
				],
				description: 'List of URLs to download (max 100)',
			},

			// Bulk Create Options
			{
				displayName: 'Bulk Options',
				name: 'bulkOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['createBulk'],
					},
				},
				options: [
					{
						displayName: 'Audio Bitrate',
						name: 'audio_bitrate',
						type: 'options',
						options: [
							{ name: '128 Kbps', value: '128k' },
							{ name: '192 Kbps', value: '192k' },
							{ name: '256 Kbps', value: '256k' },
							{ name: '320 Kbps', value: '320k' },
							{ name: '64 Kbps', value: '64k' },
						],
						default: '192k',
						description: 'Audio bitrate for all jobs',
					},
					{
						displayName: 'Audio Codec',
						name: 'audio_codec',
						type: 'options',
						options: [
							{ name: 'AAC', value: 'aac' },
							{ name: 'Copy (No Re-Encode)', value: 'copy' },
							{ name: 'MP3', value: 'mp3' },
							{ name: 'Opus', value: 'opus' },
						],
						default: 'copy',
						description: 'Audio codec for all jobs',
					},
					{
						displayName: 'Audio Only',
						name: 'audio_only',
						type: 'boolean',
						default: false,
						description: 'Whether to extract audio only for all jobs',
					},
					{
						displayName: 'Clip End',
						name: 'clip_end',
						type: 'string',
						default: '',
						placeholder: '00:05:00 or 300',
						description: 'End timestamp for video clipping (all jobs)',
					},
					{
						displayName: 'Clip Start',
						name: 'clip_start',
						type: 'string',
						default: '',
						placeholder: '00:01:30 or 90',
						description: 'Start timestamp for video clipping (all jobs)',
					},
					{
						displayName: 'Download Subtitles',
						name: 'download_subtitles',
						type: 'boolean',
						default: false,
						description: 'Whether to download subtitles for all jobs',
					},
					{
						displayName: 'Download Thumbnail',
						name: 'download_thumbnail',
						type: 'boolean',
						default: false,
						description: 'Whether to download thumbnails for all jobs',
					},
					{
						displayName: 'Folder',
						name: 'folder',
						type: 'string',
						default: '',
						description: 'S3 folder prefix for all files',
					},
					{
						displayName: 'Format',
						name: 'format',
						type: 'options',
						options: [
							{ name: 'MKV', value: 'mkv' },
							{ name: 'MOV', value: 'mov' },
							{ name: 'MP4', value: 'mp4' },
							{ name: 'WebM', value: 'webm' },
						],
						default: 'mp4',
						description: 'Output format for all jobs',
					},
					{
						displayName: 'Live From Start',
						name: 'live_from_start',
						type: 'boolean',
						default: false,
						description: 'Whether to record from the beginning of live streams',
					},
					{
						displayName: 'Live Recording',
						name: 'live_recording',
						type: 'boolean',
						default: false,
						description: 'Whether to enable live stream recording mode for all jobs',
					},
					{
						displayName: 'Max Duration (Seconds)',
						name: 'max_duration',
						type: 'number',
						typeOptions: {
							minValue: 1,
						},
						default: 0,
						description: 'Maximum recording duration in seconds for all jobs',
					},
					{
						displayName: 'Max Resolution',
						name: 'max_resolution',
						type: 'options',
						options: [
							{ name: '2K (1440p)', value: '1440' },
							{ name: '4K (2160p)', value: '2160' },
							{ name: 'Best Available', value: 'best' },
							{ name: 'Full HD (1080p)', value: '1080' },
							{ name: 'HD (720p)', value: '720' },
							{ name: 'Low (360p)', value: '360' },
							{ name: 'SD (480p)', value: '480' },
						],
						default: 'best',
						description: 'Maximum video resolution for all jobs',
					},
					{
						displayName: 'Quality Preset',
						name: 'quality_preset',
						type: 'options',
						options: [
							{ name: 'Default', value: '' },
							{ name: 'High', value: 'high' },
							{ name: 'Highest', value: 'highest' },
							{ name: 'Low', value: 'low' },
							{ name: 'Lowest', value: 'lowest' },
							{ name: 'Medium', value: 'medium' },
						],
						default: '',
						description: 'Quality preset for all jobs',
					},
					{
						displayName: 'Video Codec',
						name: 'video_codec',
						type: 'options',
						options: [
							{ name: 'Copy (No Re-Encode)', value: 'copy' },
							{ name: 'H.264', value: 'h264' },
							{ name: 'H.265 (HEVC)', value: 'h265' },
							{ name: 'VP9', value: 'vp9' },
						],
						default: 'copy',
						description: 'Video codec for all jobs',
					},
					{
						displayName: 'Video Quality (CRF)',
						name: 'video_quality',
						type: 'number',
						typeOptions: {
							minValue: 0,
							maxValue: 51,
						},
						default: 23,
						description: 'Video quality CRF for all jobs (0-51, lower = better)',
					},
					{
						displayName: 'Wait for Live',
						name: 'wait_for_live',
						type: 'boolean',
						default: false,
						description: 'Whether to wait for scheduled streams to start',
					},
				],
			},

			// ==================== BATCH OPERATIONS ====================
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: {
					show: {
						resource: ['batch'],
					},
				},
				options: [
					{
						name: 'Get Status',
						value: 'getStatus',
						description: 'Get the status of a batch',
						action: 'Get batch status',
					},
					{
						name: 'Rename Jobs',
						value: 'renameJobs',
						description: 'Rename files of jobs in a batch',
						action: 'Rename batch jobs',
					},
					{
						name: 'Start',
						value: 'start',
						description: 'Start processing a batch',
						action: 'Start a batch',
					},
				],
				default: 'getStatus',
			},

			// Batch ID Fields
			{
				displayName: 'Batch ID',
				name: 'batchId',
				type: 'string',
				required: true,
				displayOptions: {
					show: {
						resource: ['batch'],
						operation: ['getStatus', 'renameJobs', 'start'],
					},
				},
				default: '',
				description: 'The UUID of the batch',
			},

			// Batch Rename Jobs Fields
			{
				displayName: 'Renames',
				name: 'renames',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				required: true,
				displayOptions: {
					show: {
						resource: ['batch'],
						operation: ['renameJobs'],
					},
				},
				default: {},
				options: [
					{
						name: 'renameItems',
						displayName: 'Renames',
						values: [
							{
								displayName: 'Job ID',
								name: 'job_id',
								type: 'string',
								default: '',
								description: 'The UUID of the job to rename',
							},
							{
								displayName: 'Filename',
								name: 'filename',
								type: 'string',
								default: '',
								description: 'New filename for the job',
							},
						],
					},
				],
				description: 'List of job ID and filename pairs to rename',
			},

			// ==================== DASHBOARD OPERATIONS ====================
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: {
					show: {
						resource: ['dashboard'],
					},
				},
				options: [
					{
						name: 'Get Batches',
						value: 'getBatches',
						description: '[Unavailable] Does not work with an API key. Use Batch: Get Status.',
						action: 'Get dashboard batches',
					},
					{
						name: 'Get Billing',
						value: 'getBilling',
						description: '[Unavailable] Does not work with an API key. See Account: Get Usage.',
						action: 'Get billing info',
					},
					{
						name: 'Get Cluster Stats',
						value: 'getCluster',
						description: '[Unavailable] Does not work with an API key. See Account: Get Usage.',
						action: 'Get cluster stats',
					},
					{
						name: 'Get Daily Stats',
						value: 'getDaily',
						description: '[Unavailable] Does not work with an API key. See Account: Get Usage.',
						action: 'Get daily stats',
					},
					{
						name: 'Get Jobs',
						value: 'getJobs',
						description: '[Unavailable] Does not work with an API key. Use Job: List.',
						action: 'Get dashboard jobs',
					},
					{
						name: 'Get Stats',
						value: 'getStats',
						description: '[Unavailable] Does not work with an API key. See Account: Get Usage.',
						action: 'Get dashboard stats',
					},
				],
				default: 'getStats',
			},

			// Dashboard Get Jobs Options
			{
				displayName: 'Options',
				name: 'dashboardJobsOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						resource: ['dashboard'],
						operation: ['getJobs'],
					},
				},
				options: [
					{
						displayName: 'Limit',
						name: 'limit',
						type: 'number',
						typeOptions: { minValue: 1, maxValue: 100 },
						default: 50,
						description: 'Max number of results to return',
					},
					{
						displayName: 'Offset',
						name: 'offset',
						type: 'number',
						typeOptions: { minValue: 0 },
						default: 0,
						description: 'Number of jobs to skip for pagination',
					},
					{
						displayName: 'Status Filter',
						name: 'status',
						type: 'options',
						options: [
							{ name: 'All', value: '' },
							{ name: 'Completed', value: 'completed' },
							{ name: 'Failed', value: 'failed' },
							{ name: 'Pending', value: 'pending' },
							{ name: 'Processing', value: 'processing' },
							{ name: 'Warning', value: 'warning' },
						],
						default: '',
						description: 'Filter by job status',
					},
				],
			},

			// ==================== STORAGE OPERATIONS ====================
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['storage'] } },
				options: [
					{ name: 'Configure Azure Blob', value: 'configureBlob', description: 'Configure Azure Blob Storage', action: 'Configure azure blob storage' },
					{ name: 'Configure Bucket (Legacy)', value: 'configureBucket', description: '[Deprecated] Same as Configure S3 (sends to /user/s3)', action: 'Configure bucket legacy' },
					{ name: 'Configure GCS', value: 'configureGcs', description: 'Configure Google Cloud Storage', action: 'Configure GCS storage' },
					{ name: 'Configure OSS', value: 'configureOss', description: 'Configure Alibaba Cloud OSS', action: 'Configure OSS storage' },
					{ name: 'Configure S3', value: 'configureS3', description: 'Configure an S3-compatible storage provider', action: 'Configure S3 storage' },
					{ name: 'Delete Azure Blob', value: 'deleteBlob', description: 'Remove Azure Blob storage configuration', action: 'Delete azure blob configuration' },
					{ name: 'Delete GCS', value: 'deleteGcs', description: 'Remove Google Cloud Storage configuration', action: 'Delete GCS configuration' },
					{ name: 'Delete OSS', value: 'deleteOss', description: 'Remove Alibaba Cloud OSS configuration', action: 'Delete OSS configuration' },
					{ name: 'Delete S3', value: 'deleteS3', description: 'Remove S3 storage configuration', action: 'Delete S3 configuration' },
					{ name: 'Reset Bucket (Legacy)', value: 'resetBucket', description: '[Deprecated] Same as Delete S3 (sends to /user/s3)', action: 'Reset bucket legacy' },
				],
				default: 'configureS3',
			},

			// S3 Fields
			{
				displayName: 'Endpoint URL',
				name: 's3Endpoint',
				type: 'string',
				required: true,
				displayOptions: { show: { resource: ['storage'], operation: ['configureS3'] } },
				default: '',
				description: 'S3 endpoint URL (e.g., https://s3.amazonaws.com for AWS, or custom for R2, MinIO, etc.)',
			},
			{
				displayName: 'Bucket Name',
				name: 's3Bucket',
				type: 'string',
				required: true,
				displayOptions: { show: { resource: ['storage'], operation: ['configureS3'] } },
				default: '',
				description: 'The name of your S3 bucket',
			},
			{
				displayName: 'Region',
				name: 's3Region',
				type: 'string',
				required: true,
				displayOptions: { show: { resource: ['storage'], operation: ['configureS3'] } },
				default: 'us-east-1',
				description: 'AWS region (use auto for Cloudflare R2)',
			},
			{
				displayName: 'Access Key ID',
				name: 's3AccessKey',
				type: 'string',
				required: true,
				displayOptions: { show: { resource: ['storage'], operation: ['configureS3'] } },
				default: '',
				description: 'Your S3 Access Key ID',
			},
			{
				displayName: 'Secret Access Key',
				name: 's3SecretKey',
				type: 'string',
				typeOptions: { password: true },
				required: true,
				displayOptions: { show: { resource: ['storage'], operation: ['configureS3'] } },
				default: '',
				description: 'Your S3 Secret Access Key',
			},
			{
				displayName: 'S3 Options',
				name: 's3Options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: { show: { resource: ['storage'], operation: ['configureS3'] } },
				options: [
					{ displayName: 'Folder Prefix', name: 'folder_prefix', type: 'string', default: '', description: 'Folder prefix for uploaded files' },
					{ displayName: 'Folder Name', name: 'folder_name', type: 'string', default: '', description: 'Base folder name in the bucket (default: videos)' },
				],
			},

			// Azure Blob Fields
			{
				displayName: 'Account Name',
				name: 'blobAccountName',
				type: 'string',
				required: true,
				displayOptions: { show: { resource: ['storage'], operation: ['configureBlob'] } },
				default: '',
				description: 'Azure Storage account name',
			},
			{
				displayName: 'Container',
				name: 'blobContainer',
				type: 'string',
				required: true,
				displayOptions: { show: { resource: ['storage'], operation: ['configureBlob'] } },
				default: '',
				description: 'Azure Blob container name',
			},
			{
				displayName: 'Blob Options',
				name: 'blobOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: { show: { resource: ['storage'], operation: ['configureBlob'] } },
				options: [
					{ displayName: 'Account Key', name: 'account_key', type: 'string', typeOptions: { password: true }, default: '', description: 'Azure Storage account key' },
					{ displayName: 'SAS Token', name: 'sas_token', type: 'string', typeOptions: { password: true }, default: '', description: 'Azure SAS token (alternative to account key)' },
					{ displayName: 'Folder Prefix', name: 'folder_prefix', type: 'string', default: '', description: 'Folder prefix for uploaded files' },
					{ displayName: 'Folder Name', name: 'folder_name', type: 'string', default: '', description: 'Base folder name in the container (default: videos)' },
				],
			},

			// GCS Fields
			{
				displayName: 'Project ID',
				name: 'gcsProjectId',
				type: 'string',
				required: true,
				displayOptions: { show: { resource: ['storage'], operation: ['configureGcs'] } },
				default: '',
				description: 'Google Cloud project ID',
			},
			{
				displayName: 'Bucket Name',
				name: 'gcsBucket',
				type: 'string',
				required: true,
				displayOptions: { show: { resource: ['storage'], operation: ['configureGcs'] } },
				default: '',
				description: 'GCS bucket name',
			},
			{
				displayName: 'Service Account JSON',
				name: 'gcsServiceAccountJson',
				type: 'string',
				typeOptions: { password: true },
				required: true,
				displayOptions: { show: { resource: ['storage'], operation: ['configureGcs'] } },
				default: '',
				description: 'GCS service account JSON key (stringified)',
			},
			{
				displayName: 'GCS Options',
				name: 'gcsOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: { show: { resource: ['storage'], operation: ['configureGcs'] } },
				options: [
					{ displayName: 'Folder Prefix', name: 'folder_prefix', type: 'string', default: '', description: 'Folder prefix for uploaded files' },
					{ displayName: 'Folder Name', name: 'folder_name', type: 'string', default: '', description: 'Base folder name in the bucket (default: videos)' },
				],
			},

			// OSS Fields
			{
				displayName: 'Endpoint URL',
				name: 'ossEndpoint',
				type: 'string',
				required: true,
				displayOptions: { show: { resource: ['storage'], operation: ['configureOss'] } },
				default: '',
				description: 'Alibaba Cloud OSS endpoint URL',
			},
			{
				displayName: 'Bucket Name',
				name: 'ossBucket',
				type: 'string',
				required: true,
				displayOptions: { show: { resource: ['storage'], operation: ['configureOss'] } },
				default: '',
				description: 'Alibaba Cloud OSS bucket name',
			},
			{
				displayName: 'Access Key ID',
				name: 'ossAccessKeyId',
				type: 'string',
				required: true,
				displayOptions: { show: { resource: ['storage'], operation: ['configureOss'] } },
				default: '',
				description: 'Alibaba Cloud Access Key ID',
			},
			{
				displayName: 'Access Key Secret',
				name: 'ossAccessKeySecret',
				type: 'string',
				typeOptions: { password: true },
				required: true,
				displayOptions: { show: { resource: ['storage'], operation: ['configureOss'] } },
				default: '',
				description: 'Alibaba Cloud Access Key Secret',
			},
			{
				displayName: 'OSS Options',
				name: 'ossOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: { show: { resource: ['storage'], operation: ['configureOss'] } },
				options: [
					{ displayName: 'Folder Prefix', name: 'folder_prefix', type: 'string', default: '', description: 'Folder prefix for uploaded files' },
					{ displayName: 'Folder Name', name: 'folder_name', type: 'string', default: '', description: 'Base folder name in the bucket (default: videos)' },
				],
			},

			// Legacy Storage Fields
			{
				displayName: 'Provider',
				name: 'provider',
				type: 'options',
				displayOptions: { show: { resource: ['storage'], operation: ['configureBucket'] } },
				options: [
					{ name: 'Amazon S3', value: 'aws' },
					{ name: 'Cloudflare R2', value: 'r2' },
					{ name: 'MinIO', value: 'minio' },
					{ name: 'Other S3-Compatible', value: 'other' },
				],
				default: 'aws',
				description: '[Deprecated] Your storage provider',
			},
			{
				displayName: 'Endpoint URL',
				name: 'endpoint',
				type: 'string',
				required: true,
				displayOptions: { show: { resource: ['storage'], operation: ['configureBucket'] } },
				default: '',
				description: '[Deprecated] S3 endpoint URL',
			},
			{
				displayName: 'Bucket Name',
				name: 'bucket',
				type: 'string',
				required: true,
				displayOptions: { show: { resource: ['storage'], operation: ['configureBucket'] } },
				default: '',
				description: '[Deprecated] The name of your S3 bucket',
			},
			{
				displayName: 'Region',
				name: 'region',
				type: 'string',
				required: true,
				displayOptions: { show: { resource: ['storage'], operation: ['configureBucket'] } },
				default: 'us-east-1',
				description: '[Deprecated] AWS region',
			},
			{
				displayName: 'Access Key ID',
				name: 'accessKey',
				type: 'string',
				required: true,
				displayOptions: { show: { resource: ['storage'], operation: ['configureBucket'] } },
				default: '',
				description: '[Deprecated] Your S3 Access Key ID',
			},
			{
				displayName: 'Secret Access Key',
				name: 'secretKey',
				type: 'string',
				typeOptions: { password: true },
				required: true,
				displayOptions: { show: { resource: ['storage'], operation: ['configureBucket'] } },
				default: '',
				description: '[Deprecated] Your S3 Secret Access Key',
			},

			// ==================== NOTIFICATION OPERATIONS ====================
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['notification'] } },
				options: [
					{ name: 'Configure Slack', value: 'configureSlack', description: 'Configure Slack webhook notifications', action: 'Configure slack notifications' },
					{ name: 'Delete Slack', value: 'deleteSlack', description: 'Remove Slack webhook configuration', action: 'Delete slack configuration' },
				],
				default: 'configureSlack',
			},

			// Slack Fields
			{
				displayName: 'Webhook URL',
				name: 'slackWebhookUrl',
				type: 'string',
				required: true,
				displayOptions: { show: { resource: ['notification'], operation: ['configureSlack'] } },
				default: '',
				placeholder: 'https://hooks.slack.com/services/...',
				description: 'Slack incoming webhook URL',
			},
			{
				displayName: 'Notify Level',
				name: 'slackNotifyLevel',
				type: 'options',
				displayOptions: { show: { resource: ['notification'], operation: ['configureSlack'] } },
				options: [
					{ name: 'All', value: 'all' },
					{ name: 'Errors Only', value: 'errors_only' },
					{ name: 'Warnings Only', value: 'warnings_only' },
				],
				default: 'all',
				description: 'Which events trigger Slack notifications',
			},

			// ==================== ACCOUNT OPERATIONS ====================
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: {
					show: {
						resource: ['account'],
					},
				},
				options: [
					{
						name: 'Get Usage',
						value: 'getUsage',
						description: 'Get account usage statistics',
						action: 'Get usage statistics',
					},
				],
				default: 'getUsage',
			},
		],
		usableAsTool: true,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		const credentials = await this.getCredentials('tornadoApi');
		const baseUrl = (credentials.baseUrl as string).replace(/\/+$/, '');

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;

				let responseData;

				// ==================== JOB ====================
				if (resource === 'job') {
					if (operation === 'create') {
						const url = this.getNodeParameter('url', i) as string;
						const options = this.getNodeParameter('additionalOptions', i) as IDataObject;
						const body = { url, ...toApiFields(JOB_OPTIONS, options) };

						responseData = await this.helpers.httpRequest({
							method: 'POST',
							url: `${baseUrl}/jobs`,
							body,
							json: true,
							headers: {
								'x-api-key': credentials.apiKey as string,
								'Content-Type': 'application/json',
							},
						});
					}

					if (operation === 'getStatus') {
						const jobId = this.getNodeParameter('jobId', i) as string;

						responseData = await this.helpers.httpRequest({
							method: 'GET',
							url: `${baseUrl}/jobs/${encodeURIComponent(jobId)}`,
							json: true,
							headers: {
								'x-api-key': credentials.apiKey as string,
							},
						});
					}

					if (operation === 'list') {
						const listOptions = this.getNodeParameter('listOptions', i) as {
							limit?: number;
							offset?: number;
							status?: string;
						};

						const qs: Record<string, string | number> = {};
						if (listOptions.limit) qs.limit = listOptions.limit;
						if (listOptions.offset) qs.offset = listOptions.offset;
						if (listOptions.status) qs.status = listOptions.status;

						responseData = await this.helpers.httpRequest({
							method: 'GET',
							url: `${baseUrl}/jobs`,
							qs,
							json: true,
							headers: {
								'x-api-key': credentials.apiKey as string,
							},
						});
					}

					if (operation === 'cancel') {
						const jobId = this.getNodeParameter('jobId', i) as string;

						responseData = await this.helpers.httpRequest({
							method: 'DELETE',
							url: `${baseUrl}/jobs/${encodeURIComponent(jobId)}`,
							json: true,
							headers: {
								'x-api-key': credentials.apiKey as string,
							},
						});
					}

					if (operation === 'retry') {
						const jobId = this.getNodeParameter('jobId', i) as string;

						responseData = await this.helpers.httpRequest({
							method: 'POST',
							url: `${baseUrl}/jobs/${encodeURIComponent(jobId)}/retry`,
							json: true,
							headers: {
								'x-api-key': credentials.apiKey as string,
							},
						});
					}

					if (operation === 'deleteFile') {
						const jobId = this.getNodeParameter('jobId', i) as string;

						responseData = await this.helpers.httpRequest({
							method: 'DELETE',
							url: `${baseUrl}/jobs/${encodeURIComponent(jobId)}/file`,
							json: true,
							headers: {
								'x-api-key': credentials.apiKey as string,
							},
						});
					}

					if (operation === 'getMetadata') {
						const url = this.getNodeParameter('metadataUrl', i) as string;

						responseData = await this.helpers.httpRequest({
							method: 'POST',
							url: `${baseUrl}/metadata`,
							body: { url },
							json: true,
							headers: {
								'x-api-key': credentials.apiKey as string,
								'Content-Type': 'application/json',
							},
						});
					}

					if (operation === 'createBulk') {
						const bulkUrls = this.getNodeParameter('bulkUrls', i) as {
							urlItems?: Array<{ url: string; filename?: string }>;
						};
						const options = this.getNodeParameter('bulkOptions', i) as IDataObject;
						const { folder, ...shared } = toApiFields(JOB_OPTIONS, options);
						const jobs = (bulkUrls.urlItems || []).map(({ url, filename }) => ({
							url: toApiValue('string', url),
							filename: toApiValue('string', filename) || undefined,
						}));
						const body = { jobs, folder, ...shared };

						responseData = await this.helpers.httpRequest({
							method: 'POST',
							url: `${baseUrl}/jobs/bulk`,
							body,
							json: true,
							headers: {
								'x-api-key': credentials.apiKey as string,
								'Content-Type': 'application/json',
							},
						});
					}
				}

				// ==================== BATCH ====================
				if (resource === 'batch') {
					if (operation === 'getStatus') {
						const batchId = this.getNodeParameter('batchId', i) as string;

						responseData = await this.helpers.httpRequest({
							method: 'GET',
							url: `${baseUrl}/batch/${encodeURIComponent(batchId)}`,
							json: true,
							headers: {
								'x-api-key': credentials.apiKey as string,
							},
						});
					}

					if (operation === 'renameJobs') {
						const batchId = this.getNodeParameter('batchId', i) as string;
						const renames = this.getNodeParameter('renames', i) as {
							renameItems?: Array<{ job_id: string; filename: string }>;
						};

						const body = {
							renames: (renames.renameItems || []).map(({ job_id, filename }) => ({
								job_id: toApiValue('string', job_id),
								filename: toApiValue('string', filename),
							})),
						};

						responseData = await this.helpers.httpRequest({
							method: 'PATCH',
							url: `${baseUrl}/batch/${encodeURIComponent(batchId)}/jobs`,
							body,
							json: true,
							headers: {
								'x-api-key': credentials.apiKey as string,
								'Content-Type': 'application/json',
							},
						});
					}

					if (operation === 'start') {
						const batchId = this.getNodeParameter('batchId', i) as string;

						responseData = await this.helpers.httpRequest({
							method: 'POST',
							url: `${baseUrl}/batch/${encodeURIComponent(batchId)}/start`,
							json: true,
							headers: {
								'x-api-key': credentials.apiKey as string,
							},
						});
					}
				}

				// ==================== DASHBOARD ====================
				if (resource === 'dashboard') {
					throw new NodeOperationError(
						this.getNode(),
						'Dashboard operations do not work with an API key: the dashboard only answers a signed-in user. Use "Account: Get Usage", "Job: List" or "Batch: Get Status" instead.',
						{ itemIndex: i },
					);
				}

				// ==================== STORAGE ====================
				if (resource === 'storage') {
					if (operation === 'configureS3') {
						const endpoint = this.getNodeParameter('s3Endpoint', i) as string;
						const bucket = this.getNodeParameter('s3Bucket', i) as string;
						const region = this.getNodeParameter('s3Region', i) as string;
						const access_key = this.getNodeParameter('s3AccessKey', i) as string;
						const secret_key = this.getNodeParameter('s3SecretKey', i) as string;
						const options = this.getNodeParameter('s3Options', i) as IDataObject;
						const body = { endpoint, bucket, region, access_key, secret_key, ...toApiFields(STORAGE_OPTIONS, options) };
						responseData = await this.helpers.httpRequest({ method: 'POST', url: `${baseUrl}/user/s3`, body, json: true, headers: { 'x-api-key': credentials.apiKey as string, 'Content-Type': 'application/json' } });
					}

					if (operation === 'deleteS3') {
						responseData = await this.helpers.httpRequest({ method: 'DELETE', url: `${baseUrl}/user/s3`, json: true, headers: { 'x-api-key': credentials.apiKey as string } });
					}

					if (operation === 'configureBlob') {
						const account_name = this.getNodeParameter('blobAccountName', i) as string;
						const container = this.getNodeParameter('blobContainer', i) as string;
						const options = this.getNodeParameter('blobOptions', i) as IDataObject;
						const body = { account_name, container, ...toApiFields(STORAGE_OPTIONS, options) };
						responseData = await this.helpers.httpRequest({ method: 'POST', url: `${baseUrl}/user/blob`, body, json: true, headers: { 'x-api-key': credentials.apiKey as string, 'Content-Type': 'application/json' } });
					}

					if (operation === 'deleteBlob') {
						responseData = await this.helpers.httpRequest({ method: 'DELETE', url: `${baseUrl}/user/blob`, json: true, headers: { 'x-api-key': credentials.apiKey as string } });
					}

					if (operation === 'configureGcs') {
						const project_id = this.getNodeParameter('gcsProjectId', i) as string;
						const bucket = this.getNodeParameter('gcsBucket', i) as string;
						const service_account_json = this.getNodeParameter('gcsServiceAccountJson', i) as string;
						const options = this.getNodeParameter('gcsOptions', i) as IDataObject;
						const body = { project_id, bucket, service_account_json, ...toApiFields(STORAGE_OPTIONS, options) };
						responseData = await this.helpers.httpRequest({ method: 'POST', url: `${baseUrl}/user/gcs`, body, json: true, headers: { 'x-api-key': credentials.apiKey as string, 'Content-Type': 'application/json' } });
					}

					if (operation === 'deleteGcs') {
						responseData = await this.helpers.httpRequest({ method: 'DELETE', url: `${baseUrl}/user/gcs`, json: true, headers: { 'x-api-key': credentials.apiKey as string } });
					}

					if (operation === 'configureOss') {
						const endpoint = this.getNodeParameter('ossEndpoint', i) as string;
						const bucket = this.getNodeParameter('ossBucket', i) as string;
						const access_key_id = this.getNodeParameter('ossAccessKeyId', i) as string;
						const access_key_secret = this.getNodeParameter('ossAccessKeySecret', i) as string;
						const options = this.getNodeParameter('ossOptions', i) as IDataObject;
						const body = { endpoint, bucket, access_key_id, access_key_secret, ...toApiFields(STORAGE_OPTIONS, options) };
						responseData = await this.helpers.httpRequest({ method: 'POST', url: `${baseUrl}/user/oss`, body, json: true, headers: { 'x-api-key': credentials.apiKey as string, 'Content-Type': 'application/json' } });
					}

					if (operation === 'deleteOss') {
						responseData = await this.helpers.httpRequest({ method: 'DELETE', url: `${baseUrl}/user/oss`, json: true, headers: { 'x-api-key': credentials.apiKey as string } });
					}

					if (operation === 'configureBucket') {
						const endpoint = this.getNodeParameter('endpoint', i) as string;
						const bucket = this.getNodeParameter('bucket', i) as string;
						const region = this.getNodeParameter('region', i) as string;
						const accessKey = this.getNodeParameter('accessKey', i) as string;
						const secretKey = this.getNodeParameter('secretKey', i) as string;
						responseData = await this.helpers.httpRequest({ method: 'POST', url: `${baseUrl}/user/s3`, body: { endpoint, bucket, region, access_key: accessKey, secret_key: secretKey }, json: true, headers: { 'x-api-key': credentials.apiKey as string, 'Content-Type': 'application/json' } });
					}

					if (operation === 'resetBucket') {
						responseData = await this.helpers.httpRequest({ method: 'DELETE', url: `${baseUrl}/user/s3`, json: true, headers: { 'x-api-key': credentials.apiKey as string } });
					}
				}

				// ==================== NOTIFICATION ====================
				if (resource === 'notification') {
					if (operation === 'configureSlack') {
						const webhook_url = this.getNodeParameter('slackWebhookUrl', i) as string;
						const notify_level = this.getNodeParameter('slackNotifyLevel', i) as string;
						const body: Record<string, unknown> = { webhook_url };
						if (notify_level) body.notify_level = notify_level;
						responseData = await this.helpers.httpRequest({ method: 'POST', url: `${baseUrl}/user/slack`, body, json: true, headers: { 'x-api-key': credentials.apiKey as string, 'Content-Type': 'application/json' } });
					}

					if (operation === 'deleteSlack') {
						responseData = await this.helpers.httpRequest({ method: 'DELETE', url: `${baseUrl}/user/slack`, json: true, headers: { 'x-api-key': credentials.apiKey as string } });
					}
				}

				// ==================== ACCOUNT ====================
				if (resource === 'account') {
					if (operation === 'getUsage') {
						responseData = await this.helpers.httpRequest({
							method: 'GET',
							url: `${baseUrl}/usage`,
							json: true,
							headers: {
								'x-api-key': credentials.apiKey as string,
							},
						});
					}
				}

				returnData.push({ json: responseData, pairedItem: { item: i } });
			} catch (error) {
				const description = getExplanation(error);
				if (this.continueOnFail()) {
					// Only `error`, alone or with `message`, marks an item as failed for n8n.
					const json = { error: (error as Error).message, ...(description && { message: description }) };
					returnData.push({ json, pairedItem: { item: i } });
					continue;
				}
				if (error instanceof NodeOperationError) throw error;
				// The request holds the API key and storage secrets, and n8n 1.x can serialize it with the error.
				delete (error as { config?: unknown }).config;
				throw new NodeApiError(this.getNode(), error as JsonObject, { itemIndex: i, description });
			}
		}

		return [returnData];
	}
}
