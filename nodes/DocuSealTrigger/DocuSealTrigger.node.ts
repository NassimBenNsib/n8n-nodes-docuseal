import {
	NodeConnectionTypes,
	type ICredentialTestFunctions,
	type ICredentialsDecrypted,
	type IDataObject,
	type IHookFunctions,
	type INodeCredentialTestResult,
	type INodeType,
	type INodeTypeDescription,
	type IWebhookFunctions,
	type IWebhookResponseData,
} from 'n8n-workflow';
import {
	headerSecretMatches,
	signatureIsValid,
	webhookCredentialProblem,
	WEBHOOK_EVENTS,
} from '../DocuSeal/GenericFunctions';

const WEBHOOK_CREDENTIAL = 'docuSealWebhookApi';

const LABELS: Record<(typeof WEBHOOK_EVENTS)[number], [string, string]> = {
	'form.viewed': ['Form Viewed', 'A submitter opened the signing form'],
	'form.started': ['Form Started', 'A submitter started filling in the form'],
	'form.completed': ['Form Completed', 'A submitter finished and signed'],
	'form.declined': ['Form Declined', 'A submitter declined to sign'],
	'submission.created': ['Submission Created', 'A submission was created'],
	'submission.completed': ['Submission Completed', 'Every submitter has signed'],
	'submission.expired': ['Submission Expired', 'A submission expired before it was signed'],
	'submission.archived': ['Submission Archived', 'A submission was archived'],
	'template.created': ['Template Created', 'A template was created'],
	'template.updated': ['Template Updated', 'A template was changed'],
	'template.archived': ['Template Archived', 'A template was archived'],
};

export class DocuSealTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'DocuSeal Trigger',
		name: 'docuSealTrigger',
		icon: { light: 'file:docuseal.svg', dark: 'file:docuseal.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Starts the workflow on DocuSeal events (unofficial)',
		defaults: { name: 'DocuSeal Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'docuSealWebhookApi', required: true, testedBy: 'docuSealWebhookTest' }],
		webhooks: [
			{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' },
		],
		properties: [
			{
				displayName:
					"DocuSeal has no API to add webhooks: copy the Production URL above into DocuSeal, Settings → Webhooks, then paste that webhook's signing secret into the credential. DocuSeal Cloud only calls HTTPS addresses.",
				name: 'setupNotice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				default: ['form.completed'],
				description: 'Which events start the workflow. Also tick them for the webhook in DocuSeal.',
				options: WEBHOOK_EVENTS.map((value) => ({
					name: LABELS[value][0],
					value,
					description: LABELS[value][1],
				})).sort((a, b) => a.name.localeCompare(b.name)),
			},
		],
	};

	methods = {
		credentialTest: {
			/** No DocuSeal call can check a webhook secret, so this checks what was typed. */
			async docuSealWebhookTest(
				this: ICredentialTestFunctions,
				credential: ICredentialsDecrypted,
			): Promise<INodeCredentialTestResult> {
				const problem = webhookCredentialProblem(credential.data ?? {});
				return problem === undefined
					? {
							status: 'OK',
							message: 'The settings look right. DocuSeal calls will be checked when they arrive.',
						}
					: { status: 'Error', message: problem };
			},
		},
	};

	// DocuSeal has no API to add or remove webhooks: the user adds the URL in DocuSeal's
	// settings, so there is nothing to register, check or clean up here.
	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				return true;
			},
			async create(this: IHookFunctions): Promise<boolean> {
				return true;
			},
			async delete(this: IHookFunctions): Promise<boolean> {
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject();
		const res = this.getResponseObject();
		const answer = (code: number): IWebhookResponseData => {
			res.status(code).end();
			return { noWebhookResponse: true };
		};

		const credentials = await this.getCredentials(WEBHOOK_CREDENTIAL);
		const secret = String(credentials.signingSecret ?? '').trim();
		const headerName = String(credentials.headerName ?? '').trim();
		const headers = req.headers as IDataObject | undefined;
		if (secret === '' && headerName === '') {
			this.logger.warn(
				'DocuSeal Trigger: refused a call: the credential needs a signing secret or a custom header to check calls',
			);
			return answer(401);
		}
		if (secret !== '') {
			const header = headers?.['x-docuseal-signature'];
			if (!signatureIsValid(req.rawBody, header, secret)) {
				// Logged, so a secret that no longer matches (for example a new webhook in DocuSeal) is visible.
				this.logger.warn(
					header
						? 'DocuSeal Trigger: refused a call whose X-Docuseal-Signature does not match the signing secret, or is more than 5 minutes old'
						: 'DocuSeal Trigger: refused a call with no X-Docuseal-Signature header',
				);
				return answer(401);
			}
		}
		if (
			headerName !== '' &&
			!headerSecretMatches(headers, headerName, String(credentials.headerSecret ?? ''))
		) {
			this.logger.warn(
				`DocuSeal Trigger: refused a call whose ${headerName} header does not match the credential`,
			);
			return answer(401);
		}

		const body = req.body as IDataObject | undefined;
		const events = this.getNodeParameter('events', []) as string[];
		if (typeof body?.event_type !== 'string' || !events.includes(body.event_type))
			return answer(200);
		return { workflowData: [this.helpers.returnJsonArray([body])] };
	}
}
