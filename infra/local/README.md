# Local staging at $0 in service fees

Run `infra/local/verify.sh` at the repository root. It uses the project’s existing Node dependencies and the local PostgreSQL, Temporal and S3-compatible test images. Services bind to loopback on temporary ports and the runner removes its own containers and fixture data when finished.

The run verifies OIDC with a signed local test issuer, PostgreSQL tenant isolation, Temporal dispatch and replay, and S3 upload, checksum readback and tenant-authorized download. A live smoke test uses the existing local Gemma model and the public World Bank Indicators API. It stops publication at independent review. A separate controlled reviewer exercises the PDF publication path. Brave and Tavily checks use fixtures. These checks leave the hosted Cognito, AWS S3, live Brave, live Tavily and Anthropic credentials outside the run.

The runner expects these cached Docker images: `postgres:17-alpine`, `temporalio/temporal:1.5.1`, and `localstack/localstack:3.8.1`. To run only the fixture suite without contacting the public data endpoint or Ollama, set `RUN_LIVE_RESEARCH=false`.

Cloud Terraform apply and hosted verification are disabled under the current $0 budget. The cloud configuration remains available if the budget changes. AWS meters S3 storage and requests, and the AWS Free account plan for eligible new accounts is time- and credit-limited. [AWS S3 Pricing](https://aws.amazon.com/s3/pricing/) · [AWS Free Tier](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier.html)

## Open the local workspace

With the cached Docker images and Ollama models `gemma3:4b` and `qwen3:4b` available, run `infra/local/start.sh`. It starts a loopback workspace at [http://localhost:5185/w](http://localhost:5185/w). The login creates a synthetic local identity. Each workspace receives ten local research credits that control job submissions and have no billing value.

Create a workspace and business profile, choose **Use India example**, and start research. Temporal runs the World Bank connector, Gemma drafts and Qwen independently reviews the exact candidate. Approved versions support linked source excerpts and a PDF download through the S3 emulator. The current live source covers national population and GDP for India. Unmatched questions retain explicit evidence gaps. Regulated requests remain behind the human review gate.

Store a Tavily Free plan key in `~/.config/insightforge/tavily-key` with owner-only permissions and keep pay-as-you-go off. In **New research**, leave **Search and verify publisher pages** selected and review the public terms shown in the form. **Start research** runs up to two basic searches, then checks up to five publisher pages. If that yields no verified text, one follow-up search on discovered retailer domains can check their catalogues. Product listings, catalogues and store locators need matching text before the worker can cite them. It stores short passages and sends the report to independent review. **Find public sources** is available for an interactive search before starting a job.

Competitor-price jobs can use their third basic search to find local store pages on the discovered retailers’ domains. For the approved Monrow and Birkenstock India storefronts, the worker checks a discovered product page’s structured INR offer after confirming the publisher’s robots rules allow the read. The report cites the product price and the store listing separately. Online offers can change, and branch stock and branch prices require separate evidence.

Approved reports now include an industry and launch plan even when no custom questions were submitted. The sector prompts cover footwear, food, software and a general business path. In the local workspace applicable Indian resource pages are checked before they are cited. The plan separates pricing benchmarks, evidence gaps and testable actions, and includes stages from idea through first paid fulfilment and repeat operations.

Decision answers and contact leads are part of that default format. The worker uses the approved public search terms and geography to search for up to two kinds of providers. It checks up to five sites per search for published capabilities, geographic coverage and a public business enquiry channel. It cites the publisher page and includes a suggested brief. A firm may serve an area from another city, so service coverage does not establish an office location. The verified provider registry can also supply supplemental leads where applicable. Fees, project fit and availability require direct confirmation. Searches use Tavily's basic tier and stop on rate limits or a plan denial.

Independent review audits the factual observations, answers, provider claims and cited comparisons. When the reviewer flags a specific source or question, the worker can rebuild the draft once using the retained evidence and preserve unsupported questions as explicit gaps. The rebuilt draft must pass independent review before publication. If PDF generation or storage fails after publication, the reviewed web report remains available.

When a run has verified findings and open questions, the job shows **Partial report ready** after independent review. The web report and PDF include **Evidence gaps and next steps**, with practical checks for missing prices, demand or unanswered questions. A run with zero usable evidence still stops before publication.

The optional **Email me the PDF** field sends the approved PDF as an attachment through the configured SMTP account. Configure the sender in `backend/.env` using the `SMTP_*` settings in `backend/.env.example`. The worker reads the stored PDF, verifies its digest and records one delivery attempt for the report. The recipient address stays out of search and report content. If delivery fails, the PDF remains available in the workspace.

The research form previews up to two additional Tavily searches for custom questions. A question-specific search keeps its source passages tied to that question. The viewer labels sourced answers, suggested actions for practical entry questions, and evidence gaps. Review the public terms before submitting and turn off question searches when those terms should stay private.

The demo uses disposable containers and a synthetic local issuer. Stop it with Ctrl-C. The runner removes its own demo data and leaves other Docker projects and the original prototype alone.
