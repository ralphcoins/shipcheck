# ShipCheck privacy notice

ShipCheck is a Jira and Confluence Forge app. It accesses data using the permissions of the person invoking it.

For a release check, it reads Jira project versions and their dates, release issues and their summaries, types, statuses, priorities, assignees (including account IDs and display names), timestamps, original time estimates, labels and issue links, including linked issue summaries and statuses. It also reads the site's priority names and Jira site information. Issue summaries and other free text can contain personal data. For records it lists Confluence spaces and looks up the relevant page; for follow-up issues it reads the project's available issue types.

The app stores the latest check and latest written-record result per project and version in Forge key-value storage: gate results and evidence, findings, verdicts, timestamps and digests, plus record page and space IDs, page version and follow-up issue key. Evidence can include issue summaries, keys and dates. The app does not configure an expiry or automatic deletion: those entries remain until overwritten or removed under Atlassian's storage and app lifecycle policies. The complete Jira issue payload and the normalized snapshot are not stored in KVS.

When requested, ShipCheck writes or updates a Confluence decision record, or creates a Jira follow-up issue containing the failing gate evidence. Those product records remain in your site until managed or deleted there. Rovo actions return check results to Atlassian's Rovo service and the invoking user.

The app declares no external egress destinations and its production code makes product requests to Jira and Confluence and uses Forge storage; it does not send data to a developer-operated external service. Atlassian processes the data as its platform provides; this notice does not describe Atlassian's own processing or retention. The app implements no tracking or analytics.

For questions or requests, use [GitHub Issues](https://github.com/ralphcoins/shipcheck/issues). Do not include sensitive information in a public issue.
