import {
	NodeApiError,
	type IDataObject,
	type IExecuteFunctions,
	type IHookFunctions,
	type IHttpRequestMethods,
	type IWebhookFunctions,
	type JsonObject,
} from 'n8n-workflow';
import {
	apiBaseUrl,
	CREDENTIAL_NAME,
	errorBody,
	errorMessage,
	errorStatus,
	PAGE_SIZE,
} from './GenericFunctions';

type Context = IExecuteFunctions | IWebhookFunctions | IHookFunctions;

/**
 * Calls DocuSeal with the credential's key. A refused request throws a
 * NodeApiError carrying DocuSeal's own message and the HTTP status as httpCode.
 */
export async function docuSealRequest(
	this: Context,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	qs?: IDataObject,
): Promise<unknown> {
	const credentials = await this.getCredentials(CREDENTIAL_NAME);
	const baseUrl = apiBaseUrl(credentials);
	try {
		return await this.helpers.httpRequestWithAuthentication.call(this, CREDENTIAL_NAME, {
			method,
			url: `${baseUrl}${path}`,
			body,
			qs,
			json: true,
		});
	} catch (error) {
		const response = errorBody(error);
		const message = errorMessage(response);
		if (message === undefined) throw new NodeApiError(this.getNode(), error as JsonObject);
		const status = errorStatus(error);
		// Built from DocuSeal's body: re-wrapping the caught NodeApiError would hand
		// back the original and drop this message.
		const apiError = new NodeApiError(
			this.getNode(),
			(typeof response === 'string' ? { error: response } : response) as JsonObject,
			{
				message,
				description:
					status === 401
						? 'Check the API key, and that the server (Global, EU or self-hosted) is the one of your account.'
						: undefined,
				httpCode: status === undefined ? undefined : String(status),
			},
		);
		// Without a description NodeApiError repeats DocuSeal's message there.
		if (status !== 401) apiError.description = null;
		throw apiError;
	}
}

/** Reads a list endpoint ({ data, pagination: { next } }) until it has `limit` entries (or all). */
export async function docuSealList(
	this: IExecuteFunctions,
	path: string,
	qs: IDataObject,
	options: { returnAll: boolean; limit: number },
): Promise<IDataObject[]> {
	const results: IDataObject[] = [];
	let after: unknown;
	for (;;) {
		const wanted = options.returnAll
			? PAGE_SIZE
			: Math.min(PAGE_SIZE, options.limit - results.length);
		const query: IDataObject = { ...qs, limit: wanted };
		if (after !== undefined) query.after = after;
		const response = (await docuSealRequest.call(
			this,
			'GET',
			path,
			undefined,
			query,
		)) as IDataObject;
		const page = Array.isArray(response?.data) ? (response.data as IDataObject[]) : [];
		results.push(...page);
		if (!options.returnAll && results.length >= options.limit)
			return results.slice(0, options.limit);
		const next = (response?.pagination as IDataObject | undefined)?.next;
		if (page.length === 0 || next === null || next === undefined || next === after) return results;
		after = next;
	}
}
