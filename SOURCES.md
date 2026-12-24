# Sources

All sources are public. Each entry gives how it was used and its terms. Everything was accessed in December 2026.

## Rules and parameters

| Source | Used for | Terms |
| --- | --- | --- |
| [policyengine-us](https://github.com/PolicyEngine/policyengine-us), commit `616b95b01cfa824509b70574f165a1e113f53b91` (v2.243.2) | <ul><li>Formulas ported to Swift</li><li>Parameters exported to `policyengine-parameters.json` and `aca-geography.json`</li><li>Golden test households computed by running it</li><li>Test cases from its test YAML</li></ul> | AGPL-3.0. Copyright PolicyEngine. Notices kept in each ported file and in the bundle's `meta`. |
| [policyengine-us on PyPI](https://pypi.org/project/policyengine-us/) | Checked the newest release (2.239.25). Not used, because the newer git commit was needed (DECISIONS.md D2). | AGPL-3.0 |
| [PolicyEngine Core](https://github.com/PolicyEngine/policyengine-core) | Installed as a dependency of the reference tool, to run the model | AGPL-3.0 |

PolicyEngine's parameters cite their own legal sources (CFR, USC, state manuals, IRS revenue procedures). Each parameter's `metadata.reference` is in the upstream YAML.

## PolicyEngine API

| Source | Used for | Terms |
| --- | --- | --- |
| [PolicyEngine API terms](https://policyengine.org/us/api/terms) | Research (RESEARCH.md §4) | Read only |
| `https://api.policyengine.org/us/calculate`, `https://household.api.policyengine.org/us/calculate` | One unauthenticated request each, to see the status (403 and 401). No household data sent. | — |
| [policyengine-household-api](https://github.com/PolicyEngine/policyengine-household-api) | Read for the request format and self-hosting | AGPL-3.0 |

## Other screeners (research only; no code or data copied)

| Source | Terms |
| --- | --- |
| [MyFriendBen](https://github.com/MyFriendBen): benefits-api, benefits-calculator | MPL-2.0 |
| MyFriendBen: mfb-translations | MIT |
| [USA.gov benefit finder](https://www.usa.gov/benefit-finder) | Public US government site |
| [Atlanta Fed CLIFF tools](https://www.atlantafed.org/research-and-data/data/cliff-tool); [Policy Rules Database](https://github.com/Research-Division/policy-rules-database) | Reported as GPL-3.0; not checked in the repository itself |
| [mRelief](https://www.mrelief.com) | Website |
| [SNAP Screener](https://www.snapscreener.com/about) | Website |
| Aspen Institute, [Bridging the Information Gap: How Organizations Can Assess and Use Benefits Screeners](https://www.aspeninstitute.org/publications/assessing-benefits-screeners/) (2026) | Publication |

## Official application links in the app (`ApplyLinks.swift`)

All are public government (or state-run marketplace) sites. Each was checked on 2026-12-23 with one request per site.

| Program | State | Site | Check |
| --- | --- | --- | --- |
| SNAP, Medicaid, CHIP | CA | BenefitsCal, https://benefitscal.com/ | 403 to automated requests; check by hand |
| SNAP, Medicaid | FL | MyACCESS, https://myaccess.myflfamilies.com/ | 200 |
| CHIP | FL | Florida KidCare, https://www.floridakidcare.org/ | 403 to automated requests; check by hand |
| SNAP, Medicaid, CHIP | IL | ABE, https://abe.illinois.gov/ | 200 |
| SNAP | NY | myBenefits, https://mybenefits.ny.gov/ | No answer to automated requests; check by hand |
| Health | NY | NY State of Health, https://nystateofhealth.ny.gov/ | 200 |
| SNAP, Medicaid, CHIP | PA | COMPASS, https://www.compass.dhs.pa.gov/ | 200 |
| SNAP, Medicaid, CHIP | TX | Your Texas Benefits, https://www.yourtexasbenefits.com/ | 200 |
| Marketplace | CA, IL, PA | Covered California, Get Covered Illinois, Pennie | 200 |
| Marketplace | FL, TX | HealthCare.gov | 200 |
| EITC, CTC, CDCC, Free File, VITA | all | irs.gov | 200 |

## Test data

All households in the fixtures, tests and screenshots are made up. None are real people.

## Program database (`data/programs/`)

- Every record lists its own sources, all official: federal agencies, state agencies, statutes, regulations and state plans.
- Records seeded from PolicyEngine cite the documents in PolicyEngine's parameter and variable `reference` metadata. Only links on .gov, .us, .mil or legislature hosts are kept, and they are marked `via: "policyengine"` until someone opens them.
- `data/policyengine-coverage.json` lists them all.

**Link check, 2026-12-24** (`node tools/check-links.mjs --apply-only`, one request per link): 92 apply links: 79 answer, 13 refuse automated checks, 0 broken. Check these by hand:

| Site | Answer |
| --- | --- |
| dchealthlink.com, floridakidcare.org, marylandhealthconnection.gov, cafe-cp.dcfs.la.gov, nheasy.nh.gov | 403 |
| ssa.gov (Extra Help, SSI, SSDI, retirement) | 403 |
| mymaineconnection.gov, apply.mt.gov, njhelps.gov | Certificate chain not verifiable by Node (they open in browsers) |
| studentaid.gov | Timed out |

Moved or replaced while seeding (checked 2026-12-23):

- fns.usda.gov now redirects to fna.usda.gov ("Food and Nutrition Administration"), and acf.hhs.gov redirects to acf.gov. The new addresses are used.
- Arkansas: access.arkansas.gov was replaced by humanservices.arkansas.gov.
- South Dakota: dss.sd.gov/economicassistance/.
- Utah: jobs.utah.gov.
- New Jersey: njhelps.gov.
- Vermont: dcf.vermont.gov/benefits and info.healthconnect.vermont.gov.
- Lifeline: usac.org/lifeline, because lifelinesupport.org timed out.
- The IRS education credits and premium tax credit pages moved to new addresses.

## Website

| Source | Used for | Terms |
| --- | --- | --- |
| [Useful AI Lab kit](https://github.com/dcreey/useful-ai-lab/tree/7d1fd44073e969cd131110309c99fb083c4270c6/kit) `ai-copy.js` at 7d1fd44 | Copy for AI and the Ask links, vendored to `site/vendor/` | The lab's license (MIT) |
| [MyFriendBen](https://www.myfriendben.org/) | Linked as another free screener. Its benefits-calculator source (package.json, checked 2026-12-24) includes react-gtm-module, Google Tag Manager; answers are sent to its server (benefits-api) to be worked out. | Linked only |
| [IRS Free File](https://www.irs.gov/e-file-do-your-taxes-for-free), [VITA](https://www.irs.gov/individuals/free-tax-return-preparation-for-qualifying-taxpayers) | Links for the tax credits | Public US government sites |
