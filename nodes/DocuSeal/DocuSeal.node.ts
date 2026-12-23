import {
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
	type IDataObject,
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
	type JsonObject,
} from 'n8n-workflow';
import { properties } from './descriptions';
import {
	buildFileDocuments,
	buildHtmlDocument,
	buildSubmissionSettings,
	buildSubmissionUpdate,
	buildSubmitters,
	buildSubmitterUpdate,
	buildTemplateSettings,
	buildTemplateUpdate,
	CREDENTIAL_NAME,
	documentFileName,
	idList,
	idPath,
	nameList,
	positiveId,
	type SubmissionOptions,
	type SubmitterInput,
} from './GenericFunctions';
import { docuSealList, docuSealRequest } from './transport';

function asObject(value: unknown): IDataObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? (value as IDataObject)
		: {};
}

function asList(value: unknown): IDataObject[] {
	return Array.isArray(value) ? (value as IDataObject[]) : [asObject(value)];
}

/** Drops filters left at their empty value, so they are not sent. */
function filters(value: IDataObject): IDataObject {
	const qs: IDataObject = {};
	for (const [key, entry] of Object.entries(value)) {
		if (entry === '' || entry === 0 || entry === null || entry === undefined) continue;
		qs[key] = entry;
	}
	return qs;
}

const LISTS: Record<string, string> = {
	submission: '/submissions',
	submitter: '/submitters',
	template: '/templates',
};
const PATHS: Record<string, string> = {
	submission: '/submissions',
	submitter: '/submitters',
	template: '/templates',
};
const UPDATES: Record<string, (fields: IDataObject, timezone: string) => IDataObject> = {
	submission: buildSubmissionUpdate,
	submitter: buildSubmitterUpdate,
	template: buildTemplateUpdate,
};
const ID_PARAMS: Record<string, string> = {
	submission: 'submissionId',
	submitter: 'submitterId',
	template: 'templateId',
};

type FileOptions = SubmissionOptions & {
	name?: string;
	fieldsJson?: string;
	mergeDocuments?: boolean;
	removeTags?: boolean;
	flatten?: boolean;
	htmlHeader?: string;
	htmlFooter?: string;
	size?: string;
	externalId?: string;
	folderName?: string;
	sharedLink?: boolean;
	roles?: string;
};

export class DocuSeal implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'DocuSeal',
		name: 'docuSeal',
		icon: { light: 'file:docuseal.svg', dark: 'file:docuseal.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Send documents for e-signature with DocuSeal (unofficial)',
		defaults: { name: 'DocuSeal' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: CREDENTIAL_NAME, required: true }],
		properties,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			// Input mistakes become NodeOperationErrors that point at the item.
			const local = <T>(work: () => T): T => {
				try {
					return work();
				} catch (error) {
					throw new NodeOperationError(this.getNode(), (error as Error).message, { itemIndex: i });
				}
			};
			const param = <T = unknown>(name: string, fallback?: unknown) =>
				this.getNodeParameter(name, i, fallback) as T;
			const files = async () => {
				const names = local(() =>
					nameList(param('binaryPropertyNames', 'data'), 'input binary fields'),
				);
				const result: Array<{ name: string; data: Buffer }> = [];
				for (const property of names) {
					const meta = this.helpers.assertBinaryData(i, property);
					result.push({
						name: meta.fileName ?? property,
						data: await this.helpers.getBinaryDataBuffer(i, property),
					});
				}
				return result;
			};

			try {
				const resource = param<string>('resource');
				const operation = param<string>('operation');
				let output: IDataObject[] = [];
				const binaries: Array<INodeExecutionData['binary']> = [];

				if (resource === 'submission' && operation === 'create') {
					const body = local(() => ({
						template_id: positiveId(param('templateId'), 'template ID'),
						...buildSubmissionSettings(param<SubmissionOptions>('options', {}), this.getTimezone()),
						submitters: buildSubmitters(
							param<{ submitter?: SubmitterInput[] }>('submitters', {}),
							true,
						),
					}));
					output = asList(await docuSealRequest.call(this, 'POST', '/submissions', body));
				} else if (
					resource === 'submission' &&
					(operation === 'createFromPdf' ||
						operation === 'createFromDocx' ||
						operation === 'createFromHtml')
				) {
					const kind =
						operation === 'createFromPdf'
							? 'pdf'
							: operation === 'createFromDocx'
								? 'docx'
								: 'html';
					const options = param<FileOptions>(`${kind}Options`, {});
					const input = kind === 'html' ? [] : await files();
					const body = local(() => {
						const request: IDataObject = {
							...buildSubmissionSettings(options, this.getTimezone()),
							documents:
								kind === 'html'
									? [buildHtmlDocument({ ...options, html: param('html') })]
									: buildFileDocuments(
											input,
											kind,
											kind === 'pdf' ? options.fieldsJson : undefined,
										),
							submitters: buildSubmitters(
								param<{ submitter?: SubmitterInput[] }>('fileSubmitters', {}),
								false,
							),
						};
						if (options.name) request.name = options.name;
						if (typeof options.mergeDocuments === 'boolean')
							request.merge_documents = options.mergeDocuments;
						if (kind !== 'html' && typeof options.removeTags === 'boolean')
							request.remove_tags = options.removeTags;
						if (kind === 'pdf' && typeof options.flatten === 'boolean')
							request.flatten = options.flatten;
						return request;
					});
					output = [
						asObject(await docuSealRequest.call(this, 'POST', `/submissions/${kind}`, body)),
					];
				} else if (resource === 'submission' && operation === 'createFromEmails') {
					const body = local(() => {
						const options = param<SubmissionOptions>('emailOptions', {});
						const settings = buildSubmissionSettings(options);
						return {
							template_id: positiveId(param('templateId'), 'template ID'),
							emails: nameList(param('emails'), 'emails', true).join(','),
							...(settings.send_email === undefined ? {} : { send_email: settings.send_email }),
							...(settings.message === undefined ? {} : { message: settings.message }),
						};
					});
					output = asList(await docuSealRequest.call(this, 'POST', '/submissions/emails', body));
				} else if (
					resource === 'submission' &&
					(operation === 'getDocuments' || operation === 'download')
				) {
					const path = local(() => idPath('/submissions', param('submissionId'), 'submission ID'));
					const merge = param<boolean>('merge', false);
					const result = asObject(
						await docuSealRequest.call(
							this,
							'GET',
							`${path}/documents`,
							undefined,
							merge ? { merge: true } : undefined,
						),
					);
					if (operation === 'getDocuments') {
						output = [result];
					} else {
						const property = param<string>('outputBinaryPropertyName', 'data');
						const documents = Array.isArray(result.documents)
							? (result.documents as IDataObject[])
							: [];
						if (documents.length === 0) {
							throw new NodeOperationError(
								this.getNode(),
								'DocuSeal returned no documents for this submission',
								{ itemIndex: i },
							);
						}
						for (const document of documents) {
							const data = (await this.helpers.httpRequest({
								method: 'GET',
								url: String(document.url),
								encoding: 'arraybuffer',
								json: false,
							})) as ArrayBuffer;
							binaries.push({
								[property]: await this.helpers.prepareBinaryData(
									Buffer.from(data),
									documentFileName(document.name),
									'application/pdf',
								),
							});
							output.push({ submission_id: result.id, ...document });
						}
					}
				} else if (operation === 'getMany' && LISTS[resource]) {
					output = await docuSealList.call(
						this,
						LISTS[resource],
						filters(param<IDataObject>('filters', {})),
						{
							returnAll: param<boolean>('returnAll', false),
							limit: param<number>('limit', 50),
						},
					);
				} else if (
					resource === 'template' &&
					(operation === 'createFromPdf' ||
						operation === 'createFromDocx' ||
						operation === 'createFromHtml')
				) {
					const kind =
						operation === 'createFromPdf'
							? 'pdf'
							: operation === 'createFromDocx'
								? 'docx'
								: 'html';
					const options = param<FileOptions>(`${kind}Options`, {});
					const input = kind === 'html' ? [] : await files();
					const body = local(() => {
						const request = buildTemplateSettings(options);
						if (kind === 'html') {
							const { name, ...html } = buildHtmlDocument({ ...options, html: param('html') });
							Object.assign(request, html, name === undefined ? {} : { name });
						} else {
							request.documents = buildFileDocuments(input, kind, options.fieldsJson);
							if (kind === 'pdf' && typeof options.removeTags === 'boolean')
								request.remove_tags = options.removeTags;
							if (kind === 'pdf' && typeof options.flatten === 'boolean')
								request.flatten = options.flatten;
						}
						return request;
					});
					output = [asObject(await docuSealRequest.call(this, 'POST', `/templates/${kind}`, body))];
				} else if (resource === 'template' && operation === 'merge') {
					const body = local(() => {
						const options = param<FileOptions>('mergeOptions', {});
						const request: IDataObject = {
							template_ids: idList(param('templateIds'), 'template IDs'),
							...buildTemplateSettings(options),
						};
						if (options.roles) request.roles = nameList(options.roles, 'roles', true);
						return request;
					});
					output = [asObject(await docuSealRequest.call(this, 'POST', '/templates/merge', body))];
				} else if (resource === 'template' && operation === 'clone') {
					const path = local(() => idPath('/templates', param('templateId'), 'template ID'));
					const body = local(() => buildTemplateSettings(param<FileOptions>('cloneOptions', {})));
					output = [asObject(await docuSealRequest.call(this, 'POST', `${path}/clone`, body))];
				} else if (
					PATHS[resource] &&
					(operation === 'get' || operation === 'archive' || operation === 'update')
				) {
					const label = `${resource} ID`;
					const path = local(() => idPath(PATHS[resource], param(ID_PARAMS[resource]), label));
					if (operation === 'get') {
						output = [asObject(await docuSealRequest.call(this, 'GET', path))];
					} else if (operation === 'archive') {
						output = [asObject(await docuSealRequest.call(this, 'DELETE', path))];
					} else {
						const fields = param<IDataObject>('updateFields', {});
						const timezone = this.getTimezone();
						const body = local(() => UPDATES[resource](fields, timezone));
						output = [asObject(await docuSealRequest.call(this, 'PUT', path, body))];
					}
				} else {
					throw new NodeOperationError(
						this.getNode(),
						`Unsupported operation: ${resource} ${operation}`,
						{ itemIndex: i },
					);
				}

				output.forEach((json, index) => {
					const binary = binaries[index];
					returnData.push({ json, ...(binary ? { binary } : {}), pairedItem: { item: i } });
				});
			} catch (error) {
				if (this.continueOnFail()) {
					const failure = error as { message: string; description?: string | null };
					const json: IDataObject = { error: failure.message };
					if (failure.description) json.description = failure.description;
					returnData.push({ json, pairedItem: { item: i } });
					continue;
				}
				if (error instanceof NodeApiError) {
					error.context.itemIndex = i;
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject);
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}
		return [returnData];
	}
}
