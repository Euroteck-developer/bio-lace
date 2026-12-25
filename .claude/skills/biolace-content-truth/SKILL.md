---
name: biolace-content-truth
description: Source of truth for every fact, number, name and address on the Bio-Lace website. Use BEFORE writing or editing any copy in index.html (headlines, stage text, stats, installation figures, case study, contact, footer) or when the user asks to add a claim, statistic, testimonial or logo.
---

# Bio-Lace content truth

Every factual statement on the site must trace to **https://bio-lace.com** (client's own site).
Last verified against the live page: 2026-12-23.

## Rules
1. **No invented facts.** No new numbers, clients, certifications, testimonials, logos or partner names.
   If the user wants a claim that is not below, ask them for the source first.
2. **Quote, don't improve.** Keep the client's figures and spellings (e.g. "Khanmet", "TO-509301"),
   even where they look like typos — flag them to the user instead of silently correcting.
3. **Qualify performance.** Every BOD/SS figure keeps the footnote:
   "Figures as stated by Biolace Technologies. Performance depends on water quality, hydraulic conditions,
   the selected media, the installation design and ongoing maintenance."
4. **Deliberately omitted:** "Zero CAPEX & OPEX costs." (unsubstantiated) — do not reintroduce without the user's sign-off.

## Allowed facts (exact source wording in quotes)
| Topic | Source wording |
|---|---|
| Phone / WhatsApp | "+91 8977350136" (display as +91&nbsp;89773&nbsp;50136, `tel:+918977350136`) |
| Email | "info@bio-lace.com" |
| Registered office | "1805 Pegasus, 18th Floor B Block, Meenakshi Skylounge, Hitex, Khanmet, Kondapur, Ranga Reddy, Telangana, 500084" |
| Factory | "G29 & 030 GIP, Jadcherla, Polepally, Mahbubnagar (Dist), TO-509301, India." |
| LinkedIn | https://www.linkedin.com/company/bio-lace |
| Company | BIOLACE TECHNOLOGIES PRIVATE LIMITED; tagline "Turning Drains into Rivers™"; brand "BIO-LACE®" |
| Hero claim | "Up to 90% BOD Removal · 3D Braided Matrix" |
| BOD | "BOD Removal Up To 60~90%" |
| SS | "SS Removal Up To 80%" |
| Reference plant | "1 MLD Fathenagar Plant"; case study title "1 MLD Plant, Fathenagar, Hyderabad." |
| Lifespan | "Lifespan of 15+ years." (site says "Biolace states a lifespan of 15+ years") |
| Flat type | "Appropriate for shallow water such as canals flowing into rivers." — "BOD Removal 30~50%", "SS Removal 50%" |
| Vertical type | "Deeper river channels" — "BOD 30~50%" (no SS figure published) |
| Aeration type | "Contact oxidation + N₂" — "BOD 60~90%" (no SS figure published) |
| Applications | "Nalla Treatment", "Drain Remediation", "Lake Rejuvenation", "Pond Restoration", "River Rejuvenation" |
| Stages | "Microorganisms Attach", "Biofilm Develops", "Pollutants Break Down" — stage 3 claims "reductions in BOD and biodegradable COD" |
| Structure | "3 dimensional lace-like matrix, rope-like structure formed by braiding fine polymer fibers" |

## Images
Client images are hot-linked from `https://bio-lace.com/assets/images/*.webp` (all verified 200). Keep the
`onerror` placeholder fallback on each `<img>`. Never substitute stock photos presented as real installations.

## When copy changes
Re-check the live site (web fetch) if more than ~3 months have passed since the date above, update this
table, then run `npx html-validate index.html`.
