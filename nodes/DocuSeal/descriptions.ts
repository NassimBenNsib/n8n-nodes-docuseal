import type { INodeProperties } from 'n8n-workflow';

const show = (resource: string, operation: string[]) => ({
	show: { resource: [resource], operation },
});
const sorted = (list: INodeProperties[]) =>
	[...list].sort((a, b) => a.displayName.localeCompare(b.displayName));

function returnAllAndLimit(resource: string, operation: string): INodeProperties[] {
	return [
		{
			displayName: 'Return All',
			name: 'returnAll',
			type: 'boolean',
			displayOptions: show(resource, [operation]),
			default: false,
			description: 'Whether to return all results or only up to a given limit',
		},
		{
			displayName: 'Limit',
			name: 'limit',
			type: 'number',
			displayOptions: {
				show: { resource: [resource], operation: [operation], returnAll: [false] },
			},
			typeOptions: { minValue: 1 },
			default: 50,
			description: 'Max number of results to return',
		},
	];
}

function idField(
	resource: string,
	operation: string[],
	name: string,
	displayName: string,
): INodeProperties {
	return {
		displayName,
		name,
		type: 'string',
		required: true,
		default: '',
		displayOptions: show(resource, operation),
	};
}

const fieldsJson: INodeProperties = {
	displayName: 'Fields (JSON)',
	name: 'fieldsJson',
	type: 'json',
	default: '',
	description:
		'Fields of the first document as a JSON array, for example [{"name":"Signature","type":"signature","role":"First Party","areas":[{"x":0.1,"y":0.8,"w":0.3,"h":0.05,"page":1}]}]. Not needed when the document has {{...}} text tags.',
};

const binaryFields = (resource: string, operation: string[], kind: string): INodeProperties => ({
	displayName: 'Input Binary Fields',
	name: 'binaryPropertyNames',
	type: 'string',
	required: true,
	default: 'data',
	displayOptions: show(resource, operation),
	hint: `Names of the input binary fields holding the ${kind} files, separated by commas`,
});

const htmlFields = (resource: string, operation: string[]): INodeProperties[] => [
	{
		displayName: 'HTML',
		name: 'html',
		type: 'string',
		typeOptions: { rows: 8 },
		required: true,
		default: '',
		displayOptions: show(resource, operation),
		description:
			'The document, with field tags such as &lt;signature-field name="Signature" role="First Party"&gt;&lt;/signature-field&gt;',
	},
];

const htmlOptions: INodeProperties[] = [
	{
		displayName: 'HTML Footer',
		name: 'htmlFooter',
		type: 'string',
		typeOptions: { rows: 3 },
		default: '',
		description: 'Shown at the bottom of every page',
	},
	{
		displayName: 'HTML Header',
		name: 'htmlHeader',
		type: 'string',
		typeOptions: { rows: 3 },
		default: '',
		description: 'Shown at the top of every page',
	},
	{
		displayName: 'Page Size',
		name: 'size',
		type: 'options',
		options: ['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'Ledger', 'Legal', 'Letter', 'Tabloid'].map(
			(value) => ({ name: value, value }),
		),
		default: 'Letter',
	},
];

const submitterIdentity: INodeProperties[] = [
	{
		displayName: 'Email',
		name: 'email',
		type: 'string',
		placeholder: 'name@email.com',
		default: '',
	},
	{
		displayName: 'External ID',
		name: 'externalId',
		type: 'string',
		default: '',
		description: 'Your own ID for this submitter',
	},
	{
		displayName: 'Metadata (JSON)',
		name: 'metadataJson',
		type: 'json',
		default: '',
		description: 'Your own data, as a JSON object',
	},
	{ displayName: 'Name', name: 'name', type: 'string', default: '' },
	{
		displayName: 'Phone',
		name: 'phone',
		type: 'string',
		default: '',
		placeholder: '+21612345678',
		description: 'International format, for SMS',
	},
	{
		displayName: 'Values (JSON)',
		name: 'valuesJson',
		type: 'json',
		default: '',
		description:
			'Prefilled field values as a JSON object, by field name, for example {"First Name":"Joe"}',
	},
];

function submittersField(
	operation: string[],
	name: string,
	roleRequired: boolean,
): INodeProperties {
	return {
		displayName: 'Submitters',
		name,
		type: 'fixedCollection',
		typeOptions: { multipleValues: true, sortable: true },
		placeholder: 'Add Submitter',
		required: true,
		default: {},
		displayOptions: show('submission', operation),
		description: 'The people who fill in and sign, each with an email or a phone number',
		options: [
			{
				displayName: 'Submitter',
				name: 'submitter',
				values: sorted([
					...submitterIdentity,
					{
						displayName: 'Mark as Completed',
						name: 'completed',
						type: 'boolean',
						default: false,
						description: 'Whether to sign for this submitter right away, through the API',
					},
					{
						displayName: 'Role',
						name: 'role',
						type: 'string',
						default: '',
						placeholder: 'First Party',
						description: roleRequired
							? 'Role name exactly as in the template'
							: 'Role name used by the fields of the document',
					},
					{
						displayName: 'Send Email',
						name: 'sendEmail',
						type: 'options',
						options: [
							{
								name: 'As the Submission',
								value: 'default',
								description: "Follow the submission's Send Email option",
							},
							{ name: 'No', value: 'no', description: 'Do not email this submitter' },
							{ name: 'Yes', value: 'yes', description: 'Email this submitter' },
						],
						default: 'default',
						description: 'Whether to email this submitter',
					},
				]),
			},
		],
	};
}

const submissionOptions: INodeProperties[] = [
	{
		displayName: 'BCC Completed',
		name: 'bccCompleted',
		type: 'string',
		placeholder: 'name@email.com',
		default: '',
		description: 'Email that gets the signed documents',
	},
	{
		displayName: 'Completed Redirect URL',
		name: 'completedRedirectUrl',
		type: 'string',
		default: '',
		description: 'Where submitters go after signing',
	},
	{
		displayName: 'Expire At',
		name: 'expireAt',
		type: 'dateTime',
		default: '',
		description: 'After this the submission can no longer be signed',
	},
	{
		displayName: 'Message Body',
		name: 'messageBody',
		type: 'string',
		typeOptions: { rows: 4 },
		default: '',
		description: 'Email body. Variables like {{submitter.link}} are filled in by DocuSeal.',
	},
	{ displayName: 'Message Subject', name: 'messageSubject', type: 'string', default: '' },
	{
		displayName: 'Order',
		name: 'order',
		type: 'options',
		options: [
			{ name: 'Preserved (One After the Other)', value: 'preserved' },
			{ name: 'Random (All at Once)', value: 'random' },
		],
		default: 'preserved',
		description: 'Whether submitters are asked in the listed order or all at once',
	},
	{
		displayName: 'Reply-To',
		name: 'replyTo',
		type: 'string',
		placeholder: 'name@email.com',
		default: '',
	},
	{
		displayName: 'Send Email',
		name: 'sendEmail',
		type: 'boolean',
		default: true,
		description: 'Whether DocuSeal emails the submitters',
	},
	{
		displayName: 'Send SMS',
		name: 'sendSms',
		type: 'boolean',
		default: false,
		description: 'Whether DocuSeal texts submitters that have a phone number',
	},
	{
		displayName: 'Variables (JSON)',
		name: 'variablesJson',
		type: 'json',
		default: '',
		description: 'Values for template variables, as a JSON object',
	},
];

const removeTagsOption: INodeProperties = {
	displayName: 'Remove Text Tags',
	name: 'removeTags',
	type: 'boolean',
	default: true,
	description: 'Whether to remove the {{...}} text tags from the document',
};
const flattenOption: INodeProperties = {
	displayName: 'Flatten',
	name: 'flatten',
	type: 'boolean',
	default: false,
	description: 'Whether to remove the PDF form fields',
};
const sharedLinkOption: INodeProperties = {
	displayName: 'Shared Link',
	name: 'sharedLink',
	type: 'boolean',
	default: true,
	description: 'Whether anyone with the link can fill in the template',
};

const fileSubmissionOptions = (kind: 'pdf' | 'docx' | 'html'): INodeProperties[] =>
	sorted([
		...submissionOptions.filter((option) => kind === 'docx' || option.name !== 'variablesJson'),
		{
			displayName: 'Name',
			name: 'name',
			type: 'string',
			default: '',
			description: 'Name of the submission',
		},
		{
			displayName: 'Merge Documents',
			name: 'mergeDocuments',
			type: 'boolean',
			default: false,
			description: 'Whether to merge all documents into one PDF',
		},
		...(kind === 'html' ? htmlOptions : []),
		...(kind === 'pdf' ? [fieldsJson, removeTagsOption, flattenOption] : []),
		...(kind === 'docx' ? [removeTagsOption] : []),
	]);

const submissionFields: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['submission'] } },
		options: [
			{ name: 'Archive', value: 'archive', action: 'Archive a submission' },
			{
				name: 'Create From DOCX',
				value: 'createFromDocx',
				action: 'Create a submission from DOCX',
				description: 'Send DOCX files for signature',
			},
			{
				name: 'Create From Emails',
				value: 'createFromEmails',
				action: 'Create submissions from emails',
				description: 'Send a template to a list of emails',
			},
			{
				name: 'Create From HTML',
				value: 'createFromHtml',
				action: 'Create a submission from HTML',
				description: 'Send an HTML document for signature',
			},
			{
				name: 'Create From PDF',
				value: 'createFromPdf',
				action: 'Create a submission from PDF',
				description: 'Send PDF files for signature',
			},
			{
				name: 'Create From Template',
				value: 'create',
				action: 'Create a submission from a template',
				description: 'Send a template for signature',
			},
			{
				name: 'Download Documents',
				value: 'download',
				action: 'Download submission documents',
				description: 'Download the signed or partly filled PDFs',
			},
			{ name: 'Get', value: 'get', action: 'Get a submission' },
			{
				name: 'Get Documents',
				value: 'getDocuments',
				action: 'Get submission documents',
				description: 'Get the links of the signed or partly filled PDFs',
			},
			{ name: 'Get Many', value: 'getMany', action: 'Get many submissions' },
			{ name: 'Update', value: 'update', action: 'Update a submission' },
		],
		default: 'create',
	},
	idField('submission', ['create', 'createFromEmails'], 'templateId', 'Template ID'),
	idField(
		'submission',
		['archive', 'download', 'get', 'getDocuments', 'update'],
		'submissionId',
		'Submission ID',
	),
	binaryFields('submission', ['createFromPdf'], 'PDF'),
	binaryFields('submission', ['createFromDocx'], 'DOCX'),
	...htmlFields('submission', ['createFromHtml']),
	submittersField(['create'], 'submitters', true),
	submittersField(['createFromPdf', 'createFromDocx', 'createFromHtml'], 'fileSubmitters', false),
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('submission', ['create']),
		options: submissionOptions,
	},
	{
		displayName: 'Options',
		name: 'pdfOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('submission', ['createFromPdf']),
		options: fileSubmissionOptions('pdf'),
	},
	{
		displayName: 'Options',
		name: 'docxOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('submission', ['createFromDocx']),
		options: fileSubmissionOptions('docx'),
	},
	{
		displayName: 'Options',
		name: 'htmlOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('submission', ['createFromHtml']),
		options: fileSubmissionOptions('html'),
	},
	{
		displayName: 'Emails',
		name: 'emails',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'joe@example.com, ann@example.com',
		displayOptions: show('submission', ['createFromEmails']),
		description: 'One submission is created per email, separated by commas',
	},
	{
		displayName: 'Options',
		name: 'emailOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('submission', ['createFromEmails']),
		options: submissionOptions.filter((option) =>
			['messageBody', 'messageSubject', 'sendEmail'].includes(option.name),
		),
	},
	{
		displayName: 'Merge Into One PDF',
		name: 'merge',
		type: 'boolean',
		default: false,
		displayOptions: show('submission', ['download', 'getDocuments']),
		description: 'Whether to get all documents merged into one PDF',
	},
	{
		displayName: 'Put Output File in Field',
		name: 'outputBinaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		displayOptions: show('submission', ['download']),
		hint: 'One output item per document, with the PDF in this binary field',
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show('submission', ['getMany']),
		options: [
			{
				displayName: 'Archived',
				name: 'archived',
				type: 'boolean',
				default: false,
				description: 'Whether to list only archived submissions instead of only active ones',
			},
			{
				displayName: 'Search',
				name: 'q',
				type: 'string',
				default: '',
				description: "Submitter's name, email or phone, partly",
			},
			{ displayName: 'Slug', name: 'slug', type: 'string', default: '' },
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				options: [
					{ name: 'Completed', value: 'completed' },
					{ name: 'Declined', value: 'declined' },
					{ name: 'Expired', value: 'expired' },
					{ name: 'Pending', value: 'pending' },
				],
				default: 'pending',
			},
			{ displayName: 'Template Folder', name: 'template_folder', type: 'string', default: '' },
			{ displayName: 'Template ID', name: 'template_id', type: 'number', default: 0 },
		],
	},
	...returnAllAndLimit('submission', 'getMany'),
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show('submission', ['update']),
		options: [
			{ displayName: 'Expire At', name: 'expireAt', type: 'dateTime', default: '' },
			{ displayName: 'Name', name: 'name', type: 'string', default: '' },
		],
	},
];

const submitterFields: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['submitter'] } },
		options: [
			{ name: 'Get', value: 'get', action: 'Get a submitter' },
			{ name: 'Get Many', value: 'getMany', action: 'Get many submitters' },
			{
				name: 'Update',
				value: 'update',
				action: 'Update a submitter',
				description: 'Change details, prefill values, resend or sign via the API',
			},
		],
		default: 'get',
	},
	idField('submitter', ['get', 'update'], 'submitterId', 'Submitter ID'),
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show('submitter', ['getMany']),
		options: [
			{ displayName: 'Completed After', name: 'completed_after', type: 'dateTime', default: '' },
			{ displayName: 'Completed Before', name: 'completed_before', type: 'dateTime', default: '' },
			{ displayName: 'External ID', name: 'external_id', type: 'string', default: '' },
			{
				displayName: 'Search',
				name: 'q',
				type: 'string',
				default: '',
				description: 'Name, email or phone, partly',
			},
			{ displayName: 'Slug', name: 'slug', type: 'string', default: '' },
			{ displayName: 'Submission ID', name: 'submission_id', type: 'number', default: 0 },
		],
	},
	...returnAllAndLimit('submitter', 'getMany'),
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show('submitter', ['update']),
		options: sorted([
			...submitterIdentity,
			{
				displayName: 'Completed',
				name: 'completed',
				type: 'boolean',
				default: false,
				description: 'Whether to sign for this submitter through the API',
			},
			{
				displayName: 'Completed Redirect URL',
				name: 'completedRedirectUrl',
				type: 'string',
				default: '',
			},
			{
				displayName: 'Message Body',
				name: 'messageBody',
				type: 'string',
				typeOptions: { rows: 4 },
				default: '',
			},
			{ displayName: 'Message Subject', name: 'messageSubject', type: 'string', default: '' },
			{
				displayName: 'Reply-To',
				name: 'replyTo',
				type: 'string',
				placeholder: 'name@email.com',
				default: '',
			},
			{
				displayName: 'Send Email',
				name: 'sendEmail',
				type: 'boolean',
				default: false,
				description: 'Whether to email the signature request again',
			},
			{
				displayName: 'Send SMS',
				name: 'sendSms',
				type: 'boolean',
				default: false,
				description: 'Whether to text the signature request again',
			},
		]),
	},
];

const templateOptions = (kind: 'pdf' | 'docx' | 'html' | 'plain'): INodeProperties[] =>
	sorted([
		{
			displayName: 'External ID',
			name: 'externalId',
			type: 'string',
			default: '',
			description: 'Your own ID for this template',
		},
		{ displayName: 'Folder Name', name: 'folderName', type: 'string', default: '' },
		{ displayName: 'Name', name: 'name', type: 'string', default: '' },
		...(kind === 'plain' ? [] : [sharedLinkOption]),
		...(kind === 'html' ? htmlOptions : []),
		...(kind === 'pdf' || kind === 'docx' ? [fieldsJson] : []),
		...(kind === 'pdf' ? [removeTagsOption] : []),
		...(kind === 'pdf' ? [flattenOption] : []),
	]);

const templateFields: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['template'] } },
		options: [
			{ name: 'Archive', value: 'archive', action: 'Archive a template' },
			{ name: 'Clone', value: 'clone', action: 'Clone a template' },
			{ name: 'Create From DOCX', value: 'createFromDocx', action: 'Create a template from DOCX' },
			{ name: 'Create From HTML', value: 'createFromHtml', action: 'Create a template from HTML' },
			{ name: 'Create From PDF', value: 'createFromPdf', action: 'Create a template from PDF' },
			{ name: 'Get', value: 'get', action: 'Get a template' },
			{ name: 'Get Many', value: 'getMany', action: 'Get many templates' },
			{
				name: 'Merge',
				value: 'merge',
				action: 'Merge templates',
				description: 'Combine several templates into a new one',
			},
			{ name: 'Update', value: 'update', action: 'Update a template' },
		],
		default: 'getMany',
	},
	idField('template', ['archive', 'clone', 'get', 'update'], 'templateId', 'Template ID'),
	binaryFields('template', ['createFromPdf'], 'PDF'),
	binaryFields('template', ['createFromDocx'], 'DOCX'),
	...htmlFields('template', ['createFromHtml']),
	{
		displayName: 'Template IDs',
		name: 'templateIds',
		type: 'string',
		required: true,
		default: '',
		placeholder: '1001, 1002',
		displayOptions: show('template', ['merge']),
		description: 'Templates to merge, in order, separated by commas',
	},
	{
		displayName: 'Options',
		name: 'pdfOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('template', ['createFromPdf']),
		options: templateOptions('pdf'),
	},
	{
		displayName: 'Options',
		name: 'docxOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('template', ['createFromDocx']),
		options: templateOptions('docx'),
	},
	{
		displayName: 'Options',
		name: 'htmlOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('template', ['createFromHtml']),
		options: templateOptions('html'),
	},
	{
		displayName: 'Options',
		name: 'cloneOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('template', ['clone']),
		options: templateOptions('plain'),
	},
	{
		displayName: 'Options',
		name: 'mergeOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('template', ['merge']),
		options: sorted([
			...templateOptions('html').filter(
				(o) => !['htmlFooter', 'htmlHeader', 'size'].includes(o.name),
			),
			{
				displayName: 'Roles',
				name: 'roles',
				type: 'string',
				default: '',
				placeholder: 'Client, Manager',
				description: 'Role names of the merged template, in order, separated by commas',
			},
		]),
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show('template', ['getMany']),
		options: [
			{
				displayName: 'Archived',
				name: 'archived',
				type: 'boolean',
				default: false,
				description: 'Whether to list only archived templates instead of only active ones',
			},
			{ displayName: 'External ID', name: 'external_id', type: 'string', default: '' },
			{ displayName: 'Folder', name: 'folder', type: 'string', default: '' },
			{
				displayName: 'Search',
				name: 'q',
				type: 'string',
				default: '',
				description: 'Template name, partly',
			},
			{ displayName: 'Slug', name: 'slug', type: 'string', default: '' },
		],
	},
	...returnAllAndLimit('template', 'getMany'),
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show('template', ['update']),
		options: [
			{ displayName: 'External ID', name: 'externalId', type: 'string', default: '' },
			{ displayName: 'Folder Name', name: 'folderName', type: 'string', default: '' },
			{ displayName: 'Name', name: 'name', type: 'string', default: '' },
			{
				displayName: 'Roles',
				name: 'roles',
				type: 'string',
				default: '',
				placeholder: 'Client, Manager',
				description: 'New role names, in order, separated by commas',
			},
		],
	},
];

export const properties: INodeProperties[] = [
	{
		displayName: 'Resource',
		name: 'resource',
		type: 'options',
		noDataExpression: true,
		options: [
			{ name: 'Submission', value: 'submission', description: 'A signature request' },
			{ name: 'Submitter', value: 'submitter', description: 'A person in a submission' },
			{ name: 'Template', value: 'template' },
		],
		default: 'submission',
	},
	...submissionFields,
	...submitterFields,
	...templateFields,
];
