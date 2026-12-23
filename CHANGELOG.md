# Changelog

## 0.1.0

- DocuSeal API credential: Global, EU or self-hosted server and API key, with a connection test.
- DocuSeal node: Submission → Create From Template, PDF, DOCX, HTML or Emails, Get, Get Many, Update, Archive, Get Documents and Download Documents; Submitter → Get, Get Many and Update; Template → Create From PDF, DOCX or HTML, Clone, Merge, Get, Get Many, Update and Archive.
- DocuSeal Trigger, set up in DocuSeal's webhook settings: checks the `X-Docuseal-Signature` HMAC with the webhook's signing secret (5-minute window) and an optional custom secret header, and filters events.
