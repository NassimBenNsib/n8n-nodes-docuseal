import { createHmac, timingSafeEqual } from 'node:crypto';
import type { IDataObject } from 'n8n-workflow';

export const CREDENTIAL_NAME = 'docuSealApi';
export const US_URL = 'https://api.docuseal.com';
export const EU_URL = 'https://api.docuseal.eu';
/** DocuSeal returns at most this many entries per list call. */
export const PAGE_SIZE = 100;
/** DocuSeal signs `timestamp.body`; older or newer signatures are refused, as DocuSeal's own check does. */
export const SIGNATURE_TOLERANCE_SECONDS = 300;
export const WEBHOOK_EVENTS = [
	'form.viewed',
	'form.started',
	'form.completed',
	'form.declined',
	'submission.created',
	'submission.completed',
	'submission.expired',
	'submission.archived',
	'template.created',
	'template.updated',
	'template.archived',
] as const;

export type SubmitterInput = {
	role?: string;
	email?: string;
	name?: string;
	phone?: string;
	externalId?: string;
	valuesJson?: string;
	metadataJson?: string;
	/** 'default' leaves it to the submission's Send Email. */
	sendEmail?: boolean | 'default' | 'yes' | 'no';
	completed?: boolean;
};

export type SubmissionOptions = {
	sendEmail?: boolean;
	sendSms?: boolean;
	order?: string;
	completedRedirectUrl?: string;
	bccCompleted?: string;
	replyTo?: string;
	expireAt?: string;
	messageSubject?: string;
	messageBody?: string;
	variablesJson?: string;
};

function fail(message: string): never {
	throw new Error(`DocuSeal: ${message}`);
}

function text(value: unknown): string {
	return String(value ?? '').trim();
}

function isObject(value: unknown): value is IDataObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const URL_PATTERN = /^https?:\/\/\S+$/i;

function email(value: unknown, label: string): string {
	const trimmed = text(value);
	if (!EMAIL.test(trimmed)) fail(`${label} "${trimmed}" is not a valid email address`);
	return trimmed;
}

/** The API address for the credential's server, without a trailing slash. */
export function apiBaseUrl(credentials: IDataObject): string {
	if (credentials.server === 'eu') return EU_URL;
	if (credentials.server !== 'selfHosted') return US_URL;
	const url = text(credentials.baseUrl).replace(/\/+$/, '');
	if (!/^https?:\/\/[^\s/]+/i.test(url))
		fail('the self-hosted API URL must start with http:// or https://');
	return url;
}

/** A DocuSeal ID, which is a positive whole number. */
export function positiveId(id: unknown, label: string): number {
	const value = text(id);
	if (!/^[1-9]\d*$/.test(value)) fail(`${label} must be a positive whole number`);
	return Number(value);
}

/** `prefix/id` for a DocuSeal ID. */
export function idPath(prefix: string, id: unknown, label: string): string {
	return `${prefix}/${positiveId(id, label)}`;
}

/** A comma-separated list (or an array from an expression), trimmed, blanks dropped. */
export function nameList(value: unknown, label: string, required = false): string[] {
	const parts = (Array.isArray(value) ? value : String(value ?? '').split(','))
		.map(text)
		.filter((part) => part !== '');
	if (required && parts.length === 0) fail(`${label}: add at least one`);
	return parts;
}

/** Template IDs to merge: at least two. */
export function idList(value: unknown, label: string): number[] {
	const ids = nameList(value, label).map((id) => positiveId(id, `each of the ${label}`));
	if (ids.length < 2) fail(`${label}: give at least two`);
	return ids;
}

/** A safe `.pdf` file name for a downloaded document. */
export function documentFileName(name: unknown): string {
	const base = text(name).replace(/[\\/:*?"<>|]/g, '_') || 'document';
	return /\.pdf$/i.test(base) ? base : `${base}.pdf`;
}

function phone(value: unknown, label: string): string {
	const trimmed = text(value);
	if (!/^\+?[1-9]\d{6,14}$/.test(trimmed))
		fail(`${label}: phone "${trimmed}" must be in international format, like +21612345678`);
	return trimmed;
}

function url(value: unknown, label: string): string {
	const trimmed = text(value);
	if (!URL_PATTERN.test(trimmed)) fail(`${label} must start with http:// or https://`);
	return trimmed;
}

function dateTime(value: unknown, timezone?: string): string {
	const trimmed = text(value);
	if (Number.isNaN(Date.parse(trimmed))) fail(`expire at "${trimmed}" is not a date and time`);
	return timezone ? withTimezone(trimmed, timezone) : trimmed;
}

function offsetMinutes(at: number, timezone: string): number {
	const name =
		new Intl.DateTimeFormat('en-US', { timeZone: timezone, timeZoneName: 'longOffset' })
			.formatToParts(at)
			.find((part) => part.type === 'timeZoneName')?.value ?? 'GMT';
	const match = /GMT([+-])(\d{2}):?(\d{2})/.exec(name);
	return match ? (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) : 0;
}

/**
 * n8n date and time fields carry no time zone, and DocuSeal would read them in its
 * own (usually UTC). This adds the offset of `timezone` at that moment; a value that
 * already has a zone is kept as it is.
 */
export function withTimezone(value: string, timezone: string): string {
	if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return value;
	const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?)?$/.exec(
		value,
	);
	if (!match) return value;
	const [, y, mo, d, h = '00', mi = '00', s = '00', fraction = ''] = match;
	const local = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
	let offset: number;
	try {
		offset = offsetMinutes(local - offsetMinutes(local, timezone) * 60_000, timezone);
	} catch {
		return value; // an unknown time zone: leave the value to DocuSeal
	}
	const size = Math.abs(offset);
	const zone = `${offset < 0 ? '-' : '+'}${String(Math.floor(size / 60)).padStart(2, '0')}:${String(size % 60).padStart(2, '0')}`;
	return `${y}-${mo}-${d}T${h}:${mi}:${s}${fraction}${zone}`;
}

function nothingToUpdate(body: IDataObject): IDataObject {
	if (Object.keys(body).length === 0) fail('add at least one field to update');
	return body;
}

/** A JSON object typed in a field (or already an object from an expression). */
export function jsonObject(value: unknown, label: string): IDataObject | undefined {
	if (isObject(value)) return value;
	const raw = text(value);
	if (raw === '') return undefined;
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return fail(`${label} is not valid JSON`);
	}
	if (!isObject(parsed)) fail(`${label} must be a JSON object, like {"Name":"Joe"}`);
	return parsed as IDataObject;
}

function jsonArray(value: unknown, label: string): IDataObject[] | undefined {
	if (Array.isArray(value)) return value as IDataObject[];
	const raw = text(value);
	if (raw === '') return undefined;
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return fail(`${label} is not valid JSON`);
	}
	if (!Array.isArray(parsed) || !parsed.every(isObject))
		fail(`${label} must be a JSON array of objects`);
	return parsed as IDataObject[];
}

/** Submitters of a submission; each needs an email or a phone number (E.164). */
export function buildSubmitters(
	input: { submitter?: SubmitterInput[] } | undefined,
	needsRole: boolean,
): IDataObject[] {
	const list = input?.submitter ?? [];
	if (list.length === 0) fail('add at least one submitter');
	return list.map((raw, index) => {
		const label = `submitter ${index + 1}`;
		const submitter: IDataObject = {};
		const role = text(raw.role);
		if (needsRole && role === '') fail(`${label}: role is required`);
		if (role !== '') submitter.role = role;
		if (text(raw.email) !== '') submitter.email = email(raw.email, `${label}: email`);
		if (text(raw.name) !== '') submitter.name = text(raw.name);
		if (text(raw.phone) !== '') submitter.phone = phone(raw.phone, label);
		if (submitter.email === undefined && submitter.phone === undefined)
			fail(`${label}: give an email or phone number`);
		if (text(raw.externalId) !== '') submitter.external_id = text(raw.externalId);
		const values = jsonObject(raw.valuesJson, `${label}: values`);
		if (values) submitter.values = values;
		const metadata = jsonObject(raw.metadataJson, `${label}: metadata`);
		if (metadata) submitter.metadata = metadata;
		// n8n fills every default of a submitter, so only a real choice is sent: a
		// submitter's send_email would otherwise override the submission's.
		if (raw.sendEmail === true || raw.sendEmail === 'yes') submitter.send_email = true;
		if (raw.sendEmail === false || raw.sendEmail === 'no') submitter.send_email = false;
		if (raw.completed === true) submitter.completed = true;
		return submitter;
	});
}

/** Submission-level settings shared by every way of creating a submission. */
export function buildSubmissionSettings(
	options: SubmissionOptions,
	timezone?: string,
): IDataObject {
	const body: IDataObject = {};
	if (typeof options.sendEmail === 'boolean') body.send_email = options.sendEmail;
	if (typeof options.sendSms === 'boolean') body.send_sms = options.sendSms;
	if (text(options.order) !== '') body.order = text(options.order);
	if (text(options.completedRedirectUrl) !== '')
		body.completed_redirect_url = url(options.completedRedirectUrl, 'completed redirect URL');
	if (text(options.bccCompleted) !== '')
		body.bcc_completed = email(options.bccCompleted, 'BCC completed');
	if (text(options.replyTo) !== '') body.reply_to = email(options.replyTo, 'reply-to');
	if (text(options.expireAt) !== '') body.expire_at = dateTime(options.expireAt, timezone);
	const message: IDataObject = {};
	if (text(options.messageSubject) !== '') message.subject = text(options.messageSubject);
	if (text(options.messageBody) !== '') message.body = String(options.messageBody);
	if (Object.keys(message).length > 0) body.message = message;
	const variables = jsonObject(options.variablesJson, 'variables');
	if (variables) body.variables = variables;
	return body;
}

/** Options shared by the template endpoints (create, clone, merge, update). */
export function buildTemplateSettings(options: IDataObject): IDataObject {
	const body: IDataObject = {};
	if (text(options.name) !== '') body.name = text(options.name);
	if (text(options.folderName) !== '') body.folder_name = text(options.folderName);
	if (text(options.externalId) !== '') body.external_id = text(options.externalId);
	if (typeof options.sharedLink === 'boolean') body.shared_link = options.sharedLink;
	return body;
}

/** PUT /templates/{id}: name, folder, external ID and role names. */
export function buildTemplateUpdate(fields: IDataObject): IDataObject {
	const body = buildTemplateSettings(fields);
	const roles = nameList(fields.roles, 'roles');
	if (roles.length > 0) body.roles = roles;
	return nothingToUpdate(body);
}

/** PUT /submissions/{id}: name and expiry. */
export function buildSubmissionUpdate(fields: IDataObject, timezone?: string): IDataObject {
	const body: IDataObject = {};
	if (text(fields.name) !== '') body.name = text(fields.name);
	if (text(fields.expireAt) !== '') body.expire_at = dateTime(fields.expireAt, timezone);
	return nothingToUpdate(body);
}

/** PUT /submitters/{id}: details, prefilled values, resend and sign. */
export function buildSubmitterUpdate(fields: IDataObject): IDataObject {
	const body: IDataObject = {};
	if (text(fields.name) !== '') body.name = text(fields.name);
	if (text(fields.email) !== '') body.email = email(fields.email, 'email');
	if (text(fields.phone) !== '') body.phone = phone(fields.phone, 'submitter');
	if (text(fields.externalId) !== '') body.external_id = text(fields.externalId);
	const values = jsonObject(fields.valuesJson, 'values');
	if (values) body.values = values;
	const metadata = jsonObject(fields.metadataJson, 'metadata');
	if (metadata) body.metadata = metadata;
	for (const [key, name] of [
		['sendEmail', 'send_email'],
		['sendSms', 'send_sms'],
		['completed', 'completed'],
	] as const) {
		if (typeof fields[key] === 'boolean') body[name] = fields[key];
	}
	if (text(fields.replyTo) !== '') body.reply_to = email(fields.replyTo, 'reply-to');
	if (text(fields.completedRedirectUrl) !== '')
		body.completed_redirect_url = url(fields.completedRedirectUrl, 'completed redirect URL');
	const message: IDataObject = {};
	if (text(fields.messageSubject) !== '') message.subject = text(fields.messageSubject);
	if (text(fields.messageBody) !== '') message.body = String(fields.messageBody);
	if (Object.keys(message).length > 0) body.message = message;
	return nothingToUpdate(body);
}

function baseName(fileName: string): string {
	return fileName.replace(/\.[^.]+$/, '') || fileName || 'document';
}

/** Documents for the PDF and DOCX endpoints: base64 files, fields JSON on the first one. */
export function buildFileDocuments(
	files: Array<{ name: string; data: Buffer }>,
	kind: 'pdf' | 'docx',
	fieldsJson: unknown,
): IDataObject[] {
	if (files.length === 0) fail('add at least one file');
	const fields = jsonArray(fieldsJson, 'fields');
	return files.map((file, index) => {
		// A PDF header may follow a few junk bytes, within the first 1024.
		if (kind === 'pdf' && !file.data.subarray(0, 1024).includes('%PDF-'))
			fail(`"${file.name}" is not a PDF`);
		if (kind === 'docx' && file.data.subarray(0, 2).toString('latin1') !== 'PK')
			fail(`"${file.name}" is not a DOCX file`);
		const document: IDataObject = { name: baseName(file.name), file: file.data.toString('base64') };
		if (index === 0 && fields) document.fields = fields;
		return document;
	});
}

/** One document for the HTML endpoints. */
export function buildHtmlDocument(input: {
	html?: unknown;
	name?: unknown;
	size?: unknown;
	htmlHeader?: unknown;
	htmlFooter?: unknown;
}): IDataObject {
	const html = String(input.html ?? '');
	if (html.trim() === '') fail('HTML is required');
	const document: IDataObject = { html };
	if (text(input.name) !== '') document.name = text(input.name);
	if (text(input.size) !== '') document.size = text(input.size);
	if (text(input.htmlHeader) !== '') document.html_header = String(input.htmlHeader);
	if (text(input.htmlFooter) !== '') document.html_footer = String(input.htmlFooter);
	return document;
}

/** DocuSeal's error text from an error body ({ error } or { message }). */
export function errorMessage(body: unknown): string | undefined {
	if (typeof body === 'string') {
		const trimmed = body.trim();
		if (trimmed === '' || trimmed.startsWith('<')) return undefined;
		try {
			return errorMessage(JSON.parse(trimmed));
		} catch {
			return trimmed.length <= 300 ? `DocuSeal: ${trimmed}` : undefined;
		}
	}
	if (!isObject(body)) return undefined;
	const message = text(body.error) || text(body.message);
	return message === '' ? undefined : `DocuSeal: ${message}`;
}

type ErrorLike = {
	response?: { data?: unknown; status?: unknown };
	error?: unknown;
	cause?: unknown;
	httpCode?: unknown;
};

/** The body carried by an error thrown from an n8n HTTP helper, if any. */
export function errorBody(error: unknown): unknown {
	let current: unknown = error;
	for (let depth = 0; depth < 4 && typeof current === 'object' && current !== null; depth++) {
		const candidate = current as ErrorLike;
		if (candidate.response?.data !== undefined) return candidate.response.data;
		if (candidate.error !== undefined && errorMessage(candidate.error) !== undefined)
			return candidate.error;
		current = candidate.cause;
	}
	return undefined;
}

/** The HTTP status of an error thrown from an n8n HTTP helper, if any. */
export function errorStatus(error: unknown): number | undefined {
	let current: unknown = error;
	for (let depth = 0; depth < 4 && typeof current === 'object' && current !== null; depth++) {
		const candidate = current as ErrorLike;
		const status = Number(candidate.httpCode ?? candidate.response?.status);
		if (Number.isInteger(status) && status > 0) return status;
		current = candidate.cause;
	}
	return undefined;
}

/**
 * Checks `X-Docuseal-Signature: <unix time>.<hex HMAC-SHA256 of "<unix time>.<raw body>">`
 * made with the webhook's signing secret, within 5 minutes of `now`.
 */
export function signatureIsValid(
	raw: Buffer | undefined,
	header: unknown,
	secret: string,
	now = Math.floor(Date.now() / 1000),
): boolean {
	const value = text(Array.isArray(header) ? header[0] : header);
	const match = /^(\d{1,12})\.([0-9a-f]{64})$/i.exec(value);
	if (!raw || secret === '' || !match) return false;
	const timestamp = Number(match[1]);
	if (Math.abs(now - timestamp) > SIGNATURE_TOLERANCE_SECONDS) return false;
	const expected = createHmac('sha256', secret).update(`${match[1]}.`).update(raw).digest();
	return timingSafeEqual(expected, Buffer.from(match[2], 'hex'));
}

/** Constant-time check of a custom secret header (header names are case-insensitive). */
export function headerSecretMatches(
	headers: IDataObject | undefined,
	name: string,
	expected: string,
): boolean {
	const key = name.trim().toLowerCase();
	const raw = headers?.[key];
	const received = text(Array.isArray(raw) ? raw[0] : raw);
	if (key === '' || expected === '' || received === '') return false;
	const a = Buffer.from(received);
	const b = Buffer.from(expected.trim());
	return a.length === b.length && timingSafeEqual(a, b);
}

/** Why a webhook credential cannot work, or undefined when it can. */
export function webhookCredentialProblem(data: IDataObject): string | undefined {
	const secret = text(data.signingSecret);
	const headerName = text(data.headerName);
	if (secret === '' && headerName === '')
		return 'Set the signing secret, or a custom header, so calls can be checked';
	if (secret !== '' && !/^whsec_[A-Za-z0-9+/]{32}$/.test(secret)) {
		return 'The signing secret should look like whsec_ followed by 32 characters: copy it from the webhook in DocuSeal, Settings → Webhooks';
	}
	if (headerName !== '' && !/^[\w-]+$/.test(headerName))
		return 'The custom header name can only have letters, digits, dashes and underscores';
	if (headerName !== '' && text(data.headerSecret) === '')
		return 'Give the value of the custom header';
	return undefined;
}
