# Sources

All sources are public. Each entry gives how it was used and its terms.

## Program database (`data/programs/`)

- Every record lists its own sources, all official: federal agencies, state agencies, statutes, regulations, and state plans.
- Records initially seeded from [PolicyEngine US](https://github.com/PolicyEngine/policyengine-us) (commit `616b95b01cfa824509b70574f165a1e113f53b91`, AGPL-3.0) cite the official government documents in PolicyEngine's parameter and variable `reference` metadata. Only links on `.gov`, `.us`, `.mil`, or legislature hosts are kept, and they are marked `via: "policyengine"` until checked directly.
- State EITC presence and `not_offered` records cite the [IRS list of states and local governments with earned income tax credit](https://www.irs.gov/credits-deductions/individuals/earned-income-tax-credit/states-and-local-governments-with-earned-income-tax-credit).

**Link check, 2026-12-24** (`node tools/check-links.mjs --apply-only`, one request per link): 92 apply links: 79 answer, 13 refuse automated checks, 0 broken. Check these by hand:

| Site | Answer |
| --- | --- |
| dchealthlink.com, floridakidcare.org, marylandhealthconnection.gov, cafe-cp.dcfs.la.gov, nheasy.nh.gov | 403 |
| ssa.gov (Extra Help, SSI, SSDI, retirement) | 403 |
| mymaineconnection.gov, apply.mt.gov, njhelps.gov | Certificate chain not verifiable by Node (they open in browsers) |
| studentaid.gov | Timed out |

Moved or replaced while seeding (checked 2026-12-23):

- `fns.usda.gov` redirects to `fna.usda.gov` ("Food and Nutrition Administration"), and `acf.hhs.gov` redirects to `acf.gov`. The new addresses are used.
- Arkansas: `access.arkansas.gov` was replaced by `humanservices.arkansas.gov`.
- South Dakota: `dss.sd.gov/economicassistance/`.
- Utah: `jobs.utah.gov`.
- New Jersey: `njhelps.gov`.
- Vermont: `dcf.vermont.gov/benefits` and `info.healthconnect.vermont.gov`.
- Lifeline: `usac.org/lifeline`, because `lifelinesupport.org` timed out.
- The IRS education credits and premium tax credit pages moved to new addresses.

**Refused automated reading, 2026-12-30** (not bypassed; check by hand):

- [USDA's SNAP broad-based categorical eligibility table](https://www.fna.usda.gov/snap/broad-based-categorical-eligibility): the states' own SNAP income limits. 18 states' limits were read on their own pages instead (DECISIONS D42).
- `kancare.ks.gov` and `kdhe.ks.gov`: Kansas Medicaid and CHIP link to HealthCare.gov's state agency page instead.
- State SNAP pages: AZ, CO, DE, KY, ME, MI, NH, RI, VT. New York's EPIC page (`health.ny.gov`), so EPIC isn't listed. The Texas Comptroller's homestead guide, so that record cites the Tax Code.
- Marketplaces: DC, MA, MD, VT, so their sign-up deadline shows as unknown.

## Website

| Source | Used for | Terms |
| --- | --- | --- |
| [Useful AI Lab kit](https://github.com/dcreey/useful-ai-lab/tree/7d1fd44073e969cd131110309c99fb083c4270c6/kit) (`ai-copy.js`, `url-state.js` at `7d1fd44`) | Copy for AI, Ask AI links, and URL query state, vendored into `site/vendor/` | Useful AI Lab license (MIT) |
| [USA.gov benefit finder](https://www.usa.gov/benefit-finder) | Linked as an official federal finder | Public US government site |
| [MyFriendBen](https://www.myfriendben.org/) | Linked as another free open-source screener | Linked only |
| [IRS Free File](https://www.irs.gov/e-file-do-your-taxes-for-free), [VITA](https://www.irs.gov/individuals/free-tax-return-preparation-for-qualifying-taxpayers) | Linked for free tax filing help | Public US government sites |
