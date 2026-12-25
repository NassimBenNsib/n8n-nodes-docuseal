# n8n-nodes-docuseal

![n8n-nodes-docuseal: DocuSeal e-signatures in your n8n workflows](https://raw.githubusercontent.com/NassimBenNsib/n8n-nodes-docuseal/main/assets/banner.png)

> **Unofficial: not affiliated with, endorsed by, or supported by DocuSeal.**
> The DocuSeal name and logo belong to their owner and are used here only to identify the service this node connects to.

An [n8n](https://n8n.io) community node for [DocuSeal](https://www.docuseal.com), the open-source document signing platform. Send templates, PDFs, Word files and HTML for signature, follow submissions and submitters, download signed PDFs, manage templates, and start workflows when a form is viewed, completed or declined.

- [Installation](#installation)
- [Credentials](#credentials)
- [Operations](#operations)
- [Trigger](#trigger)
- [Limitations](#limitations)
- [Development](#development)

## Installation

Requires **n8n 1.85 or newer** with community nodes enabled.

In n8n, go to **Settings → Community Nodes → Install** and enter `@nassimbennsib/n8n-nodes-docuseal`.
See the [n8n community nodes guide](https://docs.n8n.io/integrations/community-nodes/installation/) for details.

## Credentials

### DocuSeal API (for the DocuSeal node)

1. In DocuSeal, open the [API settings](https://console.docuseal.com/api) and copy your API key.
2. In n8n, create a **DocuSeal API** credential, pick the **Server** and paste the key.

| Server | API address |
|---|---|
| Global | `https://api.docuseal.com` |
| EU | `https://api.docuseal.eu` |
| Self-Hosted | your own, ending in `/api`, for example `https://sign.example.com/api` |

The key only works on the server of your account.

**Self-hosted, free open-source edition:** DocuSeal's open-source server has no API for creating submissions or templates from PDF, DOCX or HTML, nor for merging templates. Those operations need DocuSeal Cloud or a paid edition. Elsewhere they fail with *"DocuSeal: not found (404)"*. Everything else works.
 The connection test lists one template. A wrong key gets *"DocuSeal: Not authenticated"* (HTTP 401), and the node then reminds you to check the server.

### DocuSeal Webhook API (for the trigger)

Holds the webhook's **Signing Secret** (`whsec_…`) and, optionally, a **custom header** name and value. See [Trigger](#trigger).

## Operations

Errors show DocuSeal's own message, for example *"DocuSeal: Template not found"*. Input is checked before DocuSeal is called, so a typo fails fast with a message naming the submitter and field. With **Continue On Fail**, the item gets `error` instead.

### Submission → Create From Template

Sends one of your templates for signature. Returns one item per submitter, each with its `id`, `slug`, `status` and `embed_src` (the signing link).

- **Template ID** (from **Template → Get Many**).
- **Submitters:** one per role, with the **role name exactly as in the template**, and an email or a phone number (international format, like `+21612345678`). Optional: name, external ID, **Values (JSON)** to prefill fields by name (`{"First Name":"Joe"}`), **Metadata (JSON)**, **Send Email** for this submitter (*As the Submission* by default, or *Yes* / *No* to override it), and **Mark as Completed** to sign for them through the API.
- **Options:** send email or SMS, order (one after the other, or all at once), completed redirect URL, BCC for the signed documents, reply-to, expiry date (in the workflow's time zone, unless you give one), email subject and body (with DocuSeal variables like `{{submitter.link}}`), and **Variables (JSON)** for template variables.

### Submission → Create From PDF / DOCX / HTML

Sends documents that are not templates yet. Not available on the free open-source edition (see [Credentials](#credentials)), and DocuSeal may need a paid plan for these.

- **PDF / DOCX:** **Input Binary Fields** names one or more binary fields, separated by commas, for example `data, annex`. Each file becomes one document, named after the file. Place fields with `{{Field;role=First Party;type=signature}}` text tags in the document, or, for PDF, paste **Fields (JSON)** with their areas (used for the first document).
- **HTML:** the HTML, with tags such as `<signature-field name="Signature" role="First Party"></signature-field>`, and an optional header, footer and page size.
- **Submitters:** as above, but **Role** is optional.
- **Options:** the submission options above (Variables only for DOCX), plus name, **Merge Documents**, **Remove Text Tags** (PDF and DOCX) and **Flatten** (PDF).

### Submission → Create From Emails

Sends a template to a list of emails, one submission per email, for single-role templates.

### Submission → Get / Get Many / Update / Archive

**Get** returns a submission with its submitters, status and events. **Get Many** filters by template, status, search text, slug, folder or archived, and pages automatically. **Update** changes the name or expiry date. **Archive** archives it.

### Submission → Get Documents / Download Documents

**Get Documents** returns the links of the documents, signed once everyone has signed. **Download Documents** downloads them: one output item per document, with the PDF in a binary field. Turn on **Merge Into One PDF** to get a single file. The links are temporary, so download soon after getting them.

### Submitter → Get / Get Many / Update

**Update** changes a submitter's details, prefills values, sends the request again (**Send Email** or **Send SMS**), or signs for them (**Completed**).

### Template → Create From PDF / DOCX / HTML, Clone, Merge, Get, Get Many, Update, Archive

Create templates from files or HTML, clone one, merge several into a new one (with new role names), list them, rename them or change their folder, external ID or role names, and archive them. Creating templates from files or HTML, and merging, are not on the free open-source edition, and may need a paid plan.

## Trigger

**DocuSeal Trigger** starts a workflow on DocuSeal events: form viewed, started, completed or declined (by one submitter), submission created, completed (by everyone), expired or archived, and template created, updated or archived.

DocuSeal has no API to add webhooks, so you set it up once by hand:

1. Add a **DocuSeal Trigger** node and pick the events.
2. Copy its **Production URL**. DocuSeal Cloud only calls public **HTTPS** addresses.
3. In DocuSeal, open **Settings → Webhooks**, add the URL and tick the same events.
4. Copy that webhook's **signing secret** (`whsec_…`) into a **DocuSeal Webhook API** credential, and select it in the trigger.
5. Activate the workflow.

**Security.** DocuSeal signs every call with the `X-Docuseal-Signature` header: a timestamp and an HMAC-SHA256 of the body. The trigger refuses (401) a call whose signature is missing, does not match the secret, or is more than 5 minutes old. If you also add a secret header to the webhook in DocuSeal (**Add Secret**), put its name and value in the credential, and the trigger checks it too. A DocuSeal version that does not sign webhooks can use the custom header alone. With neither one set, every call is refused. Refused calls are logged in n8n with the reason.

The workflow gets DocuSeal's payload: `event_type`, `timestamp` and `data` (the submitter, submission or template, with values, documents and audit log as DocuSeal sends them).

| Situation | Response to DocuSeal | Workflow |
|---|---|---|
| Valid signature (and header), selected event | 200 | Runs |
| Event not selected, or not a DocuSeal event | 200 | Does not run |
| Missing, wrong or stale signature or header | 401 | Does not run |

DocuSeal retries a call that fails, for up to 48 hours (6 days for form completed). So while a workflow is inactive, or the secret is wrong, its events wait, and arrive once it is fixed.

## Limitations

- Supported: submissions (from template, PDF, DOCX, HTML and emails; get, list, update, archive, documents and download), submitters (get, list, update), templates (create from PDF, DOCX and HTML, clone, merge, get, list, update, archive) and the webhook trigger.
- Not supported yet: replacing a template's documents, per-submitter field settings and embedded signing forms.
- Built from DocuSeal's OpenAPI file, API docs and open-source server, and tested with unit tests. It has not been tested against the live DocuSeal API with a real key yet.

## Development

```bash
npm install
npm run dev     # starts n8n locally with this node loaded
npm test        # unit tests
npm run lint    # n8n community-node rules (strict)
npm run build
```

Releases are published from GitHub Actions with npm provenance (`.github/workflows/publish.yml`), as n8n requires for community nodes. One-time setup: add an npm Trusted Publisher for this repository, or an `NPM_TOKEN` secret. Then run `npm run release`.

## License

[MIT](LICENSE.md)
