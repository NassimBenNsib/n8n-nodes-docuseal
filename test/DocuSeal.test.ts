import {
	NodeApiError,
	NodeOperationError,
	type IExecuteFunctions,
	type JsonObject,
} from 'n8n-workflow';
import { describe, expect, it, vi } from 'vitest';
import { DocuSeal } from '../nodes/DocuSeal/DocuSeal.node';

const node = {
	name: 'DocuSeal',
	type: 'n8n-nodes-docuseal.docuSeal',
	typeVersion: 1,
	position: [0, 0] as [number, number],
	parameters: {},
};
const US = 'https://api.docuseal.com';
const PDF = Buffer.from('%PDF-1.7\nhello');

const httpError = (status: number, data: unknown) => async () => {
	const axiosError = Object.assign(new Error(`Request failed with status code ${status}`), {
		isAxiosError: true,
		response: { status, data },
	});
	throw new NodeApiError(node, axiosError as unknown as JsonObject);
};

type Request = (...args: unknown[]) => Promise<unknown>;

function run(
	params: Record<string, unknown>,
	request: Request,
	{
		continueOnFail = false,
		credentials = { server: 'us', apiKey: 'k' } as Record<string, unknown>,
		files = { data: { fileName: 'Contract.pdf', buffer: PDF } } as Record<
			string,
			{ fileName: string; buffer: Buffer }
		>,
		download = async () => Buffer.from('signed') as unknown,
	} = {},
) {
	const http = vi.fn(request);
	const plain = vi.fn(download);
	const ctx = {
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name: string, _i: number, fallback?: unknown) => params[name] ?? fallback,
		getNode: () => node,
		getCredentials: async () => credentials,
		continueOnFail: () => continueOnFail,
		getTimezone: () => 'Africa/Tunis',
		helpers: {
			httpRequestWithAuthentication: http,
			httpRequest: plain,
			assertBinaryData: (_i: number, name: string) => {
				if (!files[name]) throw new Error(`no binary field ${name}`);
				return { fileName: files[name].fileName, mimeType: 'application/pdf' };
			},
			getBinaryDataBuffer: async (_i: number, name: string) => files[name].buffer,
			prepareBinaryData: async (data: Buffer, fileName: string, mimeType: string) => ({
				data: data.toString('base64'),
				fileName,
				mimeType,
			}),
		},
	} as unknown as IExecuteFunctions;
	return { result: new DocuSeal().execute.call(ctx), http, plain };
}

const out = async (result: Promise<unknown>) =>
	(
		(await result) as Array<
			Array<{ json: unknown; binary?: Record<string, { fileName: string; data: string }> }>
		>
	)[0];
const jsonOf = async (result: Promise<unknown>) => (await out(result)).map((item) => item.json);
const call = (http: ReturnType<typeof vi.fn>, index = 0) =>
	http.mock.calls[index][1] as {
		method: string;
		url: string;
		body?: Record<string, unknown>;
		qs?: Record<string, unknown>;
	};

const joe = { role: 'First Party', email: 'joe@example.com', name: 'Joe' };

describe('DocuSeal node: submissions', () => {
	it('creates a submission from a template, one output item per submitter', async () => {
		const { result, http } = run(
			{
				resource: 'submission',
				operation: 'create',
				templateId: '1001',
				submitters: { submitter: [{ ...joe, valuesJson: '{"Company":"Acme"}' }] },
				options: { sendEmail: false, order: 'random' },
			},
			async () => [{ id: 1, slug: 'abc', embed_src: 'https://docuseal.com/s/abc' }],
		);
		expect(await jsonOf(result)).toEqual([
			{ id: 1, slug: 'abc', embed_src: 'https://docuseal.com/s/abc' },
		]);
		expect(http.mock.calls[0][0]).toBe('docuSealApi');
		expect(call(http)).toMatchObject({
			method: 'POST',
			url: `${US}/submissions`,
			body: {
				template_id: 1001,
				send_email: false,
				order: 'random',
				submitters: [
					{
						role: 'First Party',
						email: 'joe@example.com',
						name: 'Joe',
						values: { Company: 'Acme' },
					},
				],
			},
		});
	});

	it('needs a role on each template submitter', async () => {
		const { result, http } = run(
			{
				resource: 'submission',
				operation: 'create',
				templateId: '1001',
				submitters: { submitter: [{ email: 'joe@example.com' }] },
			},
			async () => [],
		);
		await expect(result).rejects.toThrow(/role is required/);
		await expect(result).rejects.toBeInstanceOf(NodeOperationError);
		expect(http).not.toHaveBeenCalled();
	});

	it('sends several PDF files with fields on the first', async () => {
		const { result, http } = run(
			{
				resource: 'submission',
				operation: 'createFromPdf',
				binaryPropertyNames: 'data, annex',
				fileSubmitters: { submitter: [{ email: 'joe@example.com' }] },
				pdfOptions: {
					name: 'Deal',
					flatten: true,
					mergeDocuments: true,
					fieldsJson: '[{"name":"Sign","type":"signature"}]',
				},
			},
			async () => ({ id: 7, submitters: [] }),
			{
				files: {
					data: { fileName: 'Contract.pdf', buffer: PDF },
					annex: { fileName: 'Annex.pdf', buffer: PDF },
				},
			},
		);
		expect(await jsonOf(result)).toEqual([{ id: 7, submitters: [] }]);
		const { url, body } = call(http);
		expect(url).toBe(`${US}/submissions/pdf`);
		expect(body).toMatchObject({
			name: 'Deal',
			flatten: true,
			merge_documents: true,
			submitters: [{ email: 'joe@example.com' }],
		});
		expect(body?.documents).toEqual([
			{
				name: 'Contract',
				file: PDF.toString('base64'),
				fields: [{ name: 'Sign', type: 'signature' }],
			},
			{ name: 'Annex', file: PDF.toString('base64') },
		]);
	});

	it('refuses a file that is not a PDF before calling DocuSeal', async () => {
		const { result, http } = run(
			{
				resource: 'submission',
				operation: 'createFromPdf',
				binaryPropertyNames: 'data',
				fileSubmitters: { submitter: [{ email: 'joe@example.com' }] },
			},
			async () => ({}),
			{ files: { data: { fileName: 'notes.txt', buffer: Buffer.from('hello') } } },
		);
		await expect(result).rejects.toThrow(/"notes.txt" is not a PDF/);
		expect(http).not.toHaveBeenCalled();
	});

	it('sends DOCX without the PDF-only flatten option', async () => {
		const { result, http } = run(
			{
				resource: 'submission',
				operation: 'createFromDocx',
				binaryPropertyNames: 'data',
				fileSubmitters: { submitter: [{ email: 'joe@example.com' }] },
				docxOptions: { flatten: true, removeTags: false, variablesJson: '{"price":"10"}' },
			},
			async () => ({ id: 8 }),
			{ files: { data: { fileName: 'Offer.docx', buffer: Buffer.from('PK\u0003\u0004docx') } } },
		);
		await result;
		const { url, body } = call(http);
		expect(url).toBe(`${US}/submissions/docx`);
		expect(body).toMatchObject({ remove_tags: false, variables: { price: '10' } });
		expect(body).not.toHaveProperty('flatten');
	});

	it('sends an HTML document', async () => {
		const { result, http } = run(
			{
				resource: 'submission',
				operation: 'createFromHtml',
				html: '<p>Sign</p>',
				fileSubmitters: { submitter: [{ email: 'joe@example.com' }] },
				htmlOptions: { name: 'Note', size: 'A4', htmlFooter: '<p>1</p>' },
			},
			async () => ({ id: 9 }),
		);
		await result;
		const { url, body } = call(http);
		expect(url).toBe(`${US}/submissions/html`);
		expect(body?.name).toBe('Note');
		expect(body?.documents).toEqual([
			{ html: '<p>Sign</p>', name: 'Note', size: 'A4', html_footer: '<p>1</p>' },
		]);
	});

	it('creates submissions from a list of emails', async () => {
		const { result, http } = run(
			{
				resource: 'submission',
				operation: 'createFromEmails',
				templateId: '5',
				emails: 'a@example.com, b@example.com',
				emailOptions: { sendEmail: true, messageSubject: 'Please sign' },
			},
			async () => [{ id: 1 }, { id: 2 }],
		);
		expect(await jsonOf(result)).toEqual([{ id: 1 }, { id: 2 }]);
		expect(call(http).body).toEqual({
			template_id: 5,
			emails: 'a@example.com,b@example.com',
			send_email: true,
			message: { subject: 'Please sign' },
		});
	});

	it('downloads every document into its own item', async () => {
		const { result, http, plain } = run(
			{
				resource: 'submission',
				operation: 'download',
				submissionId: '12',
				merge: false,
				outputBinaryPropertyName: 'pdf',
			},
			async () => ({
				id: 12,
				documents: [
					{ name: 'Contract', url: 'https://files/1' },
					{ name: 'Annex', url: 'https://files/2' },
				],
			}),
		);
		const items = await out(result);
		expect(call(http)).toMatchObject({
			method: 'GET',
			url: `${US}/submissions/12/documents`,
			qs: undefined,
		});
		expect(plain.mock.calls.map((args) => (args[0] as { url: string }).url)).toEqual([
			'https://files/1',
			'https://files/2',
		]);
		expect(items.map((item) => item.json)).toEqual([
			{ submission_id: 12, name: 'Contract', url: 'https://files/1' },
			{ submission_id: 12, name: 'Annex', url: 'https://files/2' },
		]);
		expect(items.map((item) => item.binary?.pdf.fileName)).toEqual(['Contract.pdf', 'Annex.pdf']);
	});

	it('asks for one merged PDF when Merge is on', async () => {
		const { result, http } = run(
			{ resource: 'submission', operation: 'getDocuments', submissionId: '12', merge: true },
			async () => ({ id: 12, documents: [] }),
		);
		await result;
		expect(call(http).qs).toEqual({ merge: true });
	});

	it('pages through submissions with the next cursor and drops empty filters', async () => {
		const full = Array.from({ length: 100 }, (_, index) => ({ id: 101 - index }));
		const pages = [
			{ data: full, pagination: { count: 100, next: 2, prev: 101 } },
			{ data: [{ id: 1 }], pagination: { count: 1, next: null, prev: 1 } },
		];
		let page = 0;
		const { result, http } = run(
			{
				resource: 'submission',
				operation: 'getMany',
				returnAll: true,
				filters: { status: 'completed', q: '', template_id: 0 },
			},
			async () => pages[page++],
		);
		expect(await jsonOf(result)).toEqual([...full, { id: 1 }]);
		expect(call(http, 0).qs).toEqual({ status: 'completed', limit: 100 });
		expect(call(http, 1).qs).toEqual({ status: 'completed', limit: 100, after: 2 });
	});

	it('stops at the limit', async () => {
		const { result, http } = run(
			{ resource: 'submitter', operation: 'getMany', returnAll: false, limit: 2, filters: {} },
			async () => ({
				data: [{ id: 1 }, { id: 2 }],
				pagination: { next: 2 },
			}),
		);
		expect(await jsonOf(result)).toEqual([{ id: 1 }, { id: 2 }]);
		expect(http).toHaveBeenCalledTimes(1);
		expect(call(http)).toMatchObject({ url: `${US}/submitters`, qs: { limit: 2 } });
	});

	it('updates and archives a submission', async () => {
		const update = run(
			{
				resource: 'submission',
				operation: 'update',
				submissionId: '4',
				updateFields: { name: 'Renamed' },
			},
			async () => ({ id: 4 }),
		);
		await update.result;
		expect(call(update.http)).toMatchObject({
			method: 'PUT',
			url: `${US}/submissions/4`,
			body: { name: 'Renamed' },
		});

		const archive = run(
			{ resource: 'submission', operation: 'archive', submissionId: '4' },
			async () => ({ id: 4, archived_at: 'now' }),
		);
		expect(await jsonOf(archive.result)).toEqual([{ id: 4, archived_at: 'now' }]);
		expect(call(archive.http)).toMatchObject({ method: 'DELETE', url: `${US}/submissions/4` });
	});
});

describe('DocuSeal node: submitters and templates', () => {
	it('updates a submitter', async () => {
		const { result, http } = run(
			{
				resource: 'submitter',
				operation: 'update',
				submitterId: '55',
				updateFields: { email: 'new@example.com', sendEmail: true },
			},
			async () => ({ id: 55 }),
		);
		await result;
		expect(call(http)).toMatchObject({
			method: 'PUT',
			url: `${US}/submitters/55`,
			body: { email: 'new@example.com', send_email: true },
		});
	});

	it('refuses an update with no fields', async () => {
		const { result, http } = run(
			{ resource: 'template', operation: 'update', templateId: '9', updateFields: {} },
			async () => ({}),
		);
		await expect(result).rejects.toThrow(/at least one field/);
		expect(http).not.toHaveBeenCalled();
	});

	it('creates a template from PDF', async () => {
		const { result, http } = run(
			{
				resource: 'template',
				operation: 'createFromPdf',
				binaryPropertyNames: 'data',
				pdfOptions: { name: 'NDA', folderName: 'Legal', sharedLink: false },
			},
			async () => ({ id: 70 }),
		);
		await result;
		expect(call(http)).toMatchObject({
			url: `${US}/templates/pdf`,
			body: {
				name: 'NDA',
				folder_name: 'Legal',
				shared_link: false,
				documents: [{ name: 'Contract', file: PDF.toString('base64') }],
			},
		});
	});

	it('creates a template from HTML with the HTML at the top level', async () => {
		const { result, http } = run(
			{
				resource: 'template',
				operation: 'createFromHtml',
				html: '<p>x</p>',
				htmlOptions: { name: 'Letter', size: 'A4' },
			},
			async () => ({ id: 71 }),
		);
		await result;
		expect(call(http)).toMatchObject({
			url: `${US}/templates/html`,
			body: { html: '<p>x</p>', name: 'Letter', size: 'A4' },
		});
	});

	it('clones and merges templates', async () => {
		const clone = run(
			{ resource: 'template', operation: 'clone', templateId: '9', cloneOptions: { name: 'Copy' } },
			async () => ({ id: 10 }),
		);
		await clone.result;
		expect(call(clone.http)).toMatchObject({
			method: 'POST',
			url: `${US}/templates/9/clone`,
			body: { name: 'Copy' },
		});

		const merge = run(
			{
				resource: 'template',
				operation: 'merge',
				templateIds: '9, 10',
				mergeOptions: { name: 'Both', roles: 'Client, Manager' },
			},
			async () => ({ id: 11 }),
		);
		await merge.result;
		expect(call(merge.http)).toMatchObject({
			url: `${US}/templates/merge`,
			body: { template_ids: [9, 10], name: 'Both', roles: ['Client', 'Manager'] },
		});
	});

	it('uses the EU or self-hosted address of the credential', async () => {
		const eu = run(
			{ resource: 'template', operation: 'get', templateId: '9' },
			async () => ({ id: 9 }),
			{ credentials: { server: 'eu', apiKey: 'k' } },
		);
		await eu.result;
		expect(call(eu.http).url).toBe('https://api.docuseal.eu/templates/9');

		const own = run(
			{ resource: 'template', operation: 'get', templateId: '9' },
			async () => ({ id: 9 }),
			{
				credentials: {
					server: 'selfHosted',
					baseUrl: 'https://sign.example.com/api/',
					apiKey: 'k',
				},
			},
		);
		await own.result;
		expect(call(own.http).url).toBe('https://sign.example.com/api/templates/9');
	});
});

describe('DocuSeal node: errors', () => {
	it("shows DocuSeal's message and a hint on 401", async () => {
		const { result } = run(
			{ resource: 'template', operation: 'get', templateId: '9' },
			httpError(401, { error: 'Not authenticated' }),
		);
		const error = (await result.catch((e: unknown) => e)) as NodeApiError;
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('DocuSeal: Not authenticated');
		expect(error.httpCode).toBe('401');
		expect(error.description).toMatch(/server/);
		expect(error.context.itemIndex).toBe(0);
	});

	it('shows a 422 message with no repeated description', async () => {
		const { result } = run(
			{ resource: 'template', operation: 'get', templateId: '9' },
			httpError(422, { error: 'Template not found' }),
		);
		const error = (await result.catch((e: unknown) => e)) as NodeApiError;
		expect(error.message).toBe('DocuSeal: Template not found');
		expect(error.description).toBeNull();
	});

	it('outputs the error with Continue On Fail', async () => {
		const { result } = run(
			{ resource: 'template', operation: 'get', templateId: '9' },
			httpError(422, { error: 'Template not found' }),
			{
				continueOnFail: true,
			},
		);
		expect(await jsonOf(result)).toEqual([{ error: 'DocuSeal: Template not found' }]);
	});

	it('checks IDs before calling', async () => {
		const { result, http } = run(
			{ resource: 'submitter', operation: 'get', submitterId: 'abc' },
			async () => ({}),
		);
		await expect(result).rejects.toThrow(/submitter ID must be a positive whole number/);
		expect(http).not.toHaveBeenCalled();
	});
});

describe('DocuSeal node: review fixes', () => {
	it('keeps the submission Send Email off when submitters carry the n8n defaults', async () => {
		const { result, http } = run(
			{
				resource: 'submission',
				operation: 'create',
				templateId: '1001',
				// n8n fills every default of a fixedCollection entry.
				submitters: {
					submitter: [
						{ ...joe, sendEmail: 'default', completed: false, phone: '', externalId: '' },
					],
				},
				options: { sendEmail: false },
			},
			async () => [],
		);
		await result;
		const body = call(http).body as {
			send_email: boolean;
			submitters: Array<Record<string, unknown>>;
		};
		expect(body.send_email).toBe(false);
		expect(body.submitters[0]).not.toHaveProperty('send_email');
		expect(body.submitters[0]).not.toHaveProperty('completed');
	});

	it('explains a 404 HTML page from a self-hosted server', async () => {
		const { result } = run(
			{ resource: 'template', operation: 'merge', templateIds: '1, 2' },
			httpError(404, '<!DOCTYPE html><html>Not Found</html>'),
			{
				credentials: { server: 'selfHosted', baseUrl: 'https://sign.example.com/api', apiKey: 'k' },
			},
		);
		const error = (await result.catch((e: unknown) => e)) as NodeApiError;
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('DocuSeal: not found (404)');
		expect(error.description).toMatch(/open-source edition/);
		expect(error.httpCode).toBe('404');
	});

	it('stops paging after a short page', async () => {
		const { result, http } = run(
			{ resource: 'template', operation: 'getMany', returnAll: true, filters: {} },
			async () => ({
				data: [{ id: 2 }, { id: 1 }],
				pagination: { next: 1 },
			}),
		);
		expect(await jsonOf(result)).toEqual([{ id: 2 }, { id: 1 }]);
		expect(http).toHaveBeenCalledTimes(1);
	});

	it('sends Expire At in the workflow time zone', async () => {
		const { result, http } = run(
			{
				resource: 'submission',
				operation: 'update',
				submissionId: '4',
				updateFields: { expireAt: '2027-01-31T12:00:00' },
			},
			async () => ({}),
		);
		await result;
		expect(call(http).body).toEqual({ expire_at: '2027-01-31T12:00:00+01:00' });
	});

	it('does not send Remove Text Tags for a DOCX template, which has no such option', async () => {
		const { result, http } = run(
			{
				resource: 'template',
				operation: 'createFromDocx',
				binaryPropertyNames: 'data',
				docxOptions: { removeTags: false },
			},
			async () => ({}),
			{ files: { data: { fileName: 'Offer.docx', buffer: Buffer.from('PK\u0003\u0004docx') } } },
		);
		await result;
		expect(call(http).body).not.toHaveProperty('remove_tags');
	});
});
