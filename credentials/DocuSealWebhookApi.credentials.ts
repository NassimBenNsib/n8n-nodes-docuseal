import type { Icon, ICredentialType, INodeProperties } from 'n8n-workflow';

export class DocuSealWebhookApi implements ICredentialType {
	name = 'docuSealWebhookApi';

	displayName = 'DocuSeal Webhook API';

	icon: Icon = {
		light: 'file:../nodes/DocuSeal/docuseal.svg',
		dark: 'file:../nodes/DocuSeal/docuseal.dark.svg',
	};

	documentationUrl =
		'https://github.com/NassimBenNsib/n8n-nodes-docuseal?tab=readme-ov-file#trigger';

	properties: INodeProperties[] = [
		{
			displayName: 'Signing Secret',
			name: 'signingSecret',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			placeholder: 'whsec_...',
			description:
				'The secret DocuSeal shows for this webhook, in Settings → Webhooks. When set, every call must be signed with it. Leave empty only for a DocuSeal version that does not sign webhooks, and use a custom header instead.',
		},
		{
			displayName: 'Custom Header Name',
			name: 'headerName',
			type: 'string',
			default: '',
			placeholder: 'X-Webhook-Secret',
			description:
				'Optional. If you added a secret header to the webhook in DocuSeal (Add Secret), its name.',
		},
		{
			displayName: 'Custom Header Value',
			name: 'headerSecret',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			description: 'The value of that header',
		},
	];
}
