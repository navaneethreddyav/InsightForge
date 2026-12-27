# Commercial strategy and unit economics

Start with owner-led service and consumer businesses making documented market-entry and pricing decisions, then consultants and small internal strategy teams. Acquisition channels to test are trusted founder networks, local accelerator partners and consultant referrals. Offer a sample report and one verified trial run in an eligible market. Collect time saved, useful recommendation rate, first-report conversion, repeat use, monitoring demand and paid support load by cohort.

## Product packaging hypotheses

| Plan | Test price/month | Included usage and service |
|---|---:|---|
| Trial | $0 for one standard research credit | Verified account, one concurrent job, basic report and evidence, no automatic paid renewal |
| Individual | $19 | 3 standard credits and one workspace seat; basic usage history |
| Startup | $59 | 12 credits, 3 seats, add-on monitors when enabled |
| Business | $149 | 30 credits, 10 seats, managed monitoring pilot and priority support |
| Enterprise | Quote | Private terms for region, rate limits, SSO, audit, licensed datasets, support commitments and research review |
| Add-ons | $7 standard credit; $15–30 monitoring bundle to test | Deep research 3 credits; scenario section reruns use disclosed credits; monitoring measures check volume and source costs |
| Premium/custom reports | Per scoped quote | Research corpus, rights, delivery time and human review included in negotiated engagement |

Prices are hypotheses in USD, exclusive of tax. Local INR prices and recurring mandates require separate validation. Razorpay hosted checkout/subscriptions is the India candidate. Evaluate Stripe onboarding/availability and tax treatment with finance. No guarantees for unlimited research. Show reservation before submit; settle on recorded outcome; release unspent amounts on cancellation or platform failure; refund eligible unusable runs with a bounded trial anti-abuse policy. Reconcile provider events with ledger and display pending entitlements. [Razorpay pricing](https://razorpay.com/pricing/) · [Stripe India pricing](https://stripe.com/in/pricing).

## Per standard approved report

Base scenario at 300 approved reports per month, USD, mature pilot support estimate. Model example uses 80k input/16k output Terra and 20k input/4k output Sonnet. Calculations exclude tax and promotions, use full search sticker prices, and amortise costs across approved reports. Retry allowance is separate. Deep budgets are distinct. Provider references in [models](04-AGENT-AND-SUBAGENT-ARCHITECTURE.md), [connectors](05-RESEARCH-AND-CONNECTOR-ARCHITECTURE.md) and [delivery](02-COMPLETE-PRD.md).

| Cost | Assumption | USD/report |
|---|---|---:|
| Model | 0.080 × $1 + 0.016 × $5 + 0.020 × $2 + 0.004 × $10 | 0.240 |
| Search | 20 Brave × $0.005 and 4 Tavily × $0.008 at one credit each | 0.132 |
| Extraction | 30 × $0.0025 effective blended variable planning cost | 0.075 |
| Storage/data transfer | 20 MB effective durable footprint plus reads/egress allowance | 0.020 |
| Email | One notification using $20/50k Pro at full utilization, rounded planning cost | 0.001 |
| Variable retry allowance | 25% × $0.468 variable workload | 0.117 |
| Hosting allocation | $300/month ÷ 300 | 1.000 |
| Support | 3 effective minutes/report × $24/hour | 1.200 |
| **Total before payment fees** | | **2.785** |

At 100 monthly reports fixed allocation rises to $3, total $4.785/report; at 1,000 and the same $300 envelope, total $2.085 before scale-driven cost increase. Effective extraction varies with retries, minimum commitments and permitted paths. If Resend Pro is needed at 300 sends, add ~$0.066/report over the variable estimate unless included in fixed overhead. Stress-test retry cost at 1.5× its allowance and support at 2× base. This adds about $1.26 per approved report before any additional conversion losses. Three-credit deep reports at 3× provider consumption and 2× support cost are approximately $5.16 including $1 shared hosting, before premium data and human review.

At full Startup use gross revenue per research credit is $4.92. With illustrative payment overhead of 3% + $0.30 per invoice, net is $4.74/credit, leaving ~$1.96 contribution (~41% of net) in base scenario and a small loss at 100 runs/month. At 60% utilization, net revenue per used credit is $7.91 and contribution ~$5.12 (~65%). Set pricing against observed utilization and contribution. Track reserve/actual variance, paid provider minimums, spend concentration, late subscriptions and human escalations. Enterprise quotes separately cover licensed data, region restrictions and service labor.

| Risk | Measurement and response |
|---|---|
| Low local source quality | Benchmark adequate-evidence rate for each supported city/use case; scope the pilot to validated topics |
| High retries and provider spend | Cost ledger by route, per-job caps and monthly alerts; revise depth and credits from measured usage |
| Trial abuse | Verified accounts, one trial per eligible organisation, limits by account and risk, queue fairness |
| Mispriced monitoring | Quote on entity count, scan cadence and billable data operations, cap events and consolidate digests |
| Support and trust | Measure escalation time and evidence correction rate, price analyst support separately |
| Weak renewal | Interview cohorts for recurring value and verify decision or outcome tracking usage |

Commercial launch gate: 100 representative runs, stable cost distribution, zero severe billing inconsistencies, tested tax/invoice flow, and evidence of willingness to pay in at least two initial customer cohorts. See [release phases](12-PHASED-IMPLEMENTATION-ROADMAP.md).
