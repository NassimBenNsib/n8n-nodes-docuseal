# Changelog

## Unreleased

- A submitter's Send Email now follows the submission by default (*As the Submission*, *Yes* or *No*). Before, every submitter was sent `send_email: true`, so turning Send Email off for the submission still emailed everyone.
- Expire At is sent with the workflow's time zone.
- A 404 page (for example from DocuSeal's open-source edition, which has no PDF, DOCX, HTML or merge endpoints) now says so.
- Options DocuSeal does not take are no longer offered: Fields (JSON) on DOCX submissions, Variables (JSON) on PDF and HTML submissions, and Remove Text Tags on DOCX templates.
- PDFs whose header follows a few bytes are accepted; header names may have underscores; the stored header value is trimmed; a short last page ends paging without one more call.

## 0.1.0

- DocuSeal API credential: Global, EU or self-hosted server and API key, with a connection test.
- DocuSeal node: Submission → Create From Template, PDF, DOCX, HTML or Emails, Get, Get Many, Update, Archive, Get Documents and Download Documents; Submitter → Get, Get Many and Update; Template → Create From PDF, DOCX or HTML, Clone, Merge, Get, Get Many, Update and Archive.
- DocuSeal Trigger, set up in DocuSeal's webhook settings: checks the `X-Docuseal-Signature` HMAC with the webhook's signing secret (5-minute window) and an optional custom secret header, and filters events.
