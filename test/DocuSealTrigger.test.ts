import { createHmac } from 'node:crypto';
import type { IWebhookFunctions } from 'n8n-workflow';
import { describe, expect, it, vi } from 'vitest';
import { DocuSealTrigger } from '../nodes/DocuSealTrigger/DocuSealTrigger.node';

const SECRET = `whsec_${'k'.repeat(32)}`;
const event = {
	event_type: 'form.completed',
	timestamp: '2027-01-01T10:00:00Z',
	data: { id: 5, email: 'joe@example.com' },
};

function signed(body: object, secret = SECRET, at = Math.floor(Date.now() / 1000)) {
	const raw = Buffer.from(JSON.stringify(body));
	const hex = createHmac('sha256', secret).update(`${at}.`).update(raw).digest('hex');
	return { raw, header: `${at}.${hex}` };
}

function call({
	body = event as unknown,
	raw,
	headers = {} as Record<string, string>,
	events = ['form.completed'],
	credentials = { signingSecret: SECRET } as Record<string, unknown>,
}: {
	body?: unknown;
	raw?: Buffer;
	headers?: Record<string, string>;
	events?: string[];
	credentials?: Record<string, unknown>;
} = {}) {
	const status = vi.fn();
	const end = vi.fn();
	const res = { status: status.mockImplementation(() => res), end };
	const warn = vi.fn();
	const ctx = {
		getRequestObject: () => ({ body, rawBody: raw, headers }),
		getResponseObject: () => res,
		getNodeParameter: (name: string, fallback?: unknown) => (name === 'events' ? events : fallback),
		getCredentials: async () => credentials,
		logger: { warn },
		helpers: { returnJsonArray: (items: object[]) => items.map((json) => ({ json })) },
	} as unknown as IWebhookFunctions;
	return { response: new DocuSealTrigger().webhook.call(ctx), status, warn };
}

describe('DocuSeal Trigger', () => {
	it('starts the workflow for a selected event with a valid signature', async () => {
		const { raw, header } = signed(event);
		const { response, status } = call({ raw, headers: { 'x-docuseal-signature': header } });
		expect(await response).toEqual({ workflowData: [[{ json: event }]] });
		expect(status).not.toHaveBeenCalled();
	});

	it('refuses a signature made with another secret, and logs why', async () => {
		const { raw, header } = signed(event, 'z'.repeat(40));
		const { response, status, warn } = call({ raw, headers: { 'x-docuseal-signature': header } });
		expect(await response).toEqual({ noWebhookResponse: true });
		expect(status).toHaveBeenCalledWith(401);
		expect(warn.mock.calls[0][0]).toMatch(/does not match/);
	});

	it('refuses a call with no signature header, and logs why', async () => {
		const { raw } = signed(event);
		const { response, status, warn } = call({ raw });
		await response;
		expect(status).toHaveBeenCalledWith(401);
		expect(warn.mock.calls[0][0]).toMatch(/no X-Docuseal-Signature/);
	});

	it('refuses a signature older than five minutes', async () => {
		const { raw, header } = signed(event, SECRET, Math.floor(Date.now() / 1000) - 301);
		const { response, status } = call({ raw, headers: { 'x-docuseal-signature': header } });
		await response;
		expect(status).toHaveBeenCalledWith(401);
	});

	it('refuses a body changed after signing', async () => {
		const { header } = signed(event);
		const raw = Buffer.from(JSON.stringify({ ...event, data: { id: 6 } }));
		const { response, status } = call({ raw, headers: { 'x-docuseal-signature': header } });
		await response;
		expect(status).toHaveBeenCalledWith(401);
	});

	it('also checks the custom header secret when one is set', async () => {
		const { raw, header } = signed(event);
		const credentials = {
			signingSecret: SECRET,
			headerName: 'X-Shared',
			headerSecret: 'open-sesame',
		};
		const wrong = call({
			raw,
			credentials,
			headers: { 'x-docuseal-signature': header, 'x-shared': 'nope' },
		});
		await wrong.response;
		expect(wrong.status).toHaveBeenCalledWith(401);
		expect(wrong.warn.mock.calls[0][0]).toMatch(/X-Shared/);

		const right = call({
			raw,
			credentials,
			headers: { 'x-docuseal-signature': header, 'x-shared': 'open-sesame' },
		});
		expect(await right.response).toEqual({ workflowData: [[{ json: event }]] });
	});

	it('answers 200 without starting the workflow for an event that is not selected', async () => {
		const other = { ...event, event_type: 'template.created' };
		const { raw, header } = signed(other);
		const { response, status } = call({
			body: other,
			raw,
			headers: { 'x-docuseal-signature': header },
		});
		expect(await response).toEqual({ noWebhookResponse: true });
		expect(status).toHaveBeenCalledWith(200);
	});

	it('answers 200 to a signed body that is not a DocuSeal event', async () => {
		const { raw, header } = signed({ hello: 1 });
		const { response, status } = call({
			body: { hello: 1 },
			raw,
			headers: { 'x-docuseal-signature': header },
		});
		expect(await response).toEqual({ noWebhookResponse: true });
		expect(status).toHaveBeenCalledWith(200);
	});
});

describe('DocuSeal Trigger without a signing secret', () => {
	it('accepts the custom header alone, for DocuSeal versions that do not sign', async () => {
		const credentials = { signingSecret: '', headerName: 'X-Shared', headerSecret: 'open-sesame' };
		const { response } = call({ credentials, headers: { 'x-shared': 'open-sesame' } });
		expect(await response).toEqual({ workflowData: [[{ json: event }]] });
	});

	it('refuses every call when neither check is set up', async () => {
		const { response, status, warn } = call({ credentials: { signingSecret: '' } });
		await response;
		expect(status).toHaveBeenCalledWith(401);
		expect(warn.mock.calls[0][0]).toMatch(/signing secret or a custom header/);
	});
});

describe('DocuSeal Webhook credential test', () => {
	const test = (data: Record<string, unknown>) =>
		new DocuSealTrigger().methods.credentialTest.docuSealWebhookTest.call(
			{} as never,
			{ data } as never,
		);

	it('accepts a DocuSeal signing secret', async () => {
		expect(await test({ signingSecret: SECRET })).toEqual({
			status: 'OK',
			message: expect.any(String),
		});
	});

	it('flags a secret that is not in DocuSeal format', async () => {
		expect(await test({ signingSecret: 'abc' })).toEqual({
			status: 'Error',
			message: expect.stringMatching(/whsec_/),
		});
	});

	it('needs a value with a header name, and one of the two checks', async () => {
		expect((await test({ headerName: 'X-Shared', headerSecret: '' })).status).toBe('Error');
		expect((await test({})).status).toBe('Error');
		expect((await test({ headerName: 'X-Shared', headerSecret: 'v' })).status).toBe('OK');
	});
});
