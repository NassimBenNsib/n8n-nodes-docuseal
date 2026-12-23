import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
	apiBaseUrl,
	buildFileDocuments,
	buildHtmlDocument,
	buildSubmissionSettings,
	buildSubmissionUpdate,
	buildSubmitters,
	buildSubmitterUpdate,
	buildTemplateSettings,
	buildTemplateUpdate,
	documentFileName,
	errorMessage,
	headerSecretMatches,
	idList,
	idPath,
	nameList,
	positiveId,
	webhookCredentialProblem,
	withTimezone,
	signatureIsValid,
} from '../nodes/DocuSeal/GenericFunctions';

const PDF = Buffer.from('%PDF-1.7\n...');
const DOCX = Buffer.from('PK\u0003\u0004 docx');

describe('apiBaseUrl', () => {
	it('picks the US, EU or self-hosted address', () => {
		expect(apiBaseUrl({ server: 'us' })).toBe('https://api.docuseal.com');
		expect(apiBaseUrl({ server: 'eu' })).toBe('https://api.docuseal.eu');
		expect(apiBaseUrl({ server: 'selfHosted', baseUrl: ' https://sign.example.com/api/ ' })).toBe(
			'https://sign.example.com/api',
		);
	});

	it('rejects a self-hosted address that is not http(s)', () => {
		expect(() => apiBaseUrl({ server: 'selfHosted', baseUrl: 'sign.example.com' })).toThrow(
			/API URL/,
		);
	});
});

describe('idPath', () => {
	it('accepts positive whole numbers only', () => {
		expect(idPath('/submissions', ' 1001 ', 'submission ID')).toBe('/submissions/1001');
		expect(idPath('/templates', 7, 'template ID')).toBe('/templates/7');
		for (const bad of ['', '0', '-1', '1.5', '../users', 'abc']) {
			expect(() => idPath('/submissions', bad, 'submission ID')).toThrow(/submission ID/);
		}
	});
});

describe('buildSubmitters', () => {
	it('maps each submitter and parses values and metadata JSON', () => {
		expect(
			buildSubmitters(
				{
					submitter: [
						{
							role: ' Client ',
							email: 'joe@example.com',
							name: 'Joe',
							phone: '+21612345678',
							externalId: 'c-1',
							valuesJson: '{"First Name":"Joe"}',
							metadataJson: '{"crm":42}',
							sendEmail: false,
							completed: true,
						},
						{ email: 'ann@example.com' },
					],
				},
				false,
			),
		).toEqual([
			{
				role: 'Client',
				email: 'joe@example.com',
				name: 'Joe',
				phone: '+21612345678',
				external_id: 'c-1',
				values: { 'First Name': 'Joe' },
				metadata: { crm: 42 },
				send_email: false,
				completed: true,
			},
			{ email: 'ann@example.com' },
		]);
	});

	it('names the submitter and field that are wrong', () => {
		const one =
			(s: object, needRole = false) =>
			() =>
				buildSubmitters({ submitter: [s] }, needRole);
		expect(() => buildSubmitters({}, false)).toThrow(/at least one submitter/);
		expect(one({ name: 'Joe' })).toThrow(/submitter 1.*email or phone/);
		expect(one({ email: 'nope' })).toThrow(/submitter 1.*email/);
		expect(one({ phone: '12 34' })).toThrow(/submitter 1.*phone/);
		expect(one({ email: 'a@b.co', valuesJson: '[1]' })).toThrow(/submitter 1.*values.*JSON object/);
		expect(one({ email: 'a@b.co', metadataJson: '{' })).toThrow(/submitter 1.*metadata.*JSON/);
		expect(one({ email: 'a@b.co' }, true)).toThrow(/submitter 1.*role/);
	});
});

describe('buildSubmissionSettings', () => {
	it('maps every option', () => {
		expect(
			buildSubmissionSettings({
				sendEmail: false,
				sendSms: true,
				order: 'random',
				completedRedirectUrl: 'https://example.com/done',
				bccCompleted: 'archive@example.com',
				replyTo: 'hello@example.com',
				expireAt: '2026-12-31T10:00:00',
				messageSubject: 'Please sign',
				messageBody: 'Hi {{submitter.name}}, {{submitter.link}}',
				variablesJson: '{"amount":"1200"}',
			}),
		).toEqual({
			send_email: false,
			send_sms: true,
			order: 'random',
			completed_redirect_url: 'https://example.com/done',
			bcc_completed: 'archive@example.com',
			reply_to: 'hello@example.com',
			expire_at: '2026-12-31T10:00:00',
			message: { subject: 'Please sign', body: 'Hi {{submitter.name}}, {{submitter.link}}' },
			variables: { amount: '1200' },
		});
		expect(buildSubmissionSettings({})).toEqual({});
	});

	it('checks URLs, emails and dates', () => {
		expect(() => buildSubmissionSettings({ completedRedirectUrl: 'example.com' })).toThrow(
			/redirect URL/,
		);
		expect(() => buildSubmissionSettings({ replyTo: 'nope' })).toThrow(/reply-to/i);
		expect(() => buildSubmissionSettings({ expireAt: 'tomorrow' })).toThrow(/expire/);
	});
});

describe('buildFileDocuments', () => {
	it('sends each file as base64 with its name, and the fields JSON on the first one', () => {
		const fields = [
			{
				name: 'Signature',
				type: 'signature',
				role: 'First Party',
				areas: [{ x: 0.1, y: 0.8, w: 0.3, h: 0.05, page: 1 }],
			},
		];
		expect(
			buildFileDocuments(
				[
					{ name: 'contract.pdf', data: PDF },
					{ name: 'annex.pdf', data: PDF },
				],
				'pdf',
				JSON.stringify(fields),
			),
		).toEqual([
			{ name: 'contract', file: PDF.toString('base64'), fields },
			{ name: 'annex', file: PDF.toString('base64') },
		]);
		expect(buildFileDocuments([{ name: 'offer.docx', data: DOCX }], 'docx', '')).toEqual([
			{ name: 'offer', file: DOCX.toString('base64') },
		]);
	});

	it('refuses a file of the wrong type, and bad fields JSON', () => {
		expect(() => buildFileDocuments([{ name: 'a.pdf', data: DOCX }], 'pdf', '')).toThrow(
			/a\.pdf.*not a PDF/,
		);
		expect(() => buildFileDocuments([{ name: 'a.docx', data: PDF }], 'docx', '')).toThrow(
			/a\.docx.*not a DOCX/,
		);
		expect(() => buildFileDocuments([], 'pdf', '')).toThrow(/at least one file/);
		expect(() => buildFileDocuments([{ name: 'a.pdf', data: PDF }], 'pdf', '{"name":"x"}')).toThrow(
			/fields.*JSON array/,
		);
	});
});

describe('buildHtmlDocument', () => {
	it('builds an HTML document', () => {
		expect(
			buildHtmlDocument({
				html: '<p>Sign <signature-field name="Sig"></signature-field></p>',
				name: 'Offer',
				size: 'A4',
				htmlHeader: '',
				htmlFooter: '<p>1</p>',
			}),
		).toEqual({
			html: '<p>Sign <signature-field name="Sig"></signature-field></p>',
			name: 'Offer',
			size: 'A4',
			html_footer: '<p>1</p>',
		});
		expect(() => buildHtmlDocument({ html: ' ' })).toThrow(/HTML is required/);
	});
});

describe('errorMessage', () => {
	it("reads DocuSeal's error text", () => {
		expect(errorMessage({ error: 'Not authenticated' })).toBe('DocuSeal: Not authenticated');
		expect(errorMessage({ message: 'Template not found' })).toBe('DocuSeal: Template not found');
		expect(errorMessage({})).toBeUndefined();
		expect(errorMessage('<html>bad gateway</html>')).toBeUndefined();
	});
});

describe('webhook checks', () => {
	const secret = 'whsec_' + 'A'.repeat(32);
	const raw = Buffer.from('{"event_type":"form.completed","data":{"id":1}}');
	const now = 1_766_000_000;
	const sign = (ts: number, body = raw.toString(), key = secret) =>
		`${ts}.${createHmac('sha256', key).update(`${ts}.${body}`).digest('hex')}`;

	it('accepts a fresh signature of the raw body', () => {
		expect(signatureIsValid(raw, sign(now), secret, now)).toBe(true);
		expect(signatureIsValid(raw, sign(now - 299), secret, now)).toBe(true);
	});

	it('rejects old, future, wrong, missing or malformed signatures', () => {
		expect(signatureIsValid(raw, sign(now - 301), secret, now)).toBe(false);
		expect(signatureIsValid(raw, sign(now + 301), secret, now)).toBe(false);
		expect(signatureIsValid(raw, sign(now, 'other'), secret, now)).toBe(false);
		expect(signatureIsValid(raw, sign(now, undefined, 'whsec_other'), secret, now)).toBe(false);
		expect(signatureIsValid(raw, undefined, secret, now)).toBe(false);
		expect(signatureIsValid(raw, 'nonsense', secret, now)).toBe(false);
		expect(signatureIsValid(undefined, sign(now), secret, now)).toBe(false);
	});

	it('compares a custom header secret, ignoring header name case', () => {
		expect(headerSecretMatches({ 'x-my-secret': 'abc' }, 'X-My-Secret', 'abc')).toBe(true);
		expect(headerSecretMatches({ 'x-my-secret': 'abd' }, 'X-My-Secret', 'abc')).toBe(false);
		expect(headerSecretMatches({}, 'X-My-Secret', 'abc')).toBe(false);
	});
});

describe('ids and lists', () => {
	it('reads a positive id as a number', () => {
		expect(positiveId(' 42 ', 'template ID')).toBe(42);
		expect(() => positiveId('abc', 'template ID')).toThrow(
			/template ID must be a positive whole number/,
		);
	});

	it('splits comma lists and drops blanks', () => {
		expect(nameList(' a, b ,,c ', 'roles')).toEqual(['a', 'b', 'c']);
		expect(nameList(['x', ' y '], 'roles')).toEqual(['x', 'y']);
		expect(() => nameList(' , ', 'roles', true)).toThrow(/roles: add at least one/);
	});

	it('reads template ids and needs two to merge', () => {
		expect(idList('1001, 1002', 'template IDs')).toEqual([1001, 1002]);
		expect(() => idList('1001', 'template IDs')).toThrow(/at least two/);
		expect(() => idList('1, x', 'template IDs')).toThrow(/positive whole number/);
	});

	it('names a downloaded document as a PDF', () => {
		expect(documentFileName('Contract')).toBe('Contract.pdf');
		expect(documentFileName('report.pdf')).toBe('report.pdf');
		expect(documentFileName('')).toBe('document.pdf');
		expect(documentFileName('a/b:c')).toBe('a_b_c.pdf');
	});
});

describe('template settings', () => {
	it('maps the shared template options', () => {
		expect(
			buildTemplateSettings({
				name: ' NDA ',
				folderName: 'Legal',
				externalId: 'x-1',
				sharedLink: false,
			}),
		).toEqual({
			name: 'NDA',
			folder_name: 'Legal',
			external_id: 'x-1',
			shared_link: false,
		});
		expect(buildTemplateSettings({})).toEqual({});
	});

	it('updates a template, with roles as a list', () => {
		expect(buildTemplateUpdate({ name: 'New', roles: 'Client, Manager' })).toEqual({
			name: 'New',
			roles: ['Client', 'Manager'],
		});
		expect(() => buildTemplateUpdate({})).toThrow(/at least one field/);
	});
});

describe('submission and submitter updates', () => {
	it('updates a submission name and expiry', () => {
		expect(buildSubmissionUpdate({ name: 'Deal', expireAt: '2027-01-31T12:00:00' })).toEqual({
			name: 'Deal',
			expire_at: '2027-01-31T12:00:00',
		});
		expect(() => buildSubmissionUpdate({ expireAt: 'soon' })).toThrow(/not a date/);
		expect(() => buildSubmissionUpdate({})).toThrow(/at least one field/);
	});

	it('updates a submitter, checking email, phone and JSON', () => {
		expect(
			buildSubmitterUpdate({
				email: 'a@b.co',
				phone: '+21612345678',
				valuesJson: '{"First Name":"Joe"}',
				sendEmail: true,
				completed: true,
				messageSubject: 'Hi',
				messageBody: 'Sign {{submitter.link}}',
				completedRedirectUrl: 'https://example.com/done',
			}),
		).toEqual({
			email: 'a@b.co',
			phone: '+21612345678',
			values: { 'First Name': 'Joe' },
			send_email: true,
			completed: true,
			message: { subject: 'Hi', body: 'Sign {{submitter.link}}' },
			completed_redirect_url: 'https://example.com/done',
		});
		expect(() => buildSubmitterUpdate({ email: 'nope' })).toThrow(/valid email/);
		expect(() => buildSubmitterUpdate({ phone: '123' })).toThrow(/international format/);
		expect(() => buildSubmitterUpdate({})).toThrow(/at least one field/);
	});
});

describe('review fixes', () => {
	it('sends a submitter send_email only when set to yes or no, and completed only when on', () => {
		const [defaults] = buildSubmitters(
			{ submitter: [{ email: 'a@b.co', sendEmail: 'default', completed: false }] },
			false,
		);
		expect(defaults).toEqual({ email: 'a@b.co' });
		const [no, yes] = buildSubmitters(
			{
				submitter: [
					{ email: 'a@b.co', sendEmail: 'no' },
					{ email: 'c@d.co', sendEmail: 'yes', completed: true },
				],
			},
			false,
		);
		expect(no).toEqual({ email: 'a@b.co', send_email: false });
		expect(yes).toEqual({ email: 'c@d.co', send_email: true, completed: true });
	});

	it('accepts a PDF whose header comes after a few junk bytes', () => {
		const late = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf, 0x0a]), PDF]);
		expect(buildFileDocuments([{ name: 'a.pdf', data: late }], 'pdf', '')).toHaveLength(1);
		const tooLate = Buffer.concat([Buffer.alloc(1100, 0x20), PDF]);
		expect(() => buildFileDocuments([{ name: 'b.pdf', data: tooLate }], 'pdf', '')).toThrow(
			/not a PDF/,
		);
	});

	it('allows underscores in the custom header name', () => {
		expect(
			webhookCredentialProblem({ headerName: 'X_Shared_Key', headerSecret: 'v' }),
		).toBeUndefined();
	});

	it('ignores spaces around the stored header value', () => {
		expect(headerSecretMatches({ 'x-shared': 'open-sesame' }, 'X-Shared', ' open-sesame \n')).toBe(
			true,
		);
	});

	it('adds the workflow time zone to a date and time without one', () => {
		expect(withTimezone('2027-01-31T12:00:00', 'Africa/Tunis')).toBe('2027-01-31T12:00:00+01:00');
		expect(withTimezone('2027-07-01T09:30:00', 'America/New_York')).toBe(
			'2027-07-01T09:30:00-04:00',
		);
		expect(withTimezone('2027-01-31T12:00:00', 'UTC')).toBe('2027-01-31T12:00:00+00:00');
		expect(withTimezone('2027-01-31T12:00:00Z', 'Africa/Tunis')).toBe('2027-01-31T12:00:00Z');
		expect(withTimezone('2027-01-31T12:00:00.000+02:00', 'Africa/Tunis')).toBe(
			'2027-01-31T12:00:00.000+02:00',
		);
		expect(withTimezone('2027-01-31', 'Africa/Tunis')).toBe('2027-01-31T00:00:00+01:00');
	});
});
