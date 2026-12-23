import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	Icon,
	INodeProperties,
} from 'n8n-workflow';
import { EU_URL, US_URL } from '../nodes/DocuSeal/GenericFunctions';

export class DocuSealApi implements ICredentialType {
	name = 'docuSealApi';

	displayName = 'DocuSeal API';

	icon: Icon = {
		light: 'file:../nodes/DocuSeal/docuseal.svg',
		dark: 'file:../nodes/DocuSeal/docuseal.dark.svg',
	};

	documentationUrl =
		'https://github.com/NassimBenNsib/n8n-nodes-docuseal?tab=readme-ov-file#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'Server',
			name: 'server',
			type: 'options',
			options: [
				{ name: 'Global (api.docuseal.com)', value: 'us' },
				{ name: 'EU (api.docuseal.eu)', value: 'eu' },
				{ name: 'Self-Hosted', value: 'selfHosted' },
			],
			default: 'us',
			description:
				'Where your DocuSeal account lives: the EU server is for accounts made on docuseal.eu',
		},
		{
			displayName: 'API URL',
			name: 'baseUrl',
			type: 'string',
			default: '',
			placeholder: 'https://sign.example.com/api',
			required: true,
			displayOptions: { show: { server: ['selfHosted'] } },
			description: 'Your DocuSeal address followed by /api',
		},
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description: 'In DocuSeal, open Settings → API and copy the key',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				'X-Auth-Token': '={{$credentials.apiKey.trim()}}',
				Accept: 'application/json',
			},
		},
	};

	// Lists one template. DocuSeal answers a wrong key with HTTP 401 "Not authenticated".
	test: ICredentialTestRequest = {
		request: {
			baseURL: `={{$credentials.server === "eu" ? "${EU_URL}" : $credentials.server === "selfHosted" ? $credentials.baseUrl.trim().replace(/\\/+$/, "") : "${US_URL}"}}`,
			url: '/templates',
			qs: { limit: 1 },
			method: 'GET',
		},
	};
}
