# License options

**Decision:** path A, the AGPL-3.0 on-device port. The lab's owner approved it in December 2026 (DECISIONS.md, D1), and this repository is licensed AGPL-3.0.

There were three ways to get PolicyEngine-quality estimates into a phone app.

## A. Port policyengine-us to Swift (AGPL-3.0)

Translate the needed formulas into Swift, and ship parameters exported from policyengine-us.

- **License:**
  - A port is a derivative work of AGPL-3.0 code, so the app must be AGPL-3.0.
  - Anyone who gets the app, or uses a changed version over a network, must be able to get the source.
  - PolicyEngine's copyright notices stay on the ported files.
  - Apple's App Store terms add usage rules that some read as conflicting with the GPL family. Several AGPL and GPL apps are on the App Store today, usually published by the copyright holder. We hold the copyright to the port but not to PolicyEngine's original. See REPORT.md: a lawyer should look at this before release.
- **Privacy:** best. Nothing leaves the phone.
- **Cost:** $0. No server.
- **Accuracy:**
  - The same rules and numbers as PolicyEngine, checked against the real package on 366 households.
  - Only the ported subset is covered; it is one commit behind until re-synced.
- **Effort:** highest upfront (about 840 lines of rules so far) and ongoing re-syncs. The golden tests make re-syncing safe.
- **Credit:** natural. The app says the rules come from PolicyEngine, and the repository says so too.

## B. Call the PolicyEngine API (data leaves the phone)

Send the answers to PolicyEngine's household API and show the result.

- **License:** the terms say using the hosted API doesn't by itself bring in the AGPL, so the app could have any license. If we ran our own copy of the server, it would be AGPL, but only the server.
- **Privacy:** worst. Income, ages, location and family make-up go to a server for every estimate. PolicyEngine's terms let it log and use request data for research, with no retention period stated.
- **Cost:** the hosted API needs an access agreement and keys. The keys can't be put in a phone app, since they must stay confidential. So the app would need a proxy server of our own to hold them, which is a running cost. Self-hosting the server needs about 4 GB of RAM. Both break the lab's no-running-cost rule.
- **Accuracy:** full PolicyEngine coverage, always current.
- **Effort:** low for the app, plus building and operating a server.

The app keeps this path only as an optional comparison engine (`PolicyEngineAPIEngine`). It is off by default, clearly labelled, and ships with no credentials.

## C. Clean-room build from the statutes

Write the rules from the law and agency manuals, without reading PolicyEngine's code, under any license (for example MIT).

- **License:** free choice. PolicyEngine says it claims no rights in laws or rates, and facts and numbers aren't copyrightable. But it would be a true clean room only if the authors never read PolicyEngine's formulas. That is hard to prove, and this project has already read them.
- **Privacy:** same as A.
- **Cost:** $0 to run.
- **Accuracy:** worse at first. We would lose PolicyEngine's tested interpretation of hundreds of state options and edge cases. We could still check against PolicyEngine as a black box, by comparing outputs.
- **Effort:** highest. Every rule is researched from scratch, and keeping up with changes in law in every state becomes our job.

## Comparison

| | A. AGPL port | B. API | C. Clean room |
| --- | --- | --- | --- |
| Answers stay on the phone | Yes | No | Yes |
| Running cost | $0 | Server, or access agreement plus proxy | $0 |
| License of the app | AGPL-3.0 | Any | Any |
| Accuracy now | PolicyEngine's, for the ported subset | PolicyEngine's, all programs | Ours |
| Upkeep | Re-sync with upstream (tooling included) | None for rules | Track every law change ourselves |
| Fits the lab's rules | Yes (rule 3 allows AGPL when building on copyleft) | No (running cost; privacy) | Yes |

## Recommendation

Path A. It is the only option that keeps answers on the phone and gives PolicyEngine-quality numbers at no running cost. The AGPL fits the lab's values: the app is free and open anyway, and copyleft keeps its improvements open too. The lab owner approved it.

Two follow-ups:

1. Before App Store release, have a lawyer confirm App Store distribution of an AGPL port.
2. Consider asking PolicyEngine for their blessing, or an additional permission for App Store distribution. They already work with partners such as MyFriendBen.
